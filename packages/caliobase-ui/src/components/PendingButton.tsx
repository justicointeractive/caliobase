import { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import {
  faCheckCircle,
  faCircleNotch,
  faExclamationCircle,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  HTMLInputTypeAttribute,
  MouseEvent,
  ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react';
import { CancelationError } from '../lib/CancelationError';
import { clsxo } from '../lib/clsxo';

export type ResultStatus = 'success' | 'fail' | 'cancel';

const results: Record<
  ResultStatus,
  { icon: IconDefinition; button: string; badge: string }
> = {
  success: {
    icon: faCheckCircle,
    button: 'border-green-700 bg-green-700 text-white',
    badge: 'text-green-700',
  },
  fail: {
    icon: faExclamationCircle,
    button: 'border-red-600 bg-red-600 text-white',
    badge: 'text-red-600',
  },
  cancel: {
    icon: faXmark,
    button: 'border-gray-600 bg-gray-600 text-white',
    badge: 'text-gray-600',
  },
};

/**
 * A button that shows whether its action is running and how it ended. Its label
 * stays readable throughout: the icon sits on the button's corner.
 */
export const PendingButton = (props: {
  type?: HTMLInputTypeAttribute;
  children?: ReactNode;
  className?: string;
  onClick: (e: MouseEvent<HTMLButtonElement>) => Promise<void>;
  role?: 'destroy';
  disabled?: boolean;
}) => {
  const [isPending, setIsPending] = useState(false);

  const [result, setResult] = useState<ResultStatus | null>(null);
  const resultTimeoutRef = useRef(0);

  const setTemporaryStatus = useCallback((status: ResultStatus) => {
    setResult(status);
    resultTimeoutRef.current = window.setTimeout(() => {
      setResult(null);
    }, 750);
  }, []);

  // After a failure the person can try again at once. After a success, a second
  // click is more likely to be part of a double click.
  const isBusy = isPending || result === 'success';

  const handlePendingClick = useCallback(
    async (e: MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      if (isBusy) {
        return;
      }
      window.clearTimeout(resultTimeoutRef.current);
      setResult(null);
      try {
        setIsPending(true);
        await props.onClick(e);
        setTemporaryStatus('success');
      } catch (err) {
        console.error(err);

        setTemporaryStatus(err instanceof CancelationError ? 'cancel' : 'fail');
      } finally {
        setIsPending(false);
      }
    },
    [isBusy, props, setTemporaryStatus]
  );

  return (
    <button
      className={clsxo(
        'relative',
        props.className,
        result && results[result].button
      )}
      onClick={handlePendingClick}
      disabled={props.disabled}
      // A disabled button would lose the keyboard focus.
      aria-disabled={isBusy}
      aria-busy={isPending}
    >
      {props.children}
      {isPending ? (
        <Badge icon={faCircleNotch} spin className="text-indigo-700" />
      ) : (
        result && (
          <Badge
            icon={results[result].icon}
            className={results[result].badge}
          />
        )
      )}
    </button>
  );
};

function Badge(props: {
  icon: IconDefinition;
  className: string;
  spin?: boolean;
}) {
  return (
    <span
      className={clsxo(
        'absolute -right-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-white shadow',
        props.className
      )}
    >
      <FontAwesomeIcon
        icon={props.icon}
        spin={props.spin}
        className="h-4 w-4"
      />
    </span>
  );
}
