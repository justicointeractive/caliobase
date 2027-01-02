import { faCircleCheck } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { get, omit } from 'lodash';
import {
  cloneElement,
  ReactElement,
  ReactNode,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  FormContextProvider,
  FormContextValue,
} from '../components/data/FormContext';
import { ItemView } from '../components/data/ItemView';
import { ConfirmButton } from '../components/ConfirmButton';
import { PendingButton } from '../components/PendingButton';
import { RecordProblemSummary } from '../components/RecordProblemSummary';
import { SignInAgainDialog } from '../components/SignInAgainDialog';
import { useUnsavedChanges } from '../context';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { ContentField } from '../lib';
import { describeDeleteProblem } from '../lib/deleteProblem';
import { focusRing } from '../lib/focusRing';
import { isSameValue } from '../lib/isSameValue';
import {
  describeSaveProblem,
  FieldSaveError,
  RecordProblem,
} from '../lib/recordProblem';
import { touchTarget } from '../lib/touch';
import { FocusView } from './FocusView';

type RecordEditorProps<T> = {
  initialItem: T;
  /** True when this page opened because its record was just created. */
  isJustSaved?: boolean;
  fields: ContentField[];
  /** What one record is called, such as "Page". */
  recordName: string;
  preTitle: ReactNode;
  title: ReactNode;
  accessories?: (item: T) => ReactElement | undefined;
  buttonsAfterSave?: (item: T) => (ReactElement | null)[];
  onGoBack: () => void;
  onSave: (item: T) => Promise<void>;
  /** Runs after a save, once leaving the page no longer warns. */
  onSaved?: () => void;
  /** Adds a Delete button. */
  onDelete?: () => Promise<void>;
  /** Runs after a delete, once leaving the page no longer warns. */
  onDeleted?: () => void;
  onShowLatest?: () => void;
  latestUrl?: string;
};

/**
 * A form for one record. It says why a save or delete failed, keeps what was typed, and
 * warns before unsaved changes are lost.
 */
export function RecordEditor<T extends { id?: string }>(
  props: RecordEditorProps<T>
) {
  const {
    fields,
    recordName,
    initialItem,
    onSave,
    onSaved,
    onDelete,
    onDeleted,
    onShowLatest,
    latestUrl,
  } = props;

  // Beside Save, a thumb could hit the wrong one.
  const isNarrow = useMediaQuery('(max-width: 767.98px)');

  const [item, setItem] = useState<T>(initialItem);
  const [problem, setProblem] = useState<RecordProblem>();
  const [isSaved, setIsSaved] = useState(props.isJustSaved ?? false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  // Leaving is checked between renders, so these can't wait for the next one.
  const itemRef = useRef<T>(initialItem);
  const savedItemRef = useRef<T>(initialItem);
  const hasBeenTouchedRef = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);

  const changeItem = (next: T) => {
    itemRef.current = next;
    setItem(next);
  };

  const handleItemChange = (next: T) => {
    const previous = itemRef.current;
    changeItem(next);

    if (!hasBeenTouchedRef.current) {
      // A field filled itself in, such as a slug made from the title.
      savedItemRef.current = next;
      return;
    }

    const changed = fields
      .map(({ property }) => property)
      .filter((property) => get(next, property) !== get(previous, property));
    setProblem(
      (current) =>
        current && { ...current, fields: omit(current.fields, changed) }
    );
  };

  const handleTouch = () => {
    hasBeenTouchedRef.current = true;
  };

  const clearSaved = () => setIsSaved(false);

  const goToField = (property: string) => {
    findField(formRef.current, property)
      ?.querySelector<HTMLElement>(
        'input, textarea, select, button, [contenteditable="true"]'
      )
      ?.focus();
  };

  return (
    <FormContextProvider>
      {(formContext) => {
        const hasChanges = () =>
          formContext.hasChanges() ||
          fields.some(
            ({ property }) =>
              !isSameValue(
                get(itemRef.current, property),
                get(savedItemRef.current, property)
              )
          );

        const save = async () => {
          const submitted = itemRef.current;
          try {
            assertInputsComplete(formRef.current, fields);
            const prepared = await formContext.prepareSave(submitted);
            await onSave(prepared.value);

            savedItemRef.current = prepared.value;
            changeItem(
              keepLaterEdits(prepared.value, submitted, itemRef.current)
            );
            prepared.onSaved();
            setProblem(undefined);
            setIsSaved(!hasChanges());
          } catch (error) {
            setIsSaved(false);
            setProblem(
              describeSaveProblem(error, {
                fields,
                item: { ...submitted },
                recordName,
              })
            );
            throw error;
          }
          onSaved?.();
        };

        const deleteRecord = async () => {
          await onDelete?.();
          savedItemRef.current = itemRef.current;
          formContext.discardChanges();
          onDeleted?.();
        };

        const deleteButton = onDelete ? (
          <ConfirmButton
            className="border-red-700 bg-transparent text-red-700"
            onConfirmedClick={deleteRecord}
            onFailed={(error) => {
              setIsSaved(false);
              setProblem(describeDeleteProblem(error, recordName));
            }}
          >
            Delete
          </ConfirmButton>
        ) : null;

        return (
          <>
            <UnsavedChangesWatcher hasChanges={hasChanges} />
            <FocusView
              onGoBack={props.onGoBack}
              preTitle={props.preTitle}
              title={props.title}
              accessories={props.accessories?.(item)}
              buttons={[
                isNarrow ? null : deleteButton,
                <PendingButton onClick={save}>Save</PendingButton>,
                ...(props.buttonsAfterSave?.(item) ?? []),
              ]}
              status={
                isSaved && (
                  <span className="text-green-800">
                    <FontAwesomeIcon icon={faCircleCheck} /> Saved
                  </span>
                )
              }
            >
              {problem && (
                <RecordProblemSummary
                  problem={problem}
                  fields={fields}
                  onGoToField={goToField}
                >
                  {problem.action === 'sign-in' && (
                    <button
                      type="button"
                      className={actionClassName}
                      onClick={() => setIsSigningIn(true)}
                    >
                      Sign in again
                    </button>
                  )}
                  {problem.action === 'show-latest' && (
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={latestUrl}
                        target="_blank"
                        rel="noopener"
                        className={actionClassName}
                      >
                        Open the latest version in a new tab
                      </a>
                      <ShowLatestButton
                        formContext={formContext}
                        hasChanges={hasChanges}
                        onClick={onShowLatest}
                      />
                    </div>
                  )}
                </RecordProblemSummary>
              )}
              <div
                ref={formRef}
                onInputCapture={handleTouch}
                onKeyDownCapture={handleTouch}
                onPointerDownCapture={handleTouch}
                onDropCapture={handleTouch}
                // Changing state while an event is on its way down would make
                // React undo what was just typed.
                onInput={clearSaved}
                onClick={clearSaved}
                onDrop={clearSaved}
              >
                <ItemView
                  itemState={item}
                  onItemChange={handleItemChange}
                  fields={fields}
                  errors={problem?.fields}
                />
              </div>
              {isNarrow &&
                deleteButton &&
                cloneElement(deleteButton, {
                  className: clsx(
                    'mt-6 rounded border border-red-700 px-4 py-2 text-sm font-bold text-red-700',
                    touchTarget,
                    focusRing
                  ),
                })}
            </FocusView>
            <SignInAgainDialog
              open={isSigningIn}
              onClose={() => setIsSigningIn(false)}
              onSignedIn={() => {
                setIsSigningIn(false);
                setProblem({
                  title: 'You’re signed in again',
                  message: problem?.afterSignIn ?? '',
                  isResolved: true,
                });
              }}
            />
          </>
        );
      }}
    </FormContextProvider>
  );
}

