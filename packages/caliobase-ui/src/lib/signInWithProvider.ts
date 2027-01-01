import { ICaliobaseApi } from './ICaliobaseApi';
import { promisePopup } from './promisePopup';

/** Opens the provider's sign-in window and returns the person's access token. */
export async function signInWithProvider(api: ICaliobaseApi, provider: string) {
  const {
    data: { authUrl, nonce },
  } = await api.auth.socialAuthUrl({ provider });

  const { id_token: idToken, access_token: providerAccessToken } =
    await promisePopup<{ id_token?: string; access_token?: string }>(authUrl);

  const {
    data: { accessToken },
  } = await api.auth.socialValidate({
    provider,
    idToken,
    accessToken: providerAccessToken,
    nonce,
  });
  return accessToken;
}
