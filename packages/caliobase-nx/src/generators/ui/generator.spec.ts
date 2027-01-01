import { logger, readProjectConfiguration, Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { expectSnapshot } from '../../test-utils/expectSnapshot';
import apiGenerator from '../api/generator';
import clientGenerator from '../client/generator';
import generator from './generator';
import { UiGeneratorSchema } from './schema';

describe('ui generator', () => {
  let appTree: Tree;
  const options: UiGeneratorSchema = {
    name: 'ui',
    directory: 'apps',
  };

  beforeEach(async () => {
    appTree = createTreeWithEmptyWorkspace();
  });

  it('should run successfully', async () => {
    await generator(appTree, options);
    const config = readProjectConfiguration(appTree, 'apps-ui');
    expect(config).toBeDefined();

    expectSnapshot(appTree, 'package.json', [
      [
        /"@caliobase\/caliobase-ui": "[0-9.-]+"/g,
        '"@caliobase/caliobase-ui": "*"',
      ],
    ]);
    expectSnapshot(appTree, 'apps/ui/project.json');
    expectSnapshot(appTree, 'apps/ui/src/main.tsx');
    expectSnapshot(appTree, 'apps/ui/src/styles.css');
  });

  it('connects the admin to the only API client', async () => {
    await apiGenerator(appTree, { name: 'api' });
    await clientGenerator(appTree, { name: 'client', apiProjectName: 'api' });
    await generator(appTree, { name: 'cms' });
    expectSnapshot(appTree, 'apps/cms/src/app/app.tsx');
    expect(appTree.children('apps/cms/src/app')).toEqual(['app.tsx']);
  });

  it('asks which client to use when there are several', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation();
    await apiGenerator(appTree, { name: 'api' });
    for (const name of ['one', 'two']) {
      await clientGenerator(appTree, { name, apiProjectName: 'api' });
    }
    await generator(appTree, { name: 'first' });
    expect(warn.mock.calls.join()).toContain('several API clients: one, two');
    expect(appTree.exists('apps/first/src/app/nx-welcome.tsx')).toBe(true);

    warn.mockClear();
    await generator(appTree, { name: 'second', clientProjectName: 'two' });
    expect(warn).not.toHaveBeenCalled();
    expect(appTree.read('apps/second/src/app/app.tsx', 'utf8')).toContain(
      "from '@proj/two'"
    );
    warn.mockRestore();
  });
});
