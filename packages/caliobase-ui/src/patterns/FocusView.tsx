import { nonNull } from 'circumspect';
import { cloneElement, ReactElement, ReactNode, useId } from 'react';
import { WideContent } from '../components/WideContent';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { clsxo } from '../lib/clsxo';
import { touchTarget } from '../lib/touch';

/** Below Tailwind's `lg` width, where the menu is closed until it's opened. */
const compactQuery = '(max-width: 1023.98px)';

export function FocusView(props: {
  onGoBack?: () => void;
  preTitle: ReactNode;
  title: ReactNode;
  accessories?: ReactElement;
  buttons: (ReactElement | null)[];
  /** A short result of the last action, which screen readers announce. */
  status?: ReactNode;
  children?: ReactNode;
}) {
  const isCompact = useMediaQuery(compactQuery);
  const titleId = useId();

  const title = (
    <h2
      id={titleId}
      className="text-xl font-bold leading-tight lg:text-2xl lg:leading-tight"
    >
      {props.title}
    </h2>
  );
  const status = (
    <div role="status" className="text-sm font-bold">
      {props.status}
    </div>
  );
  const buttons = props.buttons.filter(nonNull).map((el, i) =>
    cloneElement(el, {
      key: i,
      className: clsxo(
        `border text-sm font-bold px-4 py-2 rounded`,
        'bg-indigo-600 border-indigo-600 text-white',
        touchTarget,
        el.props.className
      ),
    })
  );

  return (
    <div className="container mx-auto flex flex-col gap-3">
      {isCompact ? (
        <>
          {/* The space on the left is for the menu button. A title that doesn’t
              fit beside the buttons gets the whole line. */}
          <div className="sticky top-[var(--caliobase-visible-top,0px)] z-[9] flex min-h-[60px] flex-wrap items-center justify-end gap-x-3 gap-y-2 bg-gray-100 py-2 pl-[68px] pr-3">
            <div className="min-w-0 max-w-full flex-auto">
              <h3 className="w-0 min-w-full truncate text-xs leading-tight text-gray-600">
                {props.preTitle}
              </h3>
              {title}
              {status}
            </div>
            {buttons.length > 0 && (
              <div className="flex max-w-full flex-wrap justify-end gap-2">
                {buttons}
              </div>
            )}
          </div>
          {props.accessories && (
            <WideContent className="px-3" label="Page controls">
              {props.accessories}
            </WideContent>
          )}
        </>
      ) : (
        <div className="sticky top-0 z-[9] flex items-end gap-3 bg-gray-100 p-3">
          <div className="flex-1">
            <h3 className="text-sm font-light leading-tight text-gray-600">
              {props.preTitle}
            </h3>
            <div className="flex flex-wrap items-baseline gap-x-3">
              {title}
              {status}
            </div>
          </div>
          <div className="flex gap-2">
            {props.accessories}
            {buttons}
          </div>
        </div>
      )}
      <WideContent
        className="grid grid-cols-1 content-start gap-3 px-3 pb-3 lg:pb-0"
        labelledBy={titleId}
      >
        {props.children}
      </WideContent>
    </div>
  );
}
