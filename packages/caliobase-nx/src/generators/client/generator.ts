import {
  formatFiles,
  generateFiles,
  names,
  offsetFromRoot,
  Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js/src/generators/library/library';
import * as path from 'path';
import { modifyProjectConfiguration } from '../../lib/modifyProjectConfiguration';
import { findProject, resolveProject } from '../../lib/resolveProject';
import { ClientGeneratorSchema } from './schema';

interface NormalizedSchema extends ClientGeneratorSchema {
  projectName: string;
  projectRoot: string;
}

function addFiles(tree: Tree, options: NormalizedSchema) {
  const templateOptions = {
    ...options,
    ...names(options.name),
    offsetFromRoot: offsetFromRoot(options.projectRoot),
    tmpl: '',
  };
  generateFiles(
    tree,
    path.join(__dirname, 'files'),
    options.projectRoot,
    templateOptions
  );
}

export default async function (tree: Tree, options: ClientGeneratorSchema) {
  const normalizedOptions = {
    ...options,
    ...resolveProject(tree, options, 'libs'),
  };
  const normalizedApiProjectName = findProject(
    tree,
    options.apiProjectName,
    'apps'
  );
  await libraryGenerator(tree, {
    name: normalizedOptions.projectName,
    directory: normalizedOptions.projectRoot,
    // Nx asks about these in a terminal when they aren't set.
    bundler: 'tsc',
    linter: 'eslint',
    unitTestRunner: 'jest',
    skipFormat: true,
  });
  // Nx's sample test imports a function that the generated client doesn't have.
  tree.delete(
    `${normalizedOptions.projectRoot}/src/lib/${normalizedOptions.projectName}.spec.ts`
  );
  addFiles(tree, normalizedOptions);
  modifyProjectConfiguration(tree, normalizedOptions.projectName, (config) => {
    config.targets = {
      ...config.targets,
      'generate-sources': {
        executor: '@caliobase/caliobase-nx:swagger-client',
        outputs: ['{projectRoot}/src'],
        options: {
          input: `./${normalizedOptions.projectRoot}/assets/openapi.json`,
          output: `./${normalizedOptions.projectRoot}/src/lib`,
          name: `${normalizedOptions.projectName}.ts`,
        },
        dependsOn: [{ projects: 'dependencies', target: 'swagger' }],
      },
    };
    config.implicitDependencies = [
      ...(config.implicitDependencies ?? []),
      normalizedApiProjectName,
    ];

    return config;
  });
  modifyProjectConfiguration(
    tree,
    normalizedApiProjectName,
    (apiProjectConfig) => {
      apiProjectConfig.targets = {
        ...apiProjectConfig.targets,
        swagger: {
          executor: 'nx:run-commands',
          outputs: [`{workspaceRoot}/${normalizedOptions.projectRoot}/assets`],
          dependsOn: [
            {
              target: 'build',
              projects: 'self',
            },
          ],
          options: {
            // Lets a site without migrations yet write its first one.
            env: { NODE_ENV: 'development' },
            command: `node ./dist/${apiProjectConfig.root}/main.js --write-swagger=./${normalizedOptions.projectRoot}/assets/openapi.json --exit-after-codegen`,
          },
        },
      };

      return apiProjectConfig;
    }
  );

  // TODO: update nx.json's targetDefaults build dependsOn "^generate-sources", "generate-sources"

  await formatFiles(tree);
}
