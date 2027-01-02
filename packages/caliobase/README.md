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

## Who can use a route

Every route is for the organization's staff, which means moderators and up,
unless it says otherwise. So a route that you forget to mark is closed.

| Mark                              | Who can use it                                                                                                                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| None                              | Staff                                                                                                                                                                              |
| `@RequireRoleOrHigher('manager')` | Members with that role or a higher one                                                                                                                                             |
| `@Public()`                       | Anyone. `request.user` is set if they send a Caliobase token                                                                                                                       |
| `@ChecksOwnToken()`               | Anyone, because the route checks a token of its own, such as the one in a link. Caliobase doesn't read the request's token, so it can't be refused and `request.user` is never set |

```ts
@Controller('bookings')
export class BookingsController {
  @Get()
  list() {} // staff

  @Get('opening-hours')
  @Public()
  openingHours() {}

  @Get('shared/:token')
  @ChecksOwnToken()
  shared(@Param('token') token: string) {} // must check the token itself

  @Post('send')
  @RequireRoleOrHigher('manager')
  send() {}
}
```

A mark on a controller is for all of its routes, and a mark on a route wins over
it. A public token isn't a member, and neither is someone who only signed up, so
they can use only the last two kinds.

- **Record types** don't need marks. Their `accessPolicy` decides, before the
  request is checked for anything else. Routes that you add with
  `controller.extend` are your own, so they need a mark unless they are for staff.
- **Uploads** are for staff.
- **Websocket messages** follow the same marks, on the gateway or on a
  `@SubscribeMessage()` handler. Send the token when connecting, with socket.io's
  `auth: { token }` or an `Authorization` header. It is checked on every message.
  A refused message gets an `exception` event, which an exception filter can
  reword. Anyone can still connect, so don't `emit` something private to everyone
  who is connected.

### Who can join

People join an organization with an invitation from its staff, or through a social
sign-in that maps to a membership. Nobody can join by themselves unless the app
turns it on:

```ts
CaliobaseModule.forRootAsync({
  // anyone with an account can join any organization, with this role
  guestRole: 'guest',
});
```

Only do that when the organizations aren't strangers to each other.

### Machines

A machine exchanges its token for a one-hour pass, and exchanges the token again
when that ends. A pass works like a member's token for records and for the app's
routes. It can't be used to get another token, to invite people, to change their
roles, or for the routes of a person's own account. Those answer `401`.

### Turning sign-in methods off

```ts
CaliobaseModule.forRootAsync({
  // nobody signs in with a social account
  socialProviders: [],
  // nobody signs in with a code sent by email
  allowOneTimeCodes: false,
});
```

The routes of a method that is off answer `403`.

## A person's own records

A rule with `items` is also for records that don't exist yet. This one lets people
make, read, change and delete only their own:

```ts
accessPolicy: [
  {
    effect: 'allow',
    action: '*',
    items: ({ user }) => ({ userId: user.user?.id }),
  },
],
```

- Making a record that the rule's `items` don't match is a `401`, also at someone
  else's address. The `items` of an `update` rule say which records can be changed,
  and not what they can be changed to.
- People can `POST` to their own record's address again, which changes it. For any
  other record, a key that is already used is a `409`.
- Only staff can name someone else in a record, such as in its `userId`. Anyone
  else gets a `401`. Put `@IgnoreOtherPeople()` on the property to save the record
  without the name instead. That suits something that has to be saved whoever is
  signed in, like a phone.

## Keeping organizations apart

One install can hold many organizations. A signed-in person's token, or a public
token, names one of them, and Caliobase keeps every request inside it:

- Every record type with a `controller` needs an `accessPolicy` or an
  `@EntityAcl`. Without one the app stops at startup and names the types.
  `accessPolicy: []` means nobody.
- A record can't link to another organization's record, by ID, as an object, in a
  list, or inside a nested save. A request that tries gets a `404`, as if there
  were no such record, and nothing is saved.
- A save does everything the request says, or nothing. If it changes, adds or
  removes a linked record that the person can't, the whole request is refused.
  Sending back a linked record as it was is fine. So is leaving out one that they
  can't see, which stays as it is.
- Linked records are loaded only when they are in the same organization and their
  own access rule shows them to that person.
- `?relations=` can only ask for links that are `eager`, are in
  `defaultFindParams.relations`, or are listed in `allowedRelations`:

```ts
@CaliobaseEntity<Page>({
  controller: { name: 'page', allowedRelations: ['author', 'author.picture'] },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'], items: { published: true } },
  ],
})
```

Two things are still up to the app:

- **Code that uses a repository directly** isn't checked. Set `organization` on
  what it saves. A record with no organization shows only through links that
  already exist, and nobody can make a new link to it.
- **A type with `organizationOwner: false`, or a plain `@Entity()` without an
  organization,** is shared by all of them. Anyone can link to it.

