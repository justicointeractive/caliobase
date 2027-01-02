import clsx from 'clsx';
import { ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { focusRing } from '../lib/focusRing';

/**
 * Lets content that is wider than the screen scroll sideways in its own box, so
 * that the page around it stays still. Changes nothing for content that fits.
 */
export function WideContent(props: {
  className?: string;
  /** Names the box for screen readers, when it scrolls. */
  label?: string;
  /** The id of text that names it instead. */
  labelledBy?: string;
  children?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [isWide, setIsWide] = useState(false);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box == null || typeof ResizeObserver !== 'function') {
      return undefined;
    }
    const measure = () => setIsWide(box.scrollWidth > box.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={boxRef}
      className={clsx(
        props.className,
        isWide && 'overflow-x-auto overscroll-x-contain',
        focusRing
      )}
      // A box that scrolls has to be reachable with the keyboard.
      {...(isWide && {
        tabIndex: 0,
        role: 'region',
        'aria-label': props.label,
        'aria-labelledby': props.labelledBy,
      })}
    >
      {props.children}
    </div>
  );
}
