import { promisePopup } from './promisePopup';

export type SocialSignInResult = {
  id_token?: string;
  access_token?: string;
  state?: string;
};

/**
 * Opens a sign-in service's window and waits for its answer. The answer has to
 * come from the address that the service returns to, and carry the `state` of
 * this sign-in.
 */
export async function socialSignInPopup(
  authUrl: string
): Promise<SocialSignInResult> {
  const { searchParams } = new URL(authUrl);
  const returnsTo = searchParams.get('redirect_uri');
  const state = searchParams.get('state');

  const answer = await promisePopup<SocialSignInResult>(authUrl, {
    origin: returnsTo ? new URL(returnsTo).origin : undefined,
  }).catch((reason) => {
    const message = reason?.error_description ?? reason?.error;
    throw typeof message === 'string' ? new Error(message) : reason;
  });

  if (state != null && answer?.state !== state) {
    throw new Error(
      `The answer isn't from the sign-in you started. Please start again.`
    );
  }

  return answer;
}
