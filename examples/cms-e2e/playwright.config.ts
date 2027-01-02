import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'path';
import { storage } from './src/storage';

const workspaceRoot = resolve(__dirname, '../..');
const dataDirectory = resolve(workspaceRoot, 'tmp/cms-e2e/data');

/** These run at every phone size, and the other tests at one. */
const phoneTests = /phone\w*\.spec\.ts/;
const android = { ...devices['Pixel 7'], deviceScaleFactor: 2 };
const phones = [
  {
    ...android,
    name: 'phone-320',
    viewport: { width: 320, height: 640 },
  },
  { ...devices['iPhone 14'], name: 'phone-390' },
  {
    ...android,
    name: 'phone-430',
    viewport: { width: 430, height: 800 },
  },
  {
    ...android,
    name: 'phone-sideways',
    viewport: { width: 844, height: 340 },
  },
];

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
      testIgnore: phoneTests,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
      },
    },
    {
      name: 'phone',
      testIgnore: phoneTests,
      use: devices['Pixel 7'],
    },
    ...phones.map(({ name, ...use }) => ({
      name,
      testMatch: phoneTests,
      use,
    })),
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
