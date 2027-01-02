import { FloatingTree } from '@floating-ui/react-dom-interactions';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import ModalContainer from 'react-modal-promise';
import {
  createBrowserRouter,
  RouterProvider,
  useInRouterContext,
  useRouteError,
} from 'react-router-dom';
import { useAsyncEffectState } from 'use-async-effect-state';
import { ApiContextProvider } from '../context/ApiContext';
import { UnsavedChangesProvider } from '../context/UnsavedChangesContext';
import { UserContextProvider } from '../context/UserContext';
import { CaliobaseUiConfiguration, ICaliobaseApi } from '../lib';

export type CaliobaseProvidersProps<T extends ICaliobaseApi> = {
  configuration: CaliobaseUiConfiguration<T>;
  children?: ReactNode;
  showLoader?: boolean;
};

export function CaliobaseProviders<T extends ICaliobaseApi>({
  configuration: caliobaseUiConfiguration,
  children,
  showLoader,
}: CaliobaseProvidersProps<T>) {
  const api = useMemo(
    () =>
      new caliobaseUiConfiguration.Api(caliobaseUiConfiguration.baseApiParams),
    [caliobaseUiConfiguration]
  );

  const [rootReloadId, setRootReloadId] = useState(0);
  const [root] = useAsyncEffectState(
    undefined,
    async (signal) => {
      return (await api.root.getRoot({ signal })).data;
    },
    [api, rootReloadId]
  );

  const reloadRoot = useCallback(() => {
    setRootReloadId((r) => r + 1);
  }, []);

  const context = useMemo(
    () => ({
      caliobaseUiConfiguration,
      api,
      root,
      reloadRoot,
    }),
    [caliobaseUiConfiguration, api, root, reloadRoot]
  );

  if (useInRouterContext()) {
    throw new Error(
      'The admin brings its own router. Remove the one around CaliobaseProviders or CaliobaseUI.'
    );
  }

  return (
    <ApiContextProvider context={context}>
      <FloatingTree>
        <UserContextProvider showLoader={showLoader}>
          <PageRouter basename={caliobaseUiConfiguration.uiBasePath}>
            {children}
          </PageRouter>
          <ModalContainer />
        </UserContextProvider>
      </FloatingTree>
    </ApiContextProvider>
  );
}

const PageContext = createContext<ReactNode>(null);

/**
 * Hands every address to `children`, which choose their own routes. Blocking a
 * page change needs a data router, so a `BrowserRouter` won't do.
 */
function PageRouter({
  basename,
  children,
}: {
  basename?: string;
  children: ReactNode;
}) {
  const router = useMemo(
    () =>
      createBrowserRouter(
        [{ path: '*', element: <Page />, errorElement: <PageError /> }],
        { basename }
      ),
    [basename]
  );

  return (
    <PageContext.Provider value={children}>
      <RouterProvider router={router} />
    </PageContext.Provider>
  );
}

function Page() {
  return (
    <UnsavedChangesProvider>{useContext(PageContext)}</UnsavedChangesProvider>
  );
}

/** Passes the error on, so that the site's own error boundary can show it. */
function PageError(): never {
  throw useRouteError();
}
