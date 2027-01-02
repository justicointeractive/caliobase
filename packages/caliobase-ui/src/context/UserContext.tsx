import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { FileUploadProgressHandler } from '../lib';
import { assert } from '../lib/assert';
import { bearerToken } from '../lib/bearerToken';
import { getResponseStatus } from '../lib/errorResponse';
import { ICaliobaseApi } from '../lib/ICaliobaseApi';
import { CaliobaseMember } from '../lib/types';
import { FullScreenLoader } from '../screens/FullScreenLoader';
import { useApiContext } from './ApiContext';

export type UserContextProps = ReturnType<typeof useUserContextValue>;

export class DifferentUserError extends Error {
  constructor() {
    super('signed in as a different user');
    this.name = 'DifferentUserError';
  }
}

const UserContext = createContext<UserContextProps>(null!);

export function useUserContext<TApi extends ICaliobaseApi = ICaliobaseApi>() {
  return useContext(UserContext) as Omit<UserContextProps, 'userOrgApi'> & {
    userOrgApi: TApi;
  };
}

export function UserContextProvider({
  children,
  showLoader,
}: {
  showLoader?: boolean;
  children: ReactNode;
}) {
  const value = useUserContextValue();
  const { root } = useApiContext();

  if (
    showLoader !== false &&
    (root == null || (value.accessToken == null) !== (value.user == null))
  ) {
    return <FullScreenLoader />;
  }

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

function useUserContextValue() {
  const [accessToken, setAccessToken] = useState(localStorage['jwt'] ?? null);

  const { caliobaseUiConfiguration } = useApiContext();

  const [user, setUser] = useState<CaliobaseMember | null>(null);

  const [userOrgApi, setUserOrgApi] = useState<ICaliobaseApi | null>(null);

  const createUserOrgApi = useCallback(
    (token: string) =>
      new caliobaseUiConfiguration.Api({
        ...caliobaseUiConfiguration.baseApiParams,
        baseApiParams: {
          headers: { ...bearerToken(token) },
        },
      }),
    [caliobaseUiConfiguration.Api, caliobaseUiConfiguration.baseApiParams]
  );

  useEffect(() => {
    (async () => {
      if (!accessToken) {
        setUser(null);
        setUserOrgApi(null);
      } else {
        const userOrgApi = createUserOrgApi(accessToken);
        const { data: user } = await userOrgApi.auth.getMe();
        setUser(user);
        setUserOrgApi(userOrgApi);
      }
    })().catch((err) => {
      console.error(err);
      // Signed out, or not a member any more. Either way, sign in again.
      if (getResponseStatus(err) === 401) {
        localStorage.removeItem('jwt');
        setAccessToken(null);
      }
    });
  }, [accessToken, createUserOrgApi]);

  const value = useMemo(
    () => ({
      accessToken,
      setAccessToken(value: string | null) {
        setUser(null);
        setUserOrgApi(null);
        if (value == null) {
          localStorage.removeItem('jwt');
        } else {
          localStorage['jwt'] = value;
        }
        setAccessToken(value);
      },
      /**
       * Replaces an expired token without closing the page that is open. Fails
       * when the new token belongs to someone else.
       */
      async renewAccessToken(value: string) {
        const renewedApi = createUserOrgApi(value);
        const { data: renewedUser } = await renewedApi.auth.getMe();
        if (
          renewedUser.user.id !== user?.user.id ||
          renewedUser.organization.id !== user?.organization.id
        ) {
          throw new DifferentUserError();
        }
        localStorage['jwt'] = value;
        setAccessToken(value);
        setUser(renewedUser);
        setUserOrgApi(renewedApi);
      },
      user,
      userOrgApi,
      uploadFile: async (
        file: File,
        onProgress?: FileUploadProgressHandler
      ) => {
        assert(userOrgApi);
        return await caliobaseUiConfiguration.uploadFile(
          userOrgApi,
          file,
          onProgress
        );
      },
    }),
    [accessToken, caliobaseUiConfiguration, createUserOrgApi, user, userOrgApi]
  );

  return value;
}
