import { nonNull } from 'circumspect';
import { cloneElement, ReactElement, ReactNode } from 'react';
import { clsxo } from '../lib/clsxo';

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
  return (
    <div className="container mx-auto flex flex-col gap-3">
      <div className="sticky top-0 z-[1] flex flex-wrap items-end gap-3 bg-gray-100 p-3 pl-14 md:flex-nowrap md:pl-6 lg:pl-3">
        <div className="flex-1">
          <h3 className="text-sm font-light leading-tight text-gray-600">
            {props.preTitle}
          </h3>
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="text-2xl font-bold leading-tight">{props.title}</h2>
            <div role="status" className="text-sm font-bold">
              {props.status}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 md:flex-nowrap">
          {props.accessories}
          {props.buttons.filter(nonNull).map((el, i) =>
            cloneElement(el, {
              key: i,
              className: clsxo(
                `border text-sm font-bold px-4 py-2 rounded`,
                'bg-indigo-600 border-indigo-600 text-white',
                el.props.className
              ),
            })
          )}
        </div>
      </div>
      <div className="grid content-start gap-3 px-3">{props.children}</div>
    </div>
  );
}
