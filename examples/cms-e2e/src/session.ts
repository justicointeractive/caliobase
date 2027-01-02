import { Page } from '@playwright/test';
import { createPrivateKey } from 'crypto';
import { SignJWT } from 'jose';

/** The secretary's sign-in, made once in the global setup. */
export function token() {
  const value = process.env['E2E_TOKEN'];
  if (!value) {
    throw new Error('the global setup did not sign in');
  }
  return value;
}

export async function signIn(page: Page, accessToken = token()) {
  await page.addInitScript((jwt) => {
    localStorage.setItem('jwt', jwt);
  }, accessToken);
}

/** Signs a token the way the API does, but one that ended an hour ago. */
export async function createExpiredToken(accessToken = token()) {
  const [, payload] = accessToken.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const key = Buffer.from(process.env['JWT_PRIVATE_KEY'] ?? '', 'base64');
  return await new SignJWT({ ...claims })
    .setProtectedHeader({ alg: 'RS256' })
    .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
    .sign(createPrivateKey(key));
}

/** Ends the session that the page uses now. A later sign-in still works. */
export async function expireSession(page: Page, accessToken = token()) {
  const expiredToken = await createExpiredToken(accessToken);
  await page.route('**/api/example/**', async (route) => {
    const headers = route.request().headers();
    const isOldSession = headers['authorization'] === `Bearer ${accessToken}`;
    await route.continue({
      headers: isOldSession
        ? { ...headers, authorization: `Bearer ${expiredToken}` }
        : headers,
    });
  });
}
