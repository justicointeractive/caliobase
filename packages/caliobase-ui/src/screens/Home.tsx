import { useUserContext } from '../context/UserContext';
import { FocusView } from '../patterns/FocusView';
import { MenuLinks } from './MenuLinks';
import { MenuNavLinkPropsInput } from './MenuNavLink';

/** What a phone shows first, because its menu is closed. */
export function Home(props: { appMenuItems: MenuNavLinkPropsInput[] }) {
  const { user } = useUserContext();

  return (
    <div className="lg:hidden">
      <FocusView
        preTitle="Welcome"
        title={user?.organization?.profile?.name ?? 'Start'}
        buttons={[]}
      >
        <nav
          aria-label="Start page"
          className="rounded bg-gray-50 p-2 pt-0 shadow-lg"
        >
          <MenuLinks appMenuItems={props.appMenuItems} />
        </nav>
      </FocusView>
    </div>
  );
}
