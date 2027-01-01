# Example admin browser tests

These run the example admin against its real API, a new SQLite database and an
S3-compatible server, at phone and computer width.

1. Start the storage server from `packages/test-infra`:
   `docker compose up -d rustfs init-rustfs`
2. Install the browser once: `npx playwright install chromium`
3. From the repository root, run `npm run e2e`

Ports 5200 and 5201 must be free. Screenshots go to `tmp/cms-e2e/results`.
