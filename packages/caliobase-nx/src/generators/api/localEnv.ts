import { logger, Tree } from '@nx/devkit';
import { generateKeyPairSync } from 'crypto';

/**
 * Writes the settings a new API needs to start on a person's own computer. Nx
 * loads this file when it runs the project. It holds a new signing key, so git
 * must ignore it.
 */
export function addLocalEnv(tree: Tree, projectRoot: string) {
  const path = `${projectRoot}/.env`;
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const base64 = (key: string) => Buffer.from(key).toString('base64');
  const settings = {
    PG_CONNECTION_STRING:
      'postgresql://postgres:postgres@localhost:5432/postgres',
    CMS_HOSTNAME: 'localhost:4200',
    EMAIL_FROM_ADDRESS: 'caliobase@example.com',
    JWT_PRIVATE_KEY: base64(privateKey),
    JWT_PUBLIC_KEY: base64(publicKey),
  };

  const existing = tree.read(path, 'utf8');
  if (existing == null) {
    tree.write(
      path,
      [
        '# For this computer only. Git ignores this file. Use new keys anywhere else.',
        ...Object.entries(settings).map(([name, value]) => `${name}=${value}`),
        '',
      ].join('\n')
    );
  } else {
    const missing = Object.keys(settings).filter(
      (name) =>
        !new RegExp(`^\\s*(export\\s+)?${name}\\s*=`, 'm').test(existing)
    );
    if (missing.length) {
      logger.warn(
        `${path} already exists and was not changed. The API also needs: ${missing.join(
          ', '
        )}`
      );
    }
  }

  const ignored = tree.read('.gitignore', 'utf8') ?? '';
  if (
    !ignored.split(/\r?\n/).some((line) => /^(\*\*\/)?\.env$/.test(line.trim()))
  ) {
    tree.write(
      '.gitignore',
      `${ignored}${ignored && !ignored.endsWith('\n') ? '\n' : ''}.env\n`
    );
  }
}
