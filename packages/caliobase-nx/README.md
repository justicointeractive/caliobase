# caliobase-nx

[Nx](https://nx.dev) generators for a site that runs on Caliobase.

## Start a new site

You need Node 24 (20.19 or later also works), npm and Docker. Run these in the
folder that should contain the new project:

```bash
npx --yes create-nx-workspace@21.2.3 my-site --preset=apps --pm=npm --nxCloud=skip
cd my-site
npm install --save-dev @caliobase/caliobase-nx
npx nx g @caliobase/caliobase-nx:api api
npx nx g @caliobase/caliobase-nx:client client --apiProjectName=api
npx nx g @caliobase/caliobase-nx:ui cms
npm install
```

Use that Nx version, because the generators are built for it. The last
`npm install` adds packages that Nx leaves out when it installs.

Start a database, then write the API client that the admin uses. This also
writes the first database migration:

```bash
docker run --name my-site-db -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d postgres:17
npx nx run client:generate-sources
```

Start the API and the admin, each in its own terminal:

```bash
npx nx serve api
npx nx serve cms
```

Open http://localhost:4200. The first visit asks you to create the first
account.

### What you have

| Folder        | What it is                                                                               |
| ------------- | ---------------------------------------------------------------------------------------- |
| `apps/api`    | The API. Add your content types to `src/app/entities` and list them in `app.module.ts`.  |
| `apps/cms`    | The admin. Describe each content type in `src/app/app.tsx` with `.addEntity()`.          |
| `libs/client` | The generated client. Run `npx nx run client:generate-sources` after you change the API. |

Commit the files in `apps/api/migrations` and `libs/client`. The API only writes
new migrations when `NODE_ENV` is `development`, which both
commands above set. Run a deployed API from the folder that holds
`apps/api/migrations`.

### Settings

The API generator writes `apps/api/.env` for your computer, with new signing keys,
and adds `.env` to `.gitignore`. Change `PG_CONNECTION_STRING` there if your
database is somewhere else. Anyone else who works on the site, and every server,
needs their own values:

| Name                                | What it is for                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `PG_CONNECTION_STRING`              | The Postgres database. `PG_CONNECTION_JSON` also works.                             |
| `CMS_HOSTNAME`                      | The admin's host name, for links in emails.                                         |
| `EMAIL_FROM_ADDRESS`                | The sender of sign-in and password emails.                                          |
| `JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY` | An RSA key pair in PEM format, as text or Base64. It signs people in.               |
| `S3_BUCKET`, `STATIC_FILE_BASEURL`  | Where uploads are stored, and the address they are served from. Needed for uploads. |

Emails go through Amazon SES, and uploads through S3, so both also need AWS
credentials and a region.

See [Deploying Caliobase-backed sites](https://github.com/justicointeractive/caliobase/blob/main/docs/deploying-caliobase-backed-sites.md)
to put the site online.

### In a project that already has some of this

The generators keep the versions and overrides already in your `package.json`,
and an existing `.env`. They warn you about any that Caliobase may not work with.

If a workspace has several API clients, choose one for the admin with
`--clientProjectName`. Without a client, the `ui` generator can't connect the
admin, so it says so and leaves Nx's welcome page.

## Work on this package

- `npx nx test caliobase-nx` runs the unit tests.
- `npm run test:new-site` follows the steps above with the packages built from
  this checkout, in a temporary folder. Run `npm run build` first. It needs
  Postgres; set `NEW_SITE_PG_CONNECTION_STRING` to choose one.
