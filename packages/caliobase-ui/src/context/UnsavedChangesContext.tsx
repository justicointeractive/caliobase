import clsx from 'clsx';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BlockerFunction, useBeforeUnload, useBlocker } from 'react-router-dom';
import { useLatestValueRef } from 'use-async-effect-state';
import { ModalDialog } from '../components/ModalDialog';
import { focusRing } from '../lib/focusRing';
import { touchTarget } from '../lib/touch';

type UnsavedChangesContextValue = {
  watch: (check: () => boolean) => () => void;
  leave: (action: () => void) => void;
};

const UnsavedChangesContext = createContext<UnsavedChangesContextValue>({
  watch: () => () => undefined,
  leave: (action) => action(),
});

export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [checks] = useState(() => new Set<() => boolean>());
  const [blockedAction, setBlockedAction] = useState<{ run: () => void }>();

  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) =>
        currentLocation.pathname !== nextLocation.pathname &&
        hasChanges(checks),
      [checks]
    )
  );

  useBeforeUnload(
    useCallback(
      (event) => {
        if (hasChanges(checks)) {
          event.preventDefault();
          // Browsers from before 2024 need this as well.
          event.returnValue = '';
        }
      },
      [checks]
    )
  );

  const value = useMemo<UnsavedChangesContextValue>(
    () => ({
      watch: (check) => {
        checks.add(check);
        return () => {
          checks.delete(check);
        };
      },
      leave: (action) => {
        if (hasChanges(checks)) {
          setBlockedAction({ run: action });
        } else {
          action();
        }
      },
    }),
    [checks]
  );

  const stay = () => {
    setBlockedAction(undefined);
    blocker.reset?.();
  };

  const leave = () => {
    setBlockedAction(undefined);
    blockedAction?.run();
    blocker.proceed?.();
  };

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <LeaveDialog
        open={blockedAction != null || blocker.state === 'blocked'}
        onStay={stay}
        onLeave={leave}
      />
    </UnsavedChangesContext.Provider>
  );
}

/** Warns before this page is left while `check` returns true. */
export function useUnsavedChanges(check: () => boolean) {
  const { watch } = useContext(UnsavedChangesContext);
  const checkRef = useLatestValueRef(check);

  useEffect(() => watch(() => checkRef.current()), [checkRef, watch]);
}

/** Returns a function that asks about unsaved changes before it runs an action. */
export function useLeave() {
  return useContext(UnsavedChangesContext).leave;
}

function hasChanges(checks: ReadonlySet<() => boolean>) {
  return [...checks].some((check) => check());
}

function LeaveDialog({
  open,
  onStay,
  onLeave,
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}) {
  const titleId = useId();
  const messageId = useId();
  const stayRef = useRef<HTMLButtonElement>(null);

  return (
    <ModalDialog
      open={open}
      setOpen={onStay}
      initialFocus={stayRef}
      aria-labelledby={titleId}
      aria-describedby={messageId}
    >
      <div className="grid max-w-sm gap-1">
        <h2 id={titleId} className="text-lg font-bold">
          Leave without saving?
        </h2>
        <p id={messageId}>
          You’ve made changes that aren’t saved. If you leave now, they’ll be
          lost.
        </p>
      </div>
      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          className={clsx(
            'rounded border border-red-700 px-4 py-2 text-sm font-bold text-red-700',
            touchTarget,
            focusRing
          )}
          onClick={onLeave}
        >
          Leave without saving
        </button>
        <button
          type="button"
          ref={stayRef}
          className={clsx(
            'rounded bg-indigo-600 px-4 py-2 text-sm font-bold text-white',
            touchTarget,
            focusRing
          )}
          onClick={onStay}
        >
          Keep editing
        </button>
      </div>
    </ModalDialog>
  );
}