### Social sign-in

The sign-in service returns to a page that hands the result to the window that
opened it. That result opens the person's account, so the page only sends it to
sites it trusts:

- the one it is on, which is the site in `redirectUri`;
- the one in `urls.forgotPassword`, which is usually the admin;
- any in `socialSignInOrigins`.

```ts
CaliobaseModule.forRootAsync({
  // only needed for a site that isn't one of the first two
  socialSignInOrigins: ['http://localhost:4201'],
});
```

Starting a sign-in from any other site is refused with a `403` that names the
site and this setting.

An app with its own sign-in screen should open the address with
`socialSignInPopup` from `@caliobase/caliobase-ui`. It checks who answered, and
that the answer has the `state` of the sign-in it started.

Set `socialProviders: []` if nobody signs in with a social account. Otherwise
Facebook is on by default.

### Searches in your own code

TypeORM leaves an undefined value out of a search. Caliobase's own searches refuse
one. From TypeORM 0.3.27, yours can too:

```ts
TypeOrmModule.forRoot({
  invalidWhereValuesBehavior: { undefined: 'throw' },
});
```

### Upgrading from 0.7

1. Give an `accessPolicy` to each record type that has none.
2. Mark the app's own routes that aren't for staff. See "Who can use a route".
3. List the links that your clients ask for in `allowedRelations`.
4. Set `guestRole: 'guest'` if people can join by themselves.
5. Give older linked records their organization, as below.
6. Check the table after that for answers that your clients handle.

#### Linked records with no organization

Before 0.8, a record saved inside another one, such as a page's blocks, didn't get
an organization. Those records still show inside the record that links to them,
but not in their own type's lists or at their own address. Changing one through
the record it belongs to gives it the organization. To find the rest, look at each
type that is saved that way:

```sql
SELECT count(*) FROM block WHERE "organizationId" IS NULL;
```

Then fill it in from the parent, in a transaction, after a backup:

```sql
UPDATE block
SET "organizationId" = page."organizationId"
FROM page
WHERE block."pageId" = page.id
  AND block."organizationId" IS NULL
  AND page."organizationId" IS NOT NULL;
```

For a many-to-many link, go through its join table, and leave out records that
more than one organization links to. Decide those by hand:

```sql
UPDATE tag
SET "organizationId" = owner.id
FROM (
  SELECT link."tagId", min(page."organizationId") AS id
  FROM page_tags_tag link
  JOIN page ON page.id = link."pageId"
  GROUP BY link."tagId"
  HAVING count(DISTINCT page."organizationId") = 1
) owner
WHERE tag.id = owner."tagId" AND tag."organizationId" IS NULL;
```

Work from the outside in: a parent needs its organization before its children can
get theirs. The names above are examples. Use your own tables' names. This is for
PostgreSQL.

#### What is different

Requests that don't follow the rules above are refused. These are the answers that
a client may not expect yet:

| Request                                                      | Answer                                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------- |
| Starting the app with a record type that has no rule         | It stops, and names the type                                |
| A route, or a websocket message, that isn't for the caller   | `401`, before the body is checked                           |
| Asking for a linked record that the type doesn't allow       | `400`                                                       |
| Linking to a record that isn't in the organization           | `404`                                                       |
| Saving with a linked record that the caller can't change     | `401`, and nothing is saved                                 |
| Making a record that the rule's `items` don't match          | `401`                                                       |
| Naming someone else in a record, for anyone who isn't staff  | `401`, or left out with `@IgnoreOtherPeople()`              |
| `POST` or `PUT` with a key that another record has           | `409`. People can `POST` their own record again             |
| A value that has to be unique and is already used            | `409`                                                       |
| Changing a record's key                                      | `400`                                                       |
| A parent or child that isn't there, at the parent's address  | `404`                                                       |
| An account request with a field missing or of the wrong type | `400`. Unknown fields are ignored                           |
| Resetting a password without a token                         | `401`                                                       |
| Joining an organization without an invitation                | `401`, unless `guestRole` is set                            |
| `POST /organization` with `allowCreateOwnOrganizations` off  | `403`. `OrganizationService.createOrganization` still works |
| A sign-in method that is turned off                          | `403`                                                       |
| A social sign-in from a site that isn't listed               | `403`. See "Social sign-in"                                 |
| Lasting access with a machine's pass                         | `401`. See "Machines"                                       |

And what else a site may notice:

- Uploading and inviting take the moderator role or a higher one. Changing a
  record shared by `@EntityAcl` takes the writer role.
- A linked record that its own rule doesn't show comes back as `null`, or is left
  out of the list.
- A file's address has a random part, so the same name never replaces a file.
- Adding and removing links works at a many-to-many address, such as
  `POST /page/:pageId/tags/:tagId`, for people who can change the page.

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
