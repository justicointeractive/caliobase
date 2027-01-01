import { readProjectConfiguration, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { expectSnapshot } from '../../test-utils/expectSnapshot';
import apiGenerator from '../api/generator';
import generator from './generator';
import { ClientGeneratorSchema } from './schema';

describe('client generator', () => {
  let appTree: Tree;
  const options: ClientGeneratorSchema = {
    name: 'client',
    apiProjectName: 'api',
    directory: 'libs',
  };

  beforeEach(async () => {
    appTree = createTreeWithEmptyWorkspace();
    await apiGenerator(appTree, { name: 'api', directory: 'apps' });
  });

  it('should run successfully', async () => {
    await generator(appTree, options);
    const config = readProjectConfiguration(appTree, 'libs-client');
    expect(config).toBeDefined();
    expectSnapshot(appTree, 'package.json', [
      [/"@caliobase\/caliobase": "[0-9.-]+"/g, '"@caliobase/caliobase": "*"'],
    ]);
    expectSnapshot(appTree, 'apps/api/src/main.ts');
    expectSnapshot(appTree, 'libs/client/project.json');
    expectSnapshot(appTree, 'libs/client/src/index.ts');
    expectSnapshot(appTree, 'libs/client/src/lib/libs-client.ts');
    expect(appTree.exists('libs/client/src/lib/libs-client.spec.ts')).toBe(
      false
    );
  });

  it('finds the API by its project name or its short name', async () => {
    await apiGenerator(appTree, { name: 'plain' });
    await generator(appTree, { name: 'one', apiProjectName: 'plain' });
    await generator(appTree, { name: 'two', apiProjectName: 'api' });
    const api = (name: string) =>
      readProjectConfiguration(appTree, name).implicitDependencies;
    expect(api('one')).toEqual(['plain']);
    expect(api('two')).toEqual(['apps-api']);
    await expect(
      generator(appTree, { name: 'three', apiProjectName: 'missing' })
    ).rejects.toThrow('There is no project named "missing"');
  });
});
