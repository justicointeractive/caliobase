import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, relative, sep } from 'node:path';
import * as ts from 'typescript';
import type { Manifest } from './release-state';

/** A site and Caliobase must load the same copy of these, so the site picks it. */
const shared = [
  '@nestjs/common',
  '@nestjs/core',
  '@nestjs/swagger',
  '@nestjs/typeorm',
  'aws-cdk-lib',
  'class-transformer',
  'class-validator',
  'constructs',
  'react',
  'react-dom',
  'react-router-dom',
  'reflect-metadata',
  'typeorm',
];

/** Needed by a package's tools while they run, so its own files don't name it. */
const indirect: Record<string, string[]> = {
  // Nx's generators fail with TypeScript 7, which npm would otherwise pick.
  '@caliobase/caliobase-nx': ['typescript'],
};

type Installed = Manifest & {
  types?: string;
  typings?: string;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(join(dir, entry.name))
      : [join(dir, entry.name)]
  );
}

/** Whether the code carries on when this can't be loaded. */
function isInTry(node: ts.Node): boolean {
  return (
    !!node.parent &&
    ((ts.isTryStatement(node.parent) &&
      node.parent.tryBlock === node &&
      !!node.parent.catchClause) ||
      isInTry(node.parent))
  );
}

/** Every module a built JavaScript or type file names. */
function findModules(file: string): { module: string; canFail: boolean }[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const found = source.typeReferenceDirectives.map(({ fileName }) => ({
    module: `@types/${fileName}`,
    canFail: false,
  }));
  const visit = (node: ts.Node) => {
    const name =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
        ? node.argument.literal
        : ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            /require(FromCli)?(\.resolve)?$/.test(node.expression.getText()))
        ? node.arguments[0]
        : undefined;
    if (name && ts.isStringLiteralLike(name)) {
      found.push({ module: name.text, canFail: isInTry(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** What is wrong with a built package's dependency lists. */
export function checkPackageDependencies(
  dist: string,
  modules = 'node_modules'
): string[] {
  const read = (path: string): Installed =>
    JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
  const manifest = read(dist);
  const { dependencies = {}, peerDependencies = {} } = manifest;
  const declared = {
    ...dependencies,
    ...peerDependencies,
    ...manifest.optionalDependencies,
  };
  const optional = (of: Installed, name: string) =>
    of.peerDependenciesMeta?.[name]?.optional === true;

  const used = new Map<string, string>();
  const required = new Set<string>();
  for (const file of listFiles(dist)) {
    // Templates run in the new site, which has its own package.json.
    if (
      !/\.([cm]?js|d\.ts)$/.test(file) ||
      file.includes(`${sep}files${sep}`)
    ) {
      continue;
    }
    for (const { module, canFail } of findModules(file)) {
      const name = module
        .split('/')
        .slice(0, module.startsWith('@') ? 2 : 1)
        .join('/');
      if (
        module.startsWith('.') ||
        name === manifest.name ||
        builtinModules.includes(name.replace(/^node:/, ''))
      ) {
        continue;
      }
      if (!canFail) {
        required.add(name);
      }
      const where = relative(dist, file);
      const types = `@types/${name.replace(/^@(.+)\//, '$1__')}`;
      if (!file.endsWith('.d.ts')) {
        used.set(name, where);
      } else if (!name.startsWith('@types/')) {
        used.set(name, used.get(name) ?? where);
        if (existsSync(join(modules, types))) {
          used.set(types, where);
        }
      } else if (existsSync(join(modules, name))) {
        used.set(name, where);
      }
    }
  }

  const problems: string[] = [];
  for (const [name, where] of used) {
    if (!declared[name]) {
      problems.push(`uses ${name} but does not declare it (${where})`);
    } else if (
      optional(manifest, name) &&
      required.has(name) &&
      !name.startsWith('@types/')
    ) {
      problems.push(`uses ${name}, so it can't be optional (${where})`);
    }
  }
  const neededByOthers = new Set<string>();
  for (const name of Object.keys(declared)) {
    if (!existsSync(join(modules, name))) {
      if (!optional(manifest, name)) {
        problems.push(
          `declares ${name}, which this workspace does not install`
        );
      }
      continue;
    }
    const installed = read(join(modules, name));
    for (const peer of Object.keys(installed.peerDependencies ?? {})) {
      neededByOthers.add(peer);
      if (!declared[peer] && !optional(installed, peer)) {
        problems.push(`declares ${name} but not ${peer}, which ${name} needs`);
      }
    }
  }
  for (const name of Object.keys(declared)) {
    if (
      !used.has(name) &&
      !neededByOthers.has(name) &&
      !indirect[manifest.name]?.includes(name)
    ) {
      problems.push(`declares ${name} but does not use it`);
    }
  }
  for (const name of shared.filter((name) => dependencies[name])) {
    problems.push(
      `lists ${name} in dependencies, so a site can get two copies; use peerDependencies`
    );
  }
  return problems.sort();
}
