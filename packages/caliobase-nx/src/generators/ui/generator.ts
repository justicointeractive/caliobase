import {
  formatFiles,
  generateFiles,
  GeneratorCallback,
  getProjects,
  logger,
  names,
  offsetFromRoot,
  readJson,
  readProjectConfiguration,
  runTasksInSerial,
  Tree,
} from '@nx/devkit';
import { Linter } from '@nx/eslint';
import { applicationGenerator } from '@nx/react';
import * as path from 'path';
import { modifyProjectConfiguration } from '../../lib/modifyProjectConfiguration';
import { findProject, resolveProject } from '../../lib/resolveProject';
import { rememberDependencies } from '../../lib/versions';
import { UiGeneratorSchema } from './schema';
import assert = require('assert');

interface NormalizedSchema extends UiGeneratorSchema {
  projectName: string;
  projectRoot: string;
}

/** The import path of the generated API client that the admin should use. */
function findClientImportPath(tree: Tree, options: UiGeneratorSchema) {
  const projects = getProjects(tree);
  const clients = options.clientProjectName
    ? [findProject(tree, options.clientProjectName, 'libs')]
    : [...projects.keys()].filter((name) =>
        Object.values(projects.get(name)?.targets ?? {}).some(
          ({ executor }) =>
            executor === '@caliobase/caliobase-nx:swagger-client'
        )
      );
  if (clients.length !== 1) {
    logger.warn(
      `The new app shows Nx's welcome page, not the Caliobase admin, because ${
        clients.length
          ? `there are several API clients: ${clients.join(', ')}`
          : 'this workspace has no API client'
      }. Run the client generator first if you need to, then run this one with --clientProjectName.`
    );
    return null;
  }
  const { root } = readProjectConfiguration(tree, clients[0]);
  return readJson<{ name: string }>(tree, `${root}/package.json`).name;
}

function addFiles(
  tree: Tree,
  options: NormalizedSchema,
  clientImportPath: string | null
) {
  const templateOptions = {
    ...options,
    ...names(options.name),
    offsetFromRoot: offsetFromRoot(options.projectRoot),
    clientImportPath,
    tmpl: '',
  };
  generateFiles(
    tree,
    path.join(__dirname, 'files'),
    options.projectRoot,
    templateOptions
  );
  if (clientImportPath) {
    // Nx wrote these a moment ago for its welcome page.
    for (const file of ['nx-welcome.tsx', 'app.spec.tsx', 'app.module.css']) {
      tree.delete(`${options.projectRoot}/src/app/${file}`);
    }
    generateFiles(
      tree,
      path.join(__dirname, 'files-admin'),
      options.projectRoot,
      templateOptions
    );
  }
}

export default async function (tree: Tree, options: UiGeneratorSchema) {
  const tasks: GeneratorCallback[] = [];
  const normalizedOptions = {
    ...options,
    ...resolveProject(tree, options, 'apps'),
  };
  const clientImportPath = findClientImportPath(tree, options);
  const addDependencyVersionsToPackageJson = rememberDependencies(tree);
  await applicationGenerator(tree, {
    name: normalizedOptions.projectName,
    directory: normalizedOptions.projectRoot,
    // Nx's Cypress test only checks the welcome page that the admin replaces.
    e2eTestRunner: clientImportPath ? 'none' : 'cypress',
    // Nx asks about these in a terminal when they aren't set.
    bundler: 'webpack',
    routing: false,
    linter: Linter.EsLint,
    unitTestRunner: 'jest',
    skipFormat: true,
    style: 'css',
  });
  addFiles(tree, normalizedOptions, clientImportPath);
  modifyProjectConfiguration(tree, normalizedOptions.projectName, (config) => {
    assert(config.targets);
    config.targets['serve'].options[
      'proxyConfig'
    ] = `${normalizedOptions.projectRoot}/proxy.conf.json`;
    return config;
  });
  await formatFiles(tree);

  tasks.push(
    addDependencyVersionsToPackageJson(
      ['@caliobase/caliobase-ui', 'react-router-dom'],
      ['autoprefixer', 'postcss', 'postcss-import', 'tailwindcss']
    )
  );

  return runTasksInSerial(...tasks);
}
