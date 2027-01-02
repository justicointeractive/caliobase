#!/usr/bin/env tsx
/**
 * Follows the "Start a new site" steps in packages/caliobase-nx/README.md with
 * the packages built from this checkout, then uses the site it made.
 */
import { strict as assert } from 'node:assert';
import { ChildProcess, execFileSync, spawn } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { startPackageRegistry } from './package-registry';

const database = new URL(
  process.env.NEW_SITE_PG_CONNECTION_STRING ??
    'postgresql://test:test@localhost:5832/test'
);
const admin = 'http://localhost:4200';

function run(
  command: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv
) {
  console.log(`\n$ ${[command, ...args].join(' ')}`);
  const child = spawn(command, args, { cwd, env, stdio: 'inherit' });
  return new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} ${args.join(' ')} exited with ${code}`))
    );
  });
}

/** The commands, or the file, that a person copies from the README. */
function fromReadme(contains: string, language = 'bash'): string {
  const readme = readFileSync('packages/caliobase-nx/README.md', 'utf8');
  const fence = new RegExp(`\`\`\`${language}\\n([^\`]+)\`\`\``, 'g');
  const block = [...readme.matchAll(fence)]
    .map(([, commands]) => commands)
    .find((commands) => commands.includes(contains));
  assert(block, `The README has no ${language} with ${contains}`);
  return block;
}

/** Adds the README's example type, as a person would. */
function addReadmeType(site: string) {
  const app = join(site, 'apps/api/src/app');
  const source = fromReadme('CaliobaseEntity', 'ts');
  writeFileSync(join(app, 'entities/page.entity.ts'), source);
  const path = join(app, 'app.module.ts');
  const module = readFileSync(path, 'utf8');
  assert(module.includes('controllerEntities: []'));
  writeFileSync(
    path,
    `import { Page } from './entities/page.entity';\n${module.replace(
      'controllerEntities: []',
      'controllerEntities: [Page]'
    )}`
  );
}

