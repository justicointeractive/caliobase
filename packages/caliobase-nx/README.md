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

### Who can use it

A new site starts closed. You decide what to open:

- **Each content type needs an `accessPolicy`**, which says who can do what with
  it. The API stops at startup, and names the type, if one is missing.
- **Your own routes are for the organization's staff** unless you mark them, for
  example with `@Public()`. That includes the sample route in
  `app.controller.ts`.
- **People join with an invitation.** Nobody can join by themselves, not even as
  a guest, unless you set `guestRole` in `app.module.ts`.
- **Social sign-in is off** until you add a provider to `socialProviders` there.
- **Anyone can sign up and make an organization of their own**, which can't see
  into yours. Set `allowCreateOwnOrganizations` to `false` to stop that.

This type, in `apps/api/src/app/entities/page.entity.ts`, lets writers change pages
and lets the organization's other members and its public content token read them:

```ts
import { CaliobaseEntity } from '@caliobase/caliobase';
import { IsString } from 'class-validator';
import { Column, PrimaryGeneratedColumn } from 'typeorm';

@CaliobaseEntity({
  controller: { name: 'page' },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'] },
  ],
})
export class Page {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  @IsString()
  title!: string;
}
```

Add it to `controllerEntities` in `app.module.ts`, then generate the client again.
[The API's guide](https://github.com/justicointeractive/caliobase/blob/main/packages/caliobase/README.md#who-can-use-a-route)
explains all of this.

### Your files and settings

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

### Put the API in an image

Add this `Dockerfile` to the top folder of the project:

```dockerfile
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY dist/apps/api ./dist/apps/api
COPY apps/api/migrations ./apps/api/migrations
CMD ["node", "dist/apps/api/main.js"]
```

Then build the API and the image, and give the container the settings above:

```bash
npx nx build api
docker build -t my-site-api .
```

The image installs from the project's own `package.json` and lockfile. Those have
the security `overrides`, so neither the Dockerfile nor your CI has to add them.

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
