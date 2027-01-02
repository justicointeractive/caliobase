import {
  addDependenciesToPackageJson,
  installPackagesTask,
  logger,
  readJson,
  Tree,
  updateJson,
} from '@nx/devkit';
import { pick } from 'lodash';
import { subset, valid, validRange } from 'semver';

/**
 * The versions a new site gets. They are devDependencies, so the release checks
 * keep them current but npm doesn't install a second NestJS with this package.
 * Read from here because what is installed nearby may be another version.
 */
const { devDependencies: pinned }: { devDependencies: Record<string, string> } =
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('../../package.json');

export const workspaceProjectVersions = {
  '@caliobase/caliobase-ui': pinned['@caliobase/caliobase-ui'],
  '@caliobase/caliobase': pinned['@caliobase/caliobase'],
};

export const versions = {
  nodemailer: '^10.1.4',
  '@nestjs/swagger': pinned['@nestjs/swagger'],
  '@nestjs/common': pinned['@nestjs/common'],
  '@nestjs/core': pinned['@nestjs/core'],
  '@nestjs/platform-express': pinned['@nestjs/platform-express'],
  '@nestjs/testing': pinned['@nestjs/common'],
  // Later versions need Prettier 3, but Nx adds Prettier 2.
  '@nestjs/schematics': '~11.0.5',
  '@nestjs/typeorm': '^10.0.2',
  '@aws-sdk/client-sesv2': '^3.1000.0',
  // Peer dependencies of the API. Nx installs without adding missing ones.
  'class-transformer': '^0.5.1',
  'class-validator': '^0.14.4',
  react: '^18.2.0',
  'react-dom': '^18.2.0',
  pg: '^8.7.3',
  typeorm: '^0.3.31',
  autoprefixer: '^10.4.13',
  postcss: '^8.4.38',
  'postcss-import': '^14.1.0',
  'react-router-dom': '^7.18.3',
  tailwindcss: '^3.4.3',
  ...workspaceProjectVersions,
};

/**
 * Without these, npm installs versions with published advisories: NestJS 10 pins
 * some, and Nx's build tools hold back minimatch. The ioredis entry lets npm
 * install NestJS 10 and TypeORM 0.3 with overrides and no lockfile. The API's
 * README lists them for existing sites, except the one for Nx's build tools.
 */
export const apiOverrides: Record<string, Record<string, string>> = {
  '@nestjs/platform-express': {
    multer: '^2.5.0',
    'body-parser': '^1.20.9',
    express: '^4.22.3',
  },
  '@nestjs/swagger': {
    'js-yaml': '^4.3.3',
    lodash: '^4.18.1',
  },
  '@nestjs/microservices': {
    ioredis: '^5.0.4',
  },
  editorconfig: {
    minimatch: '^9.0.9',
  },
};

export type Dependency = keyof typeof versions;

type PackageJson = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  overrides?: Record<string, string | Record<string, string>>;
};

export function pickVersions(dependencies: Dependency[]) {
  return pick(versions, dependencies);
}

/**
 * Remembers what package.json asked for. Call it before running an Nx generator:
 * Nx adds its own versions, such as NestJS 11, and raises existing ones.
 */
export function rememberDependencies(tree: Tree) {
  const { dependencies, devDependencies } = readJson<PackageJson>(
    tree,
    'package.json'
  );
  const existing: Record<string, string> = {
    ...devDependencies,
    ...dependencies,
  };

  /**
   * Adds the versions Caliobase needs in place of the ones Nx added. Keeps a
   * version the project already had, and warns if Caliobase may not work with it.
   */
  return function addDependencyVersionsToPackageJson(
    dependencies: Dependency[],
    devDependencies: Dependency[] = []
  ) {
    const all = pickVersions([...dependencies, ...devDependencies]);
    const wanted: Record<string, string> = {};
    for (const [name, needed] of Object.entries(all)) {
      wanted[name] = existing[name] ?? needed;
      if (!accepts(wanted[name], needed)) {
        logger.warn(
          `package.json already has ${name} "${wanted[name]}". It was kept, but Caliobase needs "${needed}".`
        );
      }
    }
    addDependenciesToPackageJson(
      tree,
      pick(wanted, dependencies),
      pick(wanted, devDependencies)
    );
    // Nx only ever raises a version, so set the exact ones here.
    updateJson<PackageJson>(tree, 'package.json', (json) => {
      for (const section of [json.dependencies, json.devDependencies]) {
        for (const name of Object.keys(section ?? {})) {
          if (section && name in wanted) {
            section[name] = wanted[name];
          }
        }
      }
      return json;
    });
    return () => installPackagesTask(tree);
  };
}

/** Whether every version the range allows is one that Caliobase works with. */
function accepts(range: string, needed: string) {
  const compatible = valid(needed) ? `^${needed}` : needed;
  return validRange(range) != null && subset(range, compatible);
}

/** Adds the API overrides, keeping and reporting any the project already has. */
export function addApiOverrides(tree: Tree) {
  updateJson<PackageJson>(tree, 'package.json', (json) => {
    const overrides = { ...json.overrides };
    for (const [parent, children] of Object.entries(apiOverrides)) {
      const current = overrides[parent];
      if (typeof current === 'string') {
        logger.warn(
          `package.json already overrides ${parent} with "${current}". It was kept, so these were not added for it: ${JSON.stringify(
            children
          )}`
        );
        continue;
      }
      for (const [name, needed] of Object.entries(children)) {
        const kept = current?.[name];
        if (kept != null && !(validRange(kept) && subset(kept, needed))) {
          logger.warn(
            `package.json already overrides ${name} in ${parent} with "${kept}". It was kept, but versions outside "${needed}" have published advisories.`
          );
        }
      }
      overrides[parent] = { ...children, ...current };
    }
    return { ...json, overrides };
  });
}
