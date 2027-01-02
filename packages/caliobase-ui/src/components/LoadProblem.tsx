import clsx from 'clsx';
import { focusRing } from '../lib/focusRing';
import { describeLoadProblem } from '../lib/loadProblem';
import { touchTarget } from '../lib/touch';

/** Takes the place of a list or a record that couldn't be opened. */
export function LoadProblem({
  error,
  name,
  onTryAgain,
}: {
  error: unknown;
  /** What didn't open, such as "topics". */
  name: string;
  onTryAgain: () => void;
}) {
  const { message, canTryAgain } = describeLoadProblem(error, name);

  return (
    <div role="alert" className="grid justify-items-start gap-3 p-3">
      <p>{message}</p>
      {canTryAgain && (
        <button
          type="button"
          className={clsx(
            'rounded bg-indigo-600 px-4 py-2 text-sm font-bold text-white',
            touchTarget,
            focusRing
          )}
          onClick={onTryAgain}
        >
          Try again
        </button>
      )}
    </div>
  );
}