const actionClassName = clsx(
  'rounded border border-gray-500 bg-white px-3 py-2 text-sm font-bold text-gray-800',
  'inline-flex items-center',
  touchTarget,
  focusRing
);

/** Mentions changes only while there are some to lose. */
function ShowLatestButton(props: {
  formContext: FormContextValue;
  hasChanges: () => boolean;
  onClick?: () => void;
}) {
  const hasChanges = useSyncExternalStore(
    props.formContext.subscribe,
    props.hasChanges
  );

  return (
    <button type="button" className={actionClassName} onClick={props.onClick}>
      {hasChanges ? 'Discard my changes and load it here' : 'Load it here'}
    </button>
  );
}

function UnsavedChangesWatcher(props: { hasChanges: () => boolean }) {
  useUnsavedChanges(props.hasChanges);
  return null;
}

function findField(form: HTMLElement | null, property: string) {
  return Array.from(
    form?.querySelectorAll<HTMLElement>('[data-field]') ?? []
  ).find((element) => element.dataset['field'] === property);
}

/**
 * Browsers report a half-typed date or time as empty. Saving it would silently
 * clear the value, so ask the person to finish it first.
 */
function assertInputsComplete(
  form: HTMLElement | null,
  fields: readonly ContentField[]
) {
  const incomplete = fields.filter(({ property }) =>
    Array.from(findField(form, property)?.querySelectorAll('input') ?? []).some(
      (input) => input.validity.badInput
    )
  );
  if (incomplete.length > 0) {
    throw new FieldSaveError(
      Object.fromEntries(
        incomplete.map(({ property }) => [
          property,
          ['Finish filling this in, or clear it.'],
        ])
      )
    );
  }
}

/** Keeps anything that was changed while the save was on its way. */
function keepLaterEdits<T extends { id?: string }>(
  saved: T,
  submitted: T,
  current: T
): T {
  const laterEdits = Object.entries(current).filter(
    ([property, value]) => value !== get(submitted, property)
  );
  return { ...saved, ...Object.fromEntries(laterEdits) };
}
