import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'path';
import { storage } from './src/storage';

const workspaceRoot = resolve(__dirname, '../..');
const dataDirectory = resolve(workspaceRoot, 'tmp/cms-e2e/data');

export default defineConfig({
  testDir: './src',
  outputDir: resolve(workspaceRoot, 'tmp/cms-e2e/results'),
  globalSetup: './src/globalSetup.ts',
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
  workers: 2,
  use: {
    baseURL: 'http://localhost:5200',
    locale: 'en-US',
    timezoneId: 'America/New_York',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'computer',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
      },
    },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: [
    {
      command: [
        `rm -rf ${dataDirectory}`,
        `mkdir -p ${dataDirectory}`,
        'npx ts-node --project examples/api/tsconfig.app.json -r tsconfig-paths/register examples/api/src/main.ts',
      ].join(' && '),
      cwd: workspaceRoot,
      timeout: 180_000,
      url: 'http://localhost:5201/api/root',
      env: {
        EXAMPLE_DATA_DIRECTORY: dataDirectory,
        AWS_ACCESS_KEY_ID: storage.accessKeyId,
        AWS_SECRET_ACCESS_KEY: storage.secretAccessKey,
        S3_BUCKET: storage.bucket,
        S3_ENDPOINT: storage.endpoint,
        STATIC_FILE_BASEURL: storage.publicUrl,
      },
    },
    {
      command: 'npx nx serve examples-cms --host=localhost --hmr=false',
      cwd: workspaceRoot,
      url: 'http://localhost:5200',
      timeout: 180_000,
      env: { NODE_ENV: 'development', NX_DAEMON: 'false' },
    },
  ],
});
