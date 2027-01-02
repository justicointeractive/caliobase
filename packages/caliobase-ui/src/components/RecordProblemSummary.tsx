import clsx from 'clsx';
import { ReactNode, useEffect, useRef } from 'react';
import { ContentField } from '../lib';
import { focusRing } from '../lib/focusRing';
import { RecordProblem } from '../lib/recordProblem';
import { touchTarget } from '../lib/touch';

/**
 * Says why a save or delete failed and takes the person to each field that needs a fix.
 * It takes focus when it appears, so that screen readers read it and a long
 * page scrolls to it.
 */
export function RecordProblemSummary({
  problem,
  fields,
  onGoToField,
  children,
}: {
  problem: RecordProblem;
  fields: readonly ContentField[];
  onGoToField: (property: string) => void;
  children?: ReactNode;
}) {
  const summaryRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    summaryRef.current?.focus();
  }, [problem]);

  const fieldMessages = fields.flatMap(({ property, label }) =>
    (problem.fields?.[property] ?? []).map((text) => ({
      property,
      label,
      text,
    }))
  );
  const details = problem.details ?? [];

  return (
    <div
      ref={summaryRef}
      tabIndex={-1}
      role="alert"
      className={clsx(
        'grid justify-items-start gap-2 rounded border-2 p-3 text-gray-800 outline-none',
        problem.isResolved
          ? 'border-indigo-700 bg-indigo-50'
          : 'border-red-700 bg-red-50'
      )}
    >
      <h3
        className={clsx(
          'text-lg font-bold',
          problem.isResolved ? 'text-indigo-800' : 'text-red-800'
        )}
      >
        {problem.title}
      </h3>
      <p>{problem.message}</p>
      {(fieldMessages.length > 0 || details.length > 0) && (
        <ul className="list-disc pl-5">
          {fieldMessages.map(({ property, label, text }) => (
            <li key={`${property} ${text}`}>
              <button
                type="button"
                className={clsx(
                  'inline-flex items-center rounded text-left font-bold text-red-800 underline',
                  touchTarget,
                  focusRing
                )}
                onClick={() => onGoToField(property)}
              >
                {label}: {text}
              </button>
            </li>
          ))}
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}
