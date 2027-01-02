import clsx from 'clsx';
import { useId } from 'react';
import { useApiContext } from '../../context/ApiContext';
import { touchTarget } from '../../lib/touch';
import { DetailEditorComponent } from './DetailEditorComponent';

export const RoleDetailEditor: DetailEditorComponent<string[], unknown> = ({
  value,
  field,
  onChange,
}) => {
  const { root } = useApiContext();
  const labelId = useId();
  const allRoles = root?.allRoles;
  const checkableRoles = allRoles?.map((role) => ({
    role,
    checked: value.includes(role),
  }));

  return (
    <div className="relative grid bg-gray-50">
      <span
        id={labelId}
        className={clsx(
          'pointer-events-none absolute bg-gray-50 font-bold text-gray-600 transition-all group-hover:bg-gray-100',
          'left-2 top-1 text-xs'
        )}
      >
        {field.label}
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        className="flex flex-wrap gap-3 rounded border bg-gray-50 p-2 pb-1 pt-6 [@media(pointer:coarse)]:gap-2 [@media(pointer:coarse)]:pb-2"
      >
        {checkableRoles?.map(({ role, checked }) => (
          <label
            key={role}
            className={clsx(
              touchTarget,
              'focus-within:ring-2 focus-within:ring-indigo-600 focus-within:ring-offset-2',
              'relative flex cursor-pointer items-center justify-center gap-1 rounded-full border px-2 py-1',
              checked
                ? 'border-current bg-indigo-900 text-indigo-50 hover:bg-indigo-900/80'
                : 'border-gray-300 bg-transparent text-gray-600 hover:bg-gray-200/80'
            )}
          >
            <span>{role}</span>
            <input
              className="sr-only"
              type="checkbox"
              checked={checked}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, role]
                    : value.filter((fr) => fr !== role)
                )
              }
            />
          </label>
        ))}
      </div>
    </div>
  );
};
