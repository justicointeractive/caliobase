import {
  getProjects,
  getWorkspaceLayout,
  joinPathFragments,
  names,
  Tree,
} from '@nx/devkit';

/** Where a new project goes and what it is called. */
export function resolveProject(
  tree: Tree,
  options: { name: string; directory?: string },
  kind: 'apps' | 'libs'
) {
  const name = names(options.name).fileName;
  const directory = options.directory && names(options.directory).fileName;
  const layout = getWorkspaceLayout(tree);
  const layoutDir = kind === 'apps' ? layout.appsDir : layout.libsDir;

  // The layout folder is "." until the workspace has one, so the same command
  // must not give "apps/cms" the first time and "apps/apps/cms" the next.
  const parent = !directory
    ? layoutDir === '.'
      ? kind
      : layoutDir
    : layoutDir === '.' || directory.split('/')[0] === layoutDir
    ? directory
    : `${layoutDir}/${directory}`;

  return {
    projectName: (directory ? `${directory}/${name}` : name).replace(
      /\//g,
      '-'
    ),
    projectRoot: joinPathFragments(parent, name),
  };
}

/** Accepts "api" for a project that `--directory=apps` named "apps-api". */
export function findProject(
  tree: Tree,
  name: string,
  kind: 'apps' | 'libs'
): string {
  const projects = getProjects(tree);
  const found = [name, `${kind}-${name}`].find((candidate) =>
    projects.has(candidate)
  );
  if (!found) {
    throw new Error(
      `There is no project named "${name}". This workspace has: ${
        [...projects.keys()].join(', ') || 'no projects'
      }`
    );
  }
  return found;
}
