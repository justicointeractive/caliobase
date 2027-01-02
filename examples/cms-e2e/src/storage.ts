const bucket = 'caliobase-example';

// An IP address makes AWS clients put the bucket in the path. The test server
// only applies a bucket's browser rules to that kind of address.
const endpoint = process.env['E2E_STORAGE_URL'] ?? 'http://127.0.0.1:9000';

/** The test-only storage server from `packages/test-infra`. */
export const storage = {
  bucket,
  endpoint,
  publicUrl: `${endpoint}/${bucket}/`,
  accessKeyId: 'testtest',
  secretAccessKey: 'testtest',
};
