import {
  CreateBucketCommand,
  PutBucketCorsCommand,
  PutBucketPolicyCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { request } from '@playwright/test';
import { secretary } from './people';
import { storage } from './storage';

export default async function globalSetup() {
  await prepareBucket();
  await createWebsite();
}

/** Sets the same rules that a real site sets on its own bucket. */
async function prepareBucket() {
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: storage.endpoint,
    credentials: storage,
  });
  const Bucket = storage.bucket;

  try {
    await s3.send(new CreateBucketCommand({ Bucket }));
  } catch (error) {
    if (
      !(error instanceof S3ServiceException) ||
      error.name !== 'BucketAlreadyOwnedByYou'
    ) {
      throw error;
    }
  }

  await s3.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: ['http://localhost:5200'],
            AllowedMethods: ['GET', 'PUT'],
            AllowedHeaders: ['*'],
            ExposeHeaders: ['ETag'],
          },
        ],
      },
    })
  );
  await s3.send(
    new PutBucketPolicyCommand({
      Bucket,
      Policy: JSON.stringify({
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Principal: '*',
            Action: 's3:GetObject',
            Resource: `arn:aws:s3:::${Bucket}/*`,
          },
        ],
      }),
    })
  );
}

/** Signs in once for every test, because password sign-ins are rate limited. */
async function createWebsite() {
  const api = await request.newContext({ baseURL: 'http://localhost:5201' });
  const { email, password } = secretary;

  const post = async (path: string, data: object, token?: string) => {
    const response = await api.post(path, {
      data,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok()) {
      throw new Error(`${path} failed: ${await response.text()}`);
    }
    return await response.json();
  };

  const member = await post('/api/root', {
    user: secretary,
    organization: { profile: { name: 'Maple Street Church' } },
  });
  const { accessToken } = await post('/api/auth/user/login', {
    email,
    password,
  });
  const session = await post(
    `/api/organization/${member.organization.id}/token`,
    {},
    accessToken
  );

  process.env['E2E_TOKEN'] = session.accessToken;
  await api.dispose();
}
