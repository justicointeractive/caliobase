import { faExternalLinkSquare } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { get } from 'lodash';
import { useId } from 'react';
import { ContentField } from '../../lib';
import { focusRing } from '../../lib/focusRing';
import { getPhoneColumns } from '../../lib/phoneColumns';
import { TableCell } from './TableCell';

type ContentCardListProps<T> = {
  items: T[];
  fields: ContentField[];
  onEditItem: (item: T) => void;
  onViewItem?: (item: T) => void;
};

/** A list for phones, where the columns of a table don't fit. */
export function ContentCardList<T extends { id: string }>({
  items,
  fields,
  onEditItem,
  onViewItem,
}: ContentCardListProps<T>) {
  const columns = getPhoneColumns(fields);

  return (
    // Safari doesn't call a list without bullets a list unless it has the role.
    <ul
      role="list"
      className="grid grid-cols-1 divide-y divide-gray-300 rounded border border-gray-300 text-sm text-gray-700"
    >
      {items.map((item) => (
        <ContentCard
          key={item.id}
          item={item}
          {...columns}
          onEdit={() => onEditItem(item)}
          onView={onViewItem && (() => onViewItem(item))}
        />
      ))}
    </ul>
  );
}

function ContentCard({
  item,
  name,
  details,
  onEdit,
  onView,
}: {
  item: { id: string };
  name?: ContentField;
  details: ContentField[];
  onEdit: () => void;
  onView?: () => void;
}) {
  const nameId = useId();
  const viewId = useId();

  return (
    <li className="flex items-stretch">
      <div className="relative min-w-0 flex-1">
        {/* The whole card opens the record. The button lies behind the text,
            because a site's own cells may hold links and blocks. */}
        <button
          type="button"
          aria-labelledby={nameId}
          className={clsx(
            'absolute inset-0 h-full w-full rounded hover:bg-indigo-50 active:bg-indigo-100',
            focusRing
          )}
          onClick={onEdit}
        />
        <div className="pointer-events-none relative grid grid-cols-1 gap-1 p-3 [overflow-wrap:anywhere] [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          <div
            id={nameId}
            className="min-w-0 overflow-hidden text-base font-bold leading-snug text-gray-900 [&_.line-clamp-1]:[-webkit-line-clamp:3]"
          >
            {name == null ? (
              item.id
            ) : isBlank(get(item, name.property)) ? (
              <span className="italic">No {name.label.toLowerCase()}</span>
            ) : (
              <TableCell field={name} item={item} />
            )}
          </div>
          {details.length > 0 && (
            <dl className="grid grid-cols-[fit-content(60%)_minmax(0,1fr)] gap-x-3 gap-y-0.5">
              {details.map((field) => (
                <div key={field.property} className="contents">
                  <dt className="text-gray-600">{field.label}</dt>
                  <dd className="overflow-hidden [&>:empty]:before:content-['–']">
                    <TableCell field={field} item={item} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
      {onView && (
        <button
          type="button"
          id={viewId}
          aria-label="View on the website:"
          aria-labelledby={`${viewId} ${nameId}`}
          className={clsx(
            'w-12 shrink-0 rounded text-indigo-800 hover:bg-indigo-50 active:bg-indigo-100',
            focusRing
          )}
          onClick={onView}
        >
          <FontAwesomeIcon icon={faExternalLinkSquare} />
        </button>
      )}
    </li>
  );
}

function isBlank(value: unknown) {
  return value == null || (typeof value === 'string' && value.trim() === '');
}
