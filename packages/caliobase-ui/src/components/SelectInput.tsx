import { faCircle } from '@fortawesome/free-regular-svg-icons';
import {
  faCaretDown,
  faCheckCircle,
  faClose,
  faPlus,
  faSearch,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { Float } from '@headlessui-float/react';
import { Combobox } from '@headlessui/react';
import clsx from 'clsx';
import { without } from 'lodash';
import {
  ComponentProps,
  Fragment,
  Key,
  MouseEvent,
  ReactNode,
  forwardRef,
} from 'react';
import { ensureArray } from '../lib/ensureArray';
import { touchTarget } from '../lib/touch';
import { FullHeightLoader } from '../screens/FullScreenLoader';
import { LabeledInput } from './LabeledInput';

type BaseSelectInputProps<T> = {
  options: Record<string, T> | ArrayLike<T> | null;
  renderOption?: (value: T) => ReactNode;
  label?: string;
  isValid?: boolean;
  describedBy?: string;
  readOnly?: boolean;
  valueKey?: (value: T) => Key;
  query?: string;
  onQuery?: (value: string) => void;
  onCreateFromQuery?: (value: string) => void;
};

type SelectMultipleInputProps<T> = BaseSelectInputProps<T> & {
  multiple: true;
  value: T[];
  onChange: (value: T[]) => void;
};

type SelectSingleInputProps<T> = BaseSelectInputProps<T> & {
  multiple?: false;
  value: T;
  onChange: (value: T) => void;
};

type SelectInputProps<T> =
  | SelectMultipleInputProps<T>
  | SelectSingleInputProps<T>;

export function SelectInput<T>({
  valueKey = (v) => v as unknown as Key,
  ...props
}: SelectInputProps<T>) {
  const { Wrapper } =
    props.onQuery == null
      ? {
          Wrapper: Combobox,
        }
      : {
          Wrapper: Combobox,
        };

  const values = props.options && Object.values(props.options ?? {});

  const renderOption =
    props.renderOption ??
    ((value: T) => (value == null ? null : String(value)));
  const shownValue = props.multiple ? null : renderOption(props.value);

  return (
    <LabeledInput
      value={shownValue || props.value}
      label={props.label}
      isValid={props.isValid}
    >
      <Wrapper
        value={props.value as any}
        onChange={(value: any) => {
          // if an option has a value that is a function then call it rather than setting the new value
          for (const item of ensureArray(value)) {
            if (typeof item === 'function') {
              return item();
            }
          }

          return props.onChange(value);
        }}
        disabled={props.readOnly as any}
        multiple={props.multiple as any}
        by={(a: any, b: any) => (a && valueKey(a)) === (b && valueKey(b))}
      >
        <Float
          as={Fragment}
          flip={10}
          offset={4}
          enter="transition duration-200 ease-out"
          enterFrom="scale-95 opacity-0"
          enterTo="scale-100 opacity-100"
          leave="transition duration-150 ease-in"
          leaveFrom="scale-100 opacity-100"
          leaveTo="scale-95 opacity-0"
          tailwindcssOriginClass
          strategy="fixed"
        >
          <Wrapper.Button
            aria-describedby={props.describedBy}
            className={({ open }) =>
              clsx(
                'flex items-center gap-2 px-2 text-left transition-all md:min-w-[16rem]',
                touchTarget
              )
            }
          >
            <div className={clsx('flex-1', props.label ? 'pb-1 pt-4' : 'py-1')}>
              {props.label && <span className="sr-only">{props.label}: </span>}
              {props.multiple ? (
                <div className="flex flex-wrap gap-x-2 gap-y-1">
                  {props.value.map((value) => (
                    <div className="flex items-center rounded bg-indigo-200/50 text-indigo-800">
                      <div className="px-1">{renderOption(value)}</div>
                      <button
                        type="button"
                        aria-label="Remove"
                        className={clsx(
                          'rounded-r px-1 hover:bg-indigo-300',
                          touchTarget
                        )}
                        onClick={(e) => {
                          e.stopPropagation();
                          props.onChange(without(props.value, value));
                        }}
                      >
                        <FontAwesomeIcon icon={faClose} />
                      </button>
                    </div>
                  ))}
                  {!props.value.length && <>&nbsp;</>}
                </div>
              ) : (
                shownValue ?? <>&nbsp;</>
              )}
            </div>

            <FontAwesomeIcon icon={faCaretDown} />
          </Wrapper.Button>

          <div className="z-10 flex max-h-[min(22rem,60vh)] min-w-[16rem] max-w-[calc(100vw-4rem)] flex-col overflow-hidden rounded border border-gray-300 bg-gray-100 shadow-lg">
            {props.onQuery && (
              <div className={clsx('flex items-center gap-2 bg-gray-200 px-2')}>
                <FontAwesomeIcon icon={faSearch} className="text-gray-400" />
                <Combobox.Input
                  as={OverrideInputValue}
                  className={clsx(
                    'min-w-0 flex-1 py-1 text-base',
                    '[@media(pointer:coarse)]:min-h-[44px]',
                    'rounded border bg-transparent outline-none'
                  )}
                  placeholder="Search..."
                  overrideValue={props.query}
                  aria-label={`Search ${props.label ?? ''}`.trim()}
                  onChange={(e) => props.onQuery?.(e.target.value)}
                />
                <button
                  type="button"
                  aria-label="Close search"
                  className={clsx(
                    '-mr-2 hidden place-items-center [@media(pointer:coarse)]:grid',
                    touchTarget
                  )}
                  onClick={pressEscape}
                >
                  <FontAwesomeIcon icon={faClose} />
                </button>
              </div>
            )}

            {/* A box that scrolls has to be reachable with the keyboard. */}
            <div className="overflow-auto overscroll-contain" tabIndex={0}>
              <Wrapper.Options
                as="div"
                className="grid grid-cols-1 items-stretch p-1"
              >
                {!values && (
                  <FullHeightLoader
                    className="min-h-[2rem]"
                    spinnerClassName="h-5 w-5"
                  />
                )}
                {values?.map((value) => (
                  <Wrapper.Option
                    as="button"
                    type="button"
                    key={valueKey(value)}
                    value={value}
                    className={({ active }) =>
                      clsx(
                        'flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-left',
                        touchTarget,
                        active
                          ? 'bg-indigo-700 text-indigo-50'
                          : 'text-gray-600'
                      )
                    }
                  >
                    {({ selected }) => (
                      <>
                        {props.multiple && (
                          <FontAwesomeIcon
                            icon={selected ? faCheckCircle : faCircle}
                          />
                        )}
                        <div className="flex-1">
                          {renderOption(value) ?? <>&nbsp;</>}
                        </div>
                      </>
                    )}
                  </Wrapper.Option>
                ))}
                {values &&
                  props.onCreateFromQuery &&
                  props.query &&
                  !values.some(
                    (v) => (v as { title?: string })?.title === props.query
                  ) && (
                    <div
                      className={clsx(
                        'grid grid-cols-1',
                        values.length > 0 && 'mt-1 border-t-2 pt-1'
                      )}
                    >
                      <Wrapper.Option
                        as="button"
                        type="button"
                        value={() =>
                          props.onCreateFromQuery?.(props.query ?? '')
                        }
                        className={({ active }) =>
                          clsx(
                            'cursor-pointer rounded px-2 py-1',
                            touchTarget,
                            'flex items-center gap-2 text-left',
                            active
                              ? 'bg-indigo-700 text-indigo-50'
                              : 'text-gray-600'
                          )
                        }
                      >
                        <FontAwesomeIcon icon={faPlus} />
                        <div className="flex-1">Create "{props.query}"</div>
                      </Wrapper.Option>
                    </div>
                  )}
              </Wrapper.Options>
            </div>
          </div>
        </Float>
      </Wrapper>
    </LabeledInput>
  );
}

/** The list only offers the keyboard a way to close without choosing. */
function pressEscape(event: MouseEvent<HTMLElement>) {
  event.currentTarget.parentElement
    ?.querySelector('input')
    ?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
}

const OverrideInputValue = forwardRef<
  HTMLInputElement,
  {
    overrideValue?: string;
  } & ComponentProps<'input'>
>(({ overrideValue, ...props }, ref) => {
  return <input ref={ref} {...props} autoFocus value={overrideValue} />;
});
