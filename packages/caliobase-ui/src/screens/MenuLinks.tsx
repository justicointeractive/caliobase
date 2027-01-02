import { faKey, faUser } from '@fortawesome/free-solid-svg-icons';
import { useApiContext } from '../context';
import { MenuNavLink, MenuNavLinkPropsInput } from './MenuNavLink';

/** A link to every list and screen. */
export function MenuLinks(props: {
  appMenuItems: MenuNavLinkPropsInput[];
  onFollow?: () => void;
}) {
  const { caliobaseUiConfiguration } = useApiContext();

  return (
    <>
      {props.appMenuItems.map((item) => (
        <MenuNavLink key={item.to} {...item} onClick={props.onFollow} />
      ))}
      {caliobaseUiConfiguration.menuItems.map((link) => (
        <MenuNavLink
          key={link.to}
          label={link.label}
          icon={link.menuItemIcon}
          to={link.to}
          onClick={props.onFollow}
        ></MenuNavLink>
      ))}
      <div className="px-2 pb-0 pt-3 text-xs font-bold text-gray-600">
        Content Management
      </div>
      {caliobaseUiConfiguration
        .listContentTypes()
        .map(
          (type) =>
            type.description.menuItemIcon && (
              <MenuNavLink
                key={type.type}
                label={type.description.label.plural}
                icon={type.description.menuItemIcon}
                to={`/content-editor/${type.type}`}
                onClick={props.onFollow}
              ></MenuNavLink>
            )
        )}
      <div className="px-2 pb-0 pt-3 text-xs font-bold text-gray-600">
        User Management
      </div>
      <MenuNavLink
        to="/users"
        label="Users"
        icon={faUser}
        onClick={props.onFollow}
      />
      <MenuNavLink
        to="/machine-tokens"
        label="Machine Tokens"
        icon={faKey}
        onClick={props.onFollow}
      />
    </>
  );
}
