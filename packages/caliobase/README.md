# caliobase

This library was generated with [Nx](https://nx.dev).

## Running unit tests

Run `nx test caliobase` to execute the unit tests via [Jest](https://jestjs.io).

## Running lint

Run `nx lint caliobase` to execute the lint via [ESLint](https://eslint.org/).

## Auth rate limiting

Caliobase applies in-memory rate limits to credential-style auth operations by
default, including password login, OTP requests/login, password reset, social
validation, and machine token exchange. Exceeded limits return HTTP `429`.

Override or disable limits with `authRateLimit`:

```ts
await CaliobaseAuthModule.forRootAsync({
  profileEntities,
  authRateLimit: {
    passwordLogin: { limit: 10, windowMs: 15 * 60 * 1000 },
    machineTokenExchange: { limit: 60, windowMs: 60 * 1000 },
    socialValidate: false,
  },
});
```

Set `authRateLimit: false` to disable all built-in auth rate limits.

## Machine OIDC token exchange

Caliobase can exchange a trusted machine OIDC JWT for a short-lived Caliobase
JWT. Configure trusted issuers on `CaliobaseAuthModule.forRootAsync`:

```ts
await CaliobaseAuthModule.forRootAsync({
  profileEntities,
  machineOidcIssuers: [
    {
      name: 'github-actions',
      issuer: 'https://token.actions.githubusercontent.com',
      audience: 'caliobase-machine-auth',
      subjects: [
        {
          subject: 'repo:justicointeractive/nats2015s:environment:staging',
          userId: 'user_machine_octavius',
          organizationId: 'org_nats2015s',
          name: 'nats2015s staging automation',
        },
      ],
    },
  ],
});
```

Then exchange either a JSON body token or an Authorization bearer token:

```http
POST /machine-auth/oidc/exchange
Authorization: Bearer <trusted-oidc-jwt>
```

The incoming OIDC JWT must match the configured issuer, audience, and exact
subject binding. The response contains a short-lived Caliobase bearer JWT scoped
to the configured `userId` and `organizationId`.

## Public app content access

For public or server-rendered apps that need Caliobase content, keep the
Caliobase machine token on the app server. Store it as a server-only secret,
exchange it via `POST /machine-auth/exchange`, then use the returned short-lived
Caliobase bearer JWT for content API calls.

Cache the returned bearer JWT server-side and share that cache entry across
public-content requests/users. Do not exchange the machine token per browser
visitor or per request; reuse the cached JWT until it is close to its `expiresIn`
deadline, refresh it once, and replace the shared cache entry. This avoids
turning public traffic into machine-token exchange traffic and hitting exchange
rate limits.

Do not ship machine tokens or the cached app-server JWT to the browser or expose
them through public client environment variables. Browser code should call the
app's own loader/API route or receive rendered content from server code.

Downstream apps should prefer generated OpenAPI clients for Caliobase calls. If
controller or entity changes affect the API shape, regenerate the client and
commit the generated artifacts rather than maintaining hand-written fetch
wrappers.

## Two people editing the same record

By default the last save wins. To refuse a save or delete made from an older
copy, add TypeORM's `@VersionColumn()` to the entity:

```ts
import { VersionColumn } from 'typeorm';

@CaliobaseEntity({ controller: { name: 'page' } })
export class Page {
  // The default gives rows that already exist a version.
  @VersionColumn({ default: 1 })
  version!: number;
}
```

This adds one column, so it needs a migration. Entities without it need no
change and behave as before.

Responses with one record then have an `ETag`, such as `"3.Zk1q0aXv9LwB2c-d"`. A
client sends it back to say which copy it edited:

```http
PATCH /page/page_123
If-Match: "3.Zk1q0aXv9LwB2c-d"
```

| Request                                                     | Result                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| The stored record is still at that version                  | Saved. The response has the new `ETag`                     |
| The record was changed or deleted since                     | `412 Precondition Failed`, and nothing is changed          |
| No `If-Match`, as from scripts and older clients            | Saved. The version still moves on, so other editors notice |
| Two requests for the same version arrive at the same moment | One is saved and the other gets `412`                      |

- The Caliobase admin sends `If-Match` by itself.
- `PATCH`, `PUT` and `DELETE` check `If-Match`.
- A controller that replaces `update`, `upsert` or `remove` and calls the
  service itself has to pass `ifMatch: getIfMatch(request)` along with `user` and
  `organization`.
- Don't put a validation decorator on the version column. Clients shouldn't set
  it.
- The version changes when the record is saved, including its links to other
  records. Requests to the separate relation endpoints, such as
  `POST /page/page_123/tags`, don't change it.
- When the admin is on a different origin from the API, allow the `If-Match`
  request header in CORS. Caliobase exposes `ETag` itself.
- PostgreSQL and MySQL decide simultaneous saves correctly. TypeORM shares one
  connection for SQLite and can't run two transactions at once, so use SQLite
  for development only.

## Deleting a record that others use

When another record links to it through a foreign key that blocks the delete,
the API answers `409 Conflict` and changes nothing. TypeORM's `onDelete` option
on the relation decides whether the delete is blocked.

## Cancellable server-side object storage

`ObjectStorageOperationOptions` adds optional `signal` and `requestTimeoutMs`
(positive integer milliseconds) to storage creation, completion, source downloads,
and signed-URL refresh. `uploadFileFromUrl` accepts these fields on its request:

```ts
const job = new AbortController();
const deadline = setTimeout(() => job.abort(), 5 * 60_000);
try {
  await storage.uploadFileFromUrl({
    source: new URL('https://example.com/audio.mp3'),
    fileName: 'audio.mp3',
    organization: { id: organizationId },
    signal: job.signal,
    requestTimeoutMs: 30_000,
  });
} finally {
  clearTimeout(deadline);
}
```

Existing callers and custom providers remain source-compatible. Custom providers
must implement signal handling themselves; `abortUpload` is optional for providers
without multipart uploads. The S3 provider passes cancellation to SDK requests.
HTTP deadlines cover source bodies and part uploads, and failures cancel unused
response bodies. There is no detached-work timeout race: database operations,
local signing, and credential providers without cancellation are awaited and
checked before subsequent work, so a deadline can be exceeded while they settle.

On an incomplete multipart failure, cleanup is awaited with an independent
non-aborted deadline (`requestTimeoutMs`, or 30 seconds when omitted). Errors carry
`objectStorage` recovery identifiers and an optional `cleanupError`; cleanup does
not replace the initiating failure. Pending records are retained for recovery.
Known committed completions are never rolled back: cancellation or a database
failure after S3 completion sets `objectStorage.committed`. Interrupted remote
requests can have ambiguous outcomes, so callers must reconcile identifiers
rather than blindly deleting objects. This API does not implement automatic
reconciliation or exactly-once uploads.