async function waitFor(url: string, servers: ChildProcess[]) {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const response = await fetch(url).catch(() => null);
    if (response?.ok) {
      return response;
    }
    assert(
      servers.every(({ exitCode }) => exitCode === null),
      `A server stopped before ${url} answered`
    );
    assert(Date.now() < deadline, `${url} did not answer within 2 minutes`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

async function send(
  method: string,
  path: string,
  token?: string,
  body?: unknown
) {
  const response = await fetch(`${admin}/api/${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, text: await response.text() };
}

async function post(path: string, body: unknown, token?: string) {
  const { status, text } = await send('POST', path, token, body);
  assert(status < 300, `POST ${path}: ${status} ${text}`);
  return JSON.parse(text);
}

/** A new site is for the people its owner lets in, and nobody else. */
async function checkWhoCanUseIt(owner: string, organizationId: string) {
  const stranger = await post('auth/user/create', {
    email: 'mallory@example.com',
    password: 'correct-horse-2',
    profile: { firstName: 'Mallory', lastName: 'Jones' },
  });
  const join = `organization/${organizationId}/token`;
  const asGuest = { joinAsGuestIfNotMember: true };
  const visitor = await post('organization/token', {});

  const page = { title: 'Welcome' };
  const { item } = await post('page', page, owner);
  for (const [method, path, token, expected, body] of [
    ['POST', join, stranger.accessToken, 401, asGuest],
    ['GET', '', undefined, 401],
    ['GET', '', stranger.accessToken, 401],
    ['GET', '', owner, 200],
    ['GET', 'page', undefined, 401],
    ['GET', 'page', stranger.accessToken, 401],
    ['GET', 'page', visitor.accessToken, 200],
    ['POST', 'page', visitor.accessToken, 401, page],
    ['PATCH', `page/${item.id}`, visitor.accessToken, 401, page],
    ['DELETE', `page/${item.id}`, owner, 200],
  ] as const) {
    const { status, text } = await send(method, path, token, body);
    assert.equal(status, expected, `${method} /${path}: ${status} ${text}`);
  }
}

async function checkSite() {
  const page = await (await waitFor(`${admin}/`, [])).text();
  const script = /src="([^"]*main[^"]*\.js)"/.exec(page)?.[1];
  assert(script, 'The admin page does not load its script');
  const source = await (await fetch(new URL(script, admin))).text();
  assert.match(source, /CaliobaseUiConfigurationBuilder/);

  const root = await (await fetch(`${admin}/api/root`)).json();
  assert.equal(root.hasRootMember, false);
  const login = { email: 'alice@example.com', password: 'correct-horse-1' };
  const { organizationId } = await post('root', {
    user: { ...login, profile: { firstName: 'Alice', lastName: 'Smith' } },
    organization: { profile: { name: 'Example' } },
  });
  const { accessToken } = await post('auth/user/login', login);
  const me = await (
    await fetch(`${admin}/api/auth/me`, {
      headers: { authorization: `Bearer ${accessToken}` },
    })
  ).json();
  assert.equal(me.user.email, login.email);

  const session = await post(
    `organization/${organizationId}/token`,
    {},
    accessToken
  );
  await checkWhoCanUseIt(session.accessToken, organizationId);
}

/** Builds the README's image, then runs it on the site that is already in use. */
async function checkImage(site: string, env: NodeJS.ProcessEnv) {
  const image = `caliobase-new-site-${process.pid}`;
  const port = 3325;
  const overridden = ['express', 'body-parser', 'multer', 'js-yaml'];
  writeFileSync(join(site, 'Dockerfile'), fromReadme('npm ci', 'dockerfile'));
  // The host's network, because the packages and the database are on it.
  const docker = (...args: string[]) => run('docker', args, site, env);
  try {
    await docker('build', '--network', 'host', '--tag', image, '.');
    // fails when what is installed doesn't match the overrides
    await docker('run', '--rm', image, 'npm', 'ls', ...overridden);
    await docker(
      ...['run', '--detach', '--name', image, '--network', 'host'],
      ...['--env-file', 'apps/api/.env', '--env', `PORT=${port}`],
      ...['--env', 'PG_CONNECTION_STRING', image]
    );
    const answer = await waitFor(`http://localhost:${port}/api/root`, []);
    assert.equal((await answer.json()).hasRootMember, true);
  } catch (error) {
    await docker('logs', image).catch(() => undefined);
    throw error;
  } finally {
    await docker('rm', '--force', image).catch(() => undefined);
    await docker('rmi', '--force', image).catch(() => undefined);
  }
}

async function main() {
  const folder = mkdtempSync(join(tmpdir(), 'caliobase-new-site-'));
  const site = join(folder, 'my-site');
  const { url, server } = await startPackageRegistry(join(folder, 'packages'));
  const name = `new_site_${process.pid}`;
  const client = new DataSource({ type: 'postgres', url: database.href });
  await client.initialize();
  await client.query(`CREATE DATABASE ${name}`);

  const siteDatabase = new URL(database);
  siteDatabase.pathname = name;
  const env: NodeJS.ProcessEnv = {
    // Only what a person's shell has: npm and Nx pass settings to this script
    // that would otherwise reach the new site.
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !/^(npm_|NX_|NODE_ENV$|INIT_CWD$)/i.test(key)
      )
    ),
    npm_config_registry: url,
    npm_config_cache: join(folder, 'npm-cache'),
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
    CI: 'true',
    PG_CONNECTION_STRING: siteDatabase.href,
  };
  const servers: ChildProcess[] = [];
  try {
    await run(
      'bash',
      ['-euo', 'pipefail', '-xc', fromReadme('create-nx-workspace')],
      folder,
      env
    );
    addReadmeType(site);
    // npm resolves more strictly when a project has no lockfile.
    const fresh = join(folder, 'no-lockfile');
    mkdirSync(fresh);
    copyFileSync(join(site, 'package.json'), join(fresh, 'package.json'));
    await run('npm', ['install', '--package-lock-only'], fresh, env);
    await run('npx', ['nx', 'run', 'client:generate-sources'], site, env);
    for (const project of [
      'apps/api/tsconfig.app.json',
      'apps/cms/tsconfig.app.json',
    ]) {
      await run('npx', ['tsc', '--noEmit', '-p', project], site, env);
    }
    await run('npx', ['nx', 'run-many', '-t', 'lint,test,build'], site, env);
    execFileSync('git', ['check-ignore', '-q', 'apps/api/.env'], { cwd: site });

    for (const project of ['api', 'cms']) {
      servers.push(
        // Its own process group, so that stopping it also stops its children.
        spawn('npx', ['nx', 'serve', project], {
          cwd: site,
          env,
          stdio: 'inherit',
          detached: true,
        })
      );
    }
    await waitFor(`${admin}/api/root`, servers);
    await checkSite();
    await checkImage(site, env);
    console.log('\nThe new site works.');
  } finally {
    for (const { pid } of servers) {
      try {
        process.kill(-(pid as number), 'SIGKILL');
      } catch {
        /* already stopped */
      }
    }
    server.close();
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await client.destroy();
    rmSync(folder, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
