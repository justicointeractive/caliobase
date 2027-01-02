import {
  faBars,
  faClose,
  faRightFromBracket,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import {
  ComponentProps,
  forwardRef,
  RefObject,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { NavLink, useOutlet } from 'react-router-dom';
import { Branding } from '../components/Branding';
import { useLeave } from '../context';
import { useUserContext } from '../context/UserContext';
import { useVisibleTop } from '../hooks/useVisibleTop';
import { focusRing } from '../lib/focusRing';
import { touchTarget } from '../lib/touch';
import { FullHeightLoader } from './FullScreenLoader';
import { Home } from './Home';
import { MenuLinks } from './MenuLinks';
import { MenuNavLinkPropsInput } from './MenuNavLink';

export function Dashboard(props: { appMenuItems: MenuNavLinkPropsInput[] }) {
  const [offcanvasOpen, setOffcanvasOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const screen = useOutlet();

  useVisibleTop();

  const closeMenu = useCallback(() => {
    setOffcanvasOpen(false);
    openButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!offcanvasOpen) {
      return undefined;
    }
    closeButtonRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [closeMenu, offcanvasOpen]);

  return (
    <div className="flex min-h-screen bg-gray-200 lg:h-screen">
      <MenuTriggerButton
        ref={openButtonRef}
        aria-label="Open menu"
        aria-expanded={offcanvasOpen}
        className="fixed left-3 top-[calc(var(--caliobase-visible-top,0px)+0.5rem)] z-10 lg:hidden"
        onClick={() => setOffcanvasOpen(true)}
      >
        <FontAwesomeIcon icon={faBars} />
      </MenuTriggerButton>
      {offcanvasOpen && (
        <button
          // The menu's own button does the same for a keyboard or screen reader.
          aria-hidden
          tabIndex={-1}
          className="fixed inset-0 z-10 bg-gray-600/10 lg:hidden"
          onClick={closeMenu}
        ></button>
      )}
      <div
        className={clsx(
          `fixed inset-y-0 z-10 flex w-[240px] flex-col bg-gray-50 text-gray-600 shadow-lg lg:static lg:h-full`,
          // Out of sight also means out of reach for the keyboard. It has to be
          // visible at once when it opens, because it receives the focus.
          offcanvasOpen
            ? `translate-x-0 transition-transform`
            : `invisible -translate-x-full transition-[transform,visibility]`,
          'lg:visible lg:translate-x-0'
        )}
      >
        <MenuContent
          appMenuItems={props.appMenuItems}
          closeButtonRef={closeButtonRef}
          onCloseMenu={closeMenu}
          onFollowLink={() => setOffcanvasOpen(false)}
        />
      </div>
      <div className="min-w-0 flex-1 self-stretch bg-gray-100 lg:min-h-0 lg:scroll-pt-24 lg:overflow-auto">
        <Suspense fallback={<FullHeightLoader />}>
          {screen ?? <Home appMenuItems={props.appMenuItems} />}
        </Suspense>
      </div>
    </div>
  );
}

const MenuTriggerButton = forwardRef<
  HTMLButtonElement,
  ComponentProps<'button'>
>(({ children, ...props }, ref) => (
  <button
    {...props}
    ref={ref}
    className={clsx(
      props.className,
      'h-11 w-11 rounded border border-gray-300 bg-gray-50',
      focusRing
    )}
  >
    {children}
  </button>
));

function MenuContent(props: {
  appMenuItems: MenuNavLinkPropsInput[];
  closeButtonRef: RefObject<HTMLButtonElement>;
  onCloseMenu: () => void;
  onFollowLink: () => void;
}) {
  const { setAccessToken, user } = useUserContext();

  const leave = useLeave();

  const onLogout = useCallback(() => {
    leave(() => setAccessToken(null));
  }, [leave, setAccessToken]);

  return (
    <>
      <div className="flex h-[50px] items-center gap-3 border-b p-3 text-sm font-bold">
        <MenuTriggerButton
          ref={props.closeButtonRef}
          aria-label="Close menu"
          className="shrink-0 lg:hidden"
          onClick={props.onCloseMenu}
        >
          <FontAwesomeIcon icon={faClose} />
        </MenuTriggerButton>
        <NavLink to="/" aria-label="Home" onClick={props.onFollowLink}>
          {/* TODO: how to select between organizations and create new ones? */}
          <Branding className="max-h-[3em] max-w-[12em] object-contain" />
        </NavLink>
      </div>
      <div className="min-h-0 flex-1 content-start items-start gap-1 overflow-y-auto overscroll-contain p-2 py-3 text-lg">
        <MenuLinks
          appMenuItems={props.appMenuItems}
          onFollow={props.onFollowLink}
        />
      </div>
      <div>
        <div className="p-1 px-3 text-xs text-gray-600">
          Powered by Caliobase
        </div>
        <div className="flex items-center border-t text-left font-bold">
          <div className="flex-1 overflow-hidden overflow-ellipsis whitespace-nowrap p-3 ">
            {user?.user.email}
          </div>
          <button
            aria-label="Sign out"
            className={clsx('p-3 hover:bg-gray-100', touchTarget, focusRing)}
            onClick={onLogout}
          >
            <FontAwesomeIcon icon={faRightFromBracket} />
          </button>
        </div>
      </div>
    </>
  );
}
