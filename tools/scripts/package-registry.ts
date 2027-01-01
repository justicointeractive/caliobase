import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { json, projects } from './release-state';

const npm = 'https://registry.npmjs.org';

/**
 * Serves this checkout's built packages the way npm would after a release, and
 * redirects every other request to npm. Nothing is published.
 */
export async function startPackageRegistry(
  packDir: string
): Promise<{ url: string; server: Server }> {
  mkdirSync(packDir, { recursive: true });
  const packages = new Map(
    projects().map(({ root, manifest }) => {
      const dist = join('dist', root);
      const file = execFileSync(
        'npm',
        ['pack', '--silent', '--pack-destination', packDir, `./${dist}`],
        { encoding: 'utf8' }
      ).trim();
      const tarball = readFileSync(join(packDir, file));
      return [
        manifest.name,
        {
          file,
          tarball,
          manifest: json(join(dist, 'package.json')),
          integrity: `sha512-${createHash('sha512')
            .update(tarball)
            .digest('base64')}`,
        },
      ];
    })
  );
  const server = createServer((request, response) => {
    const path = decodeURIComponent((request.url ?? '/').split('?')[0]);
    const tarball = [...packages.values()].find(
      ({ file }) => path === `/-/${file}`
    );
    const local = packages.get(path.slice(1));
    if (tarball) {
      response.end(tarball.tarball);
    } else if (local) {
      const { version } = local.manifest;
      const url = `http://${request.headers.host}/-/${basename(local.file)}`;
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify({
          name: local.manifest.name,
          'dist-tags': { latest: version },
          versions: {
            [version]: {
              ...local.manifest,
              dist: { tarball: url, integrity: local.integrity },
            },
          },
        })
      );
    } else {
      response.writeHead(307, { location: `${npm}${request.url}` }).end();
    }
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, server };
}
