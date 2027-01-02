import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import indefinite from 'indefinite';
import { useContentType } from '../hooks';
import { clsxo } from '../lib/clsxo';
import { touchTarget } from '../lib/touch';

export function EmptyState(props: {
  onCreateClick?: () => void;
  contentType: string;
}) {
  const {
    label: { singular, plural },
  } = useContentType(props.contentType);

  return (
    <div className="flex flex-col content-center items-center gap-8 py-16">
      <div className="flex flex-col items-center gap-2">
        <div className="text-center text-base font-normal leading-tight text-gray-600">
          No {plural} Found
        </div>
        <div className="text-center text-lg font-semibold leading-tight text-gray-600">
          Create {indefinite(singular)} or broaden your search criteria
        </div>
      </div>

      <button
        onClick={props.onCreateClick}
        className={clsxo(
          `flex items-center gap-2`,
          touchTarget,
          `rounded border px-4 py-2 text-sm font-bold`,
          'border-gray-300 bg-transparent text-gray-600 hover:bg-gray-100'
        )}
      >
        <FontAwesomeIcon icon={faPlus} />
        <span className="whitespace-nowrap">Create {singular}</span>
      </button>
    </div>
  );
}
