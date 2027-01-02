import { addDependenciesToPackageJson, Tree } from '@nx/devkit';
import { pick } from 'lodash';

/**
 * The versions a new site gets. They are devDependencies, so the release checks
 * keep them current but npm doesn't install a second NestJS with this package.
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
  '@nestjs/schematics': '11.0.5',
  '@nestjs/testing': pinned['@nestjs/common'],
  '@aws-sdk/client-sesv2': '^3.1000.0',
  ...workspaceProjectVersions,
};

export type Dependency = keyof typeof versions;

export function pickVersions(dependencies: Dependency[]) {
  return pick(versions, dependencies);
}

export function addDependencyVersionsToPackageJson(
  tree: Tree,
  dependencies: Dependency[],
  devDependencies?: Dependency[]
) {
  devDependencies = [...(devDependencies ?? [])];

  for (const dependency of dependencies) {
    const typesDependency = `@types/${dependency}`;
    if (
      !(devDependencies as string[]).includes(typesDependency) &&
      typesDependency in versions
    ) {
      devDependencies.push(typesDependency as Dependency);
    }
  }

  return addDependenciesToPackageJson(
    tree,
    pickVersions(dependencies),
    pickVersions(devDependencies)
  );
}
