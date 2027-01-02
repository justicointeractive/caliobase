import {
  logger,
  readJson,
  readProjectConfiguration,
  Tree,
  updateJson,
  workspaceRoot,
} from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { sign, verify } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { subset } from 'semver';
import { expectDependenciesMatch } from '../../test-utils/expectDependenciesMatch';
import { expectSnapshot } from '../../test-utils/expectSnapshot';
import { apiOverrides, versions } from '../../lib/versions';

import generator from './generator';
import { ApiGeneratorSchema } from './schema';

describe('api generator', () => {
  let appTree: Tree;
  const options: ApiGeneratorSchema = { name: 'api', directory: 'apps' };

  beforeEach(() => {
    appTree = createTreeWithEmptyWorkspace();
  });

  it('should run successfully', async () => {
    await generator(appTree, options);
    const config = readProjectConfiguration(appTree, 'apps-api');
    expect(config).toBeDefined();

    expectSnapshot(appTree, 'package.json', [
      [/"@caliobase\/caliobase": "[0-9.-]+"/g, '"@caliobase/caliobase": "*"'],
    ]);
    await expectDependenciesMatch(appTree, 'package.json');
    expectSnapshot(appTree, 'apps/api/project.json');
    expectSnapshot(appTree, 'apps/api/src/main.ts');
    expectSnapshot(appTree, 'apps/api/src/app/app.module.ts');
    expectSnapshot(
      appTree,
      'apps/api/src/app/entities/organization-profile.entity.ts'
    );
    expectSnapshot(appTree, 'apps/api/src/app/entities/user-profile.entity.ts');
    expectSnapshot(appTree, 'apps/api/src/lib/postgres-migration-lock.ts');
  });

  it('uses the NestJS version that Caliobase needs, not the one Nx adds', async () => {
    await generator(appTree, options);
    const { dependencies, devDependencies } = readJson(appTree, 'package.json');
    for (const name of ['common', 'core', 'platform-express'] as const) {
      expect(dependencies[`@nestjs/${name}`]).toBe(versions[`@nestjs/${name}`]);
      expect(dependencies[`@nestjs/${name}`]).toMatch(/^10\./);
    }
    expect(devDependencies['@nestjs/testing']).toMatch(/^10\./);
  });

  it('lists everything that the API needs from a site', async () => {
    await generator(appTree, options);
    const { dependencies } = readJson(appTree, 'package.json');
    const { peerDependencies, peerDependenciesMeta } = JSON.parse(
      readFileSync(
        join(workspaceRoot, 'packages/caliobase/package.json'),
        'utf8'
      )
    );
    for (const [name, needed] of Object.entries<string>(peerDependencies)) {
      if (!peerDependenciesMeta[name]?.optional) {
        expect([name, dependencies[name]]).toEqual([name, expect.any(String)]);
        expect([name, subset(dependencies[name], needed)]).toEqual([
          name,
          true,
        ]);
      }
    }
  });

  it('adds the overrides that the README lists', async () => {
    await generator(appTree, options);
    expect(readJson(appTree, 'package.json').overrides).toEqual(apiOverrides);

    const readme = readFileSync(
      join(workspaceRoot, 'packages/caliobase/README.md'),
      'utf8'
    );
    const listed = /```json\n"overrides": ([^`]+)```/.exec(readme)?.[1];
    const forNxBuildTools = { editorconfig: apiOverrides['editorconfig'] };
    expect({ ...JSON.parse(listed ?? 'null'), ...forNxBuildTools }).toEqual(
      apiOverrides
    );
  });

  it('starts closed: every type has a rule, and nobody joins by themselves', async () => {
    await generator(appTree, options);
    const folder = 'apps/api/src/app/entities';
    for (const file of appTree.children(folder)) {
      const source = appTree.read(`${folder}/${file}`, 'utf8') ?? '';
      const types = source.match(/@CaliobaseEntity\(/g) ?? [];
      expect([file, types.length]).toEqual([file, 1]);
      expect(source).toMatch(/accessPolicy: \[\s*\{/);
    }
    const module = appTree.read('apps/api/src/app/app.module.ts', 'utf8');
    expect(module).not.toContain('guestRole');
    expect(module).toContain('socialProviders: []');
  });

  it('writes settings with a working key pair and keeps them out of git', async () => {
    appTree.write('.gitignore', 'dist');
    await generator(appTree, options);
    const env = appTree.read('apps/api/.env', 'utf8') ?? '';
    const key = (name: string) =>
      Buffer.from(
        new RegExp(`^${name}=(.+)$`, 'm').exec(env)?.[1] ?? '',
        'base64'
      ).toString();
    const signature = sign('sha256', Buffer.from('x'), key('JWT_PRIVATE_KEY'));
    expect(
      verify('sha256', Buffer.from('x'), key('JWT_PUBLIC_KEY'), signature)
    ).toBe(true);
    expect(appTree.read('.gitignore', 'utf8')).toBe('dist\n.env\n');
  });

  it('puts a project in apps, whether or not that folder exists yet', async () => {
    await generator(appTree, { name: 'api' });
    await generator(appTree, { name: 'second' });
    await generator(appTree, { name: 'third', directory: 'apps' });
    expect(readProjectConfiguration(appTree, 'api').root).toBe('apps/api');
    expect(readProjectConfiguration(appTree, 'second').root).toBe(
      'apps/second'
    );
    expect(readProjectConfiguration(appTree, 'apps-third').root).toBe(
      'apps/third'
    );
    expect(appTree.read('apps/second/src/main.ts', 'utf8')).toContain(
      "migrationsDir: './apps/second/migrations'"
    );
  });

  describe('in a project that already has some of this', () => {
    let warn: jest.SpyInstance;
    const warnings = () => warn.mock.calls.map(([message]) => message);

    beforeEach(() => {
      warn = jest.spyOn(logger, 'warn').mockImplementation();
    });
    afterEach(() => warn.mockRestore());

    it('keeps conflicting choices and warns about each one', async () => {
      updateJson(appTree, 'package.json', (json) => ({
        ...json,
        dependencies: { '@nestjs/common': '10.3.3', pg: 'github:me/pg' },
        devDependencies: { typeorm: '^0.3.20' },
        overrides: {
          '@nestjs/platform-express': { multer: '2.0.2', qs: '^6.0.0' },
          '@nestjs/swagger': '7.3.0',
          leftpad: '1.0.0',
        },
      }));
      appTree.write('apps/api/.env', 'PG_CONNECTION_STRING=mine\n');
      await generator(appTree, options);

      const json = readJson(appTree, 'package.json');
      expect(json.dependencies['@nestjs/common']).toBe('10.3.3');
      expect(json.dependencies['pg']).toBe('github:me/pg');
      expect({ ...json.dependencies, ...json.devDependencies }.typeorm).toBe(
        '^0.3.20'
      );
      expect(json.overrides).toEqual({
        '@nestjs/platform-express': {
          ...apiOverrides['@nestjs/platform-express'],
          multer: '2.0.2',
          qs: '^6.0.0',
        },
        '@nestjs/swagger': '7.3.0',
        '@nestjs/microservices': apiOverrides['@nestjs/microservices'],
        editorconfig: apiOverrides['editorconfig'],
        leftpad: '1.0.0',
      });
      expect(appTree.read('apps/api/.env', 'utf8')).toBe(
        'PG_CONNECTION_STRING=mine\n'
      );
      expect(warnings()).toEqual([
        expect.stringContaining('@nestjs/common "10.3.3"'),
        expect.stringContaining('pg "github:me/pg"'),
        expect.stringContaining('typeorm "^0.3.20"'),
        expect.stringContaining('multer in @nestjs/platform-express'),
        expect.stringContaining('@nestjs/swagger with "7.3.0"'),
        expect.stringContaining('JWT_PRIVATE_KEY, JWT_PUBLIC_KEY'),
      ]);
    });

    it('keeps choices that work, without a warning', async () => {
      updateJson(appTree, 'package.json', (json) => ({
        ...json,
        dependencies: { '@nestjs/common': '^10.4.22', typeorm: '0.3.31' },
        overrides: { '@nestjs/platform-express': { multer: '2.5.1' } },
      }));
      await generator(appTree, options);
      const json = readJson(appTree, 'package.json');
      expect(json.dependencies['@nestjs/common']).toBe('^10.4.22');
      expect(json.dependencies['typeorm']).toBe('0.3.31');
      expect(json.overrides['@nestjs/platform-express'].multer).toBe('2.5.1');
      expect(warnings()).toEqual([]);
    });
  });
});
