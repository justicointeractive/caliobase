import {
  FloatingFocusManager,
  FloatingOverlay,
  FloatingPortal,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from '@floating-ui/react-dom-interactions';
import clsx from 'clsx';
import { ComponentProps, useId, useRef, useState } from 'react';
import { touchTarget } from '../lib/touch';
import { PendingButton } from './PendingButton';

export function ConfirmButton({
  onConfirmedClick,
  onFailed,
  ...props
}: ComponentProps<'button'> & {
  /** The dialog stays open until this has finished. */
  onConfirmedClick: () => void | Promise<void>;
  /** Shows why it failed. The dialog closes at the same moment. */
  onFailed?: (error: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const isRunningRef = useRef(false);

  const titleId = useId();
  const messageId = useId();

  // Closing the dialog can't stop an action that is already on its way.
  const handleOpenChange = (nextOpen: boolean) => {
    if (!isRunningRef.current) {
      setOpen(nextOpen);
    }
  };

  const { reference, floating, context } = useFloating({
    open,
    onOpenChange: handleOpenChange,
  });

  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    useRole(context),
    useDismiss(context),
  ]);

  const handleConfirm = async () => {
    isRunningRef.current = true;
    try {
      await onConfirmedClick();
    } catch (error) {
      if (onFailed == null) {
        throw error;
      }
      // Leave the focus to the message, rather than returning it to the button.
      context.events.emit('dismiss', false);
      onFailed(error);
    } finally {
      isRunningRef.current = false;
      setOpen(false);
    }
  };

  return (
    <>
      <button {...props} {...getReferenceProps({ ref: reference })}></button>
      <FloatingPortal>
        {open && (
          <FloatingOverlay
            lockScroll
            className="z-20 grid grid-cols-1 place-items-center overscroll-contain bg-gray-800/80 p-3"
            onPointerEnterCapture={undefined}
            onPointerLeaveCapture={undefined}
          >
            <FloatingFocusManager context={context}>
              <div
                className="grid max-w-full grid-cols-1 gap-3 rounded bg-white p-3 text-gray-800 shadow-2xl"
                {...getFloatingProps({
                  ref: floating,
                  'aria-labelledby': titleId,
                  'aria-describedby': messageId,
                })}
              >
                <div className="grid">
                  <h4 id={titleId} className="text-lg font-bold">
                    Are you sure you want to do this?
                  </h4>
                  <p id={messageId}>You cannot undo this action</p>
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    className={clsx(
                      'rounded bg-gray-600 px-4 py-2 text-sm font-bold text-white',
                      touchTarget
                    )}
                    onClick={() => handleOpenChange(false)}
                  >
                    Cancel
                  </button>
                  <PendingButton
                    className={clsx(
                      'rounded bg-red-600 px-4 py-2 text-sm font-bold text-white',
                      touchTarget
                    )}
                    onClick={handleConfirm}
                  >
                    Delete
                  </PendingButton>
                </div>
              </div>
            </FloatingFocusManager>
          </FloatingOverlay>
        )}
      </FloatingPortal>
    </>
  );
}
