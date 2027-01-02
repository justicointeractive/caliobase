import {
  formatFiles,
  generateFiles,
  GeneratorCallback,
  names,
  offsetFromRoot,
  runTasksInSerial,
  Tree,
} from '@nx/devkit';
import { applicationGenerator } from '@nx/nest/src/generators/application/application';
import * as path from 'path';
import { modifyProjectConfiguration } from '../../lib/modifyProjectConfiguration';
import { resolveProject } from '../../lib/resolveProject';
import { addApiOverrides, rememberDependencies } from '../../lib/versions';
import { addLocalEnv } from './localEnv';
import { ApiGeneratorSchema } from './schema';
import assert = require('assert');

interface NormalizedSchema extends ApiGeneratorSchema {
  projectName: string;
  projectRoot: string;
}

function addFiles(tree: Tree, options: NormalizedSchema) {
  const templateOptions = {
    cmsProjectName: null,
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

export default async function (tree: Tree, options: ApiGeneratorSchema) {
  const tasks: GeneratorCallback[] = [];

  const normalizedOptions = {
    ...options,
    ...resolveProject(tree, options, 'apps'),
  };
  const addDependencyVersionsToPackageJson = rememberDependencies(tree);

  await applicationGenerator(tree, {
    name: normalizedOptions.projectName,
    directory: normalizedOptions.projectRoot,
    // Nx's test waits on port 3000, which is not where this API runs.
    e2eTestRunner: 'none',
  });

  addFiles(tree, normalizedOptions);

  modifyProjectConfiguration(tree, normalizedOptions.projectName, (config) => {
    assert(config.targets);
    Object.assign(config.targets['build'].options, {
      tsPlugins: ['@nestjs/swagger/plugin'],
      generatePackageJson: true,
    });
    return config;
  });

  tasks.push(
    addDependencyVersionsToPackageJson(
      [
        'nodemailer',
        '@caliobase/caliobase',
        '@nestjs/swagger',
        '@nestjs/common',
        '@nestjs/core',
        '@nestjs/platform-express',
        '@nestjs/typeorm',
        '@aws-sdk/client-sesv2',
        'class-transformer',
        'class-validator',
        'pg',
        'react',
        'react-dom',
        'typeorm',
      ],
      ['@nestjs/schematics', '@nestjs/testing']
    )
  );
  addApiOverrides(tree);
  addLocalEnv(tree, normalizedOptions.projectRoot);

  await formatFiles(tree);

  return runTasksInSerial(...tasks);
}
