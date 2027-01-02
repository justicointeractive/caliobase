import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { checkPackageDependencies } from './package-dependencies';
import { projects } from './release-state';

for (const { root, manifest } of projects()) {
  test(`${manifest.name} declares what its build uses`, () =>
    assert.deepEqual(checkPackageDependencies(join('dist', root)), []));
}

function check(manifest: object, files: Record<string, string>): string[] {
  const root = mkdtempSync(join(tmpdir(), 'caliobase-dependencies-'));
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const install = (name: string, rest = {}) =>
    write(
      `node_modules/${name}/package.json`,
      JSON.stringify({ name, version: '1.0.0', ...rest })
    );
  try {
    install('left', {
      peerDependencies: { react: '*', extra: '*' },
      peerDependenciesMeta: { extra: { optional: true } },
    });
    install('react');
    install('@types/react');
    write(
      'dist/package.json',
      JSON.stringify({ name: 'self', version: '1.0.0', ...manifest })
    );
    for (const [path, content] of Object.entries(files)) {
      write(`dist/${path}`, content);
    }
    return checkPackageDependencies(
      join(root, 'dist'),
      join(root, 'node_modules')
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('finds undeclared, unused, optional and unshared packages', () => {
  assert.deepEqual(
    check(
      { dependencies: { left: '1' } },
      {
        'index.js': `require('node:fs'); require('./other'); import('left/sub');`,
        'index.d.ts': `export type Node = import('react').ReactNode;`,
      }
    ),
    [
      'declares left but not react, which left needs',
      'uses @types/react but does not declare it (index.d.ts)',
      'uses react but does not declare it (index.d.ts)',
    ]
  );
  assert.deepEqual(check({ dependencies: { left: '1', react: '1' } }, {}), [
    'declares left but does not use it',
    'lists react in dependencies, so a site can get two copies; use peerDependencies',
  ]);
  assert.deepEqual(
    check(
      {
        peerDependencies: { react: '1' },
        peerDependenciesMeta: { react: { optional: true } },
      },
      { 'index.js': `export * from 'react';` }
    ),
    ["uses react, so it can't be optional (index.js)"]
  );
});
test('lets a package be optional only where the code can do without it', () => {
  const manifest = {
    peerDependencies: { missing: '1' },
    peerDependenciesMeta: { missing: { optional: true } },
  };
  const guarded = `try { require('missing'); } catch { }`;
  assert.deepEqual(check(manifest, { 'index.js': guarded }), []);
  assert.deepEqual(check({}, { 'index.js': guarded }), [
    'uses missing but does not declare it (index.js)',
  ]);
  for (const unguarded of [
    `${guarded} require('missing');`,
    `try { } catch { require('missing'); }`,
    `try { require('missing'); } finally { }`,
  ]) {
    assert.deepEqual(check(manifest, { 'index.js': unguarded }), [
      "uses missing, so it can't be optional (index.js)",
    ]);
  }
});
test('accepts correct lists and ignores templates for new sites', () => {
  assert.deepEqual(
    check(
      {
        dependencies: { left: '1' },
        peerDependencies: { react: '1', '@types/react': '1' },
        peerDependenciesMeta: { '@types/react': { optional: true } },
      },
      {
        'index.js': `import left from 'left';`,
        'index.d.ts': `/// <reference types="react" />`,
        'src/files/main.js': `require('only-in-the-new-site');`,
      }
    ),
    []
  );
});
