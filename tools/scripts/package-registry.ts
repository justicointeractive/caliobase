import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { pick } from 'lodash';
import { json, projects } from './release-state';

const npm = 'https://registry.npmjs.org';

async function passOn(request: IncomingMessage, response: ServerResponse) {
  const hasBody = !['GET', 'HEAD'].includes(request.method ?? 'GET');
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const headers = pick(request.headers, [
    'accept',
    'content-encoding',
    'content-type',
  ]) as Record<string, string>;
  const answer = await fetch(`${npm}${request.url}`, {
    method: request.method,
    headers,
    body: hasBody ? Buffer.concat(chunks) : undefined,
  });
  const contentType = answer.headers.get('content-type');
  response
    .writeHead(
      answer.status,
      contentType ? { 'content-type': contentType } : {}
    )
    .end(Buffer.from(await answer.arrayBuffer()));
}

/**
 * Serves this checkout's built packages the way npm would after a release, and
 * passes every other request on to npm. Nothing is published.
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
      // Not a redirect, because npm can't follow one through a web proxy.
      passOn(request, response).catch((error) =>
        response.writeHead(502).end(String(error))
      );
    }
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/`, server };
}
