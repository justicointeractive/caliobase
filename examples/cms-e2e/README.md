# Example admin browser tests

These run the example admin against its real API, a new SQLite database and an
S3-compatible server, at phone and computer width.

1. Start the storage server from `packages/test-infra`:
   `docker compose up -d rustfs init-rustfs`
2. Install the browsers once: `npx playwright install chromium webkit`
3. From the repository root, run `npm run e2e`

Ports 5200 and 5201 must be free. Set `E2E_STORAGE_URL` if the storage server
isn't at `http://127.0.0.1:9000`. Screenshots go to `tmp/cms-e2e/results`.

`phoneScreens.ts` lists every screen. Add a new screen there, and
`phoneScreens.spec.ts` checks at 320, 390 and 430 pixels, and sideways, that it
fits, is easy to touch and has no known accessibility problems. The 390-pixel
project uses WebKit, the engine of iPhones. `phoneTasks.spec.ts` does the
everyday tasks by touch.
