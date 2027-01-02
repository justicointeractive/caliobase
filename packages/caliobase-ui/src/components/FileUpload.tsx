import { faFileLines } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { useCallback, useId, useRef, useState } from 'react';
import { useUserContext } from '../context/UserContext';
import { useFileDrop } from '../hooks/useFileDrop';
import { usePendingUpload } from '../hooks/usePendingUpload';
import { acceptsFile } from '../lib/acceptsFile';
import { focusRing } from '../lib/focusRing';
import { formatFileSize, getFileName, getFileUrl } from '../lib/storedFile';
import { touchTarget } from '../lib/touch';
import { ContentField, ICaliobaseObjectStorageObject } from '../lib/types';

const buttonClassName = clsx(
  'rounded border border-gray-400 bg-white px-3 py-2 text-sm font-bold text-gray-700 hover:bg-indigo-50',
  touchTarget,
  focusRing
);

export function FileUpload({
  field,
  file,
  onChange,
  isValid,
  describedBy,
  accept = '',
  fileTypeName,
}: {
  field: ContentField;
  file: ICaliobaseObjectStorageObject | null | undefined;
  onChange: (value: ICaliobaseObjectStorageObject | null) => void;
  isValid: boolean;
  describedBy?: string;
  accept?: string;
  fileTypeName?: string;
}) {
  const { uploadFile } = useUserContext();
  const [pendingFile, setPendingFile] = usePendingUpload(field, uploadFile);
  const [isWrongType, setIsWrongType] = useState(false);

  const labelId = useId();
  const wrongTypeId = useId();
  const chooseButtonRef = useRef<HTMLButtonElement>(null);

  const {
    handleChooseFile,
    handleDragOut,
    handleDragOver,
    handleFileDrop,
    dragOver,
  } = useFileDrop({
    acceptTypes: accept,
    onChange: useCallback(
      (files) => {
        if (files == null) {
          return;
        }
        const chosen = files.find((candidate) =>
          acceptsFile(candidate, accept)
        );
        setIsWrongType(chosen == null);
        if (chosen) {
          setPendingFile(chosen);
        }
      },
      [accept, setPendingFile]
    ),
  });

  const removeFile = () => {
    setPendingFile(null);
    setIsWrongType(false);
    onChange(null);
    chooseButtonRef.current?.focus();
  };

  const hasFile = pendingFile != null || file != null;
  const article = fileTypeName ? `a ${fileTypeName}` : 'a file';

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={
        clsx(describedBy, isWrongType && wrongTypeId) || undefined
      }
      className={clsx(
        'relative grid gap-2 rounded border p-2',
        isValid ? 'bg-gray-50' : 'border-red-500 bg-red-50'
      )}
      onDragOver={field.readOnly ? undefined : handleDragOver}
      onDrop={field.readOnly ? undefined : handleFileDrop}
    >
      <div id={labelId} className="text-xs font-bold text-gray-600">
        {field.label}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex min-w-0 items-center gap-2 text-gray-700"
          role="status"
        >
          <FontAwesomeIcon
            icon={faFileLines}
            className={clsx('h-5 w-5 shrink-0', !hasFile && 'text-gray-400')}
          />
          {pendingFile ? (
            <FileDescription
              name={pendingFile.name}
              note={`${formatFileSize(
                pendingFile.size
              )}. Uploads when you save.`}
            />
          ) : file ? (
            <FileDescription
              name={getFileName(file)}
              url={getFileUrl(file)}
              note={formatFileSize(Number(file.contentLength))}
            />
          ) : (
            'No file yet'
          )}
        </div>
        {!field.readOnly && (
          <div className="flex gap-2">
            <button
              type="button"
              ref={chooseButtonRef}
              aria-label={
                hasFile
                  ? `Replace ${field.label}`
                  : `Choose ${article} for ${field.label}`
              }
              className={buttonClassName}
              onClick={handleChooseFile}
            >
              {hasFile ? 'Replace' : `Choose ${article}`}
            </button>
            {hasFile && (
              <button
                type="button"
                aria-label={`Remove ${field.label}`}
                className={buttonClassName}
                onClick={removeFile}
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      {isWrongType && (
        <p
          id={wrongTypeId}
          role="alert"
          className="text-sm font-bold text-red-700"
        >
          That kind of file can’t be used here. Choose{' '}
          {fileTypeName ? article : `one of these: ${accept}`}.
        </p>
      )}
      {dragOver && (
        <div
          className="absolute inset-0 flex items-center justify-center rounded bg-indigo-600 text-white"
          onDragLeave={handleDragOut}
        >
          Drop the file here
        </div>
      )}
    </div>
  );
}

function FileDescription(props: { name: string; url?: string; note: string }) {
  return (
    <div className="min-w-0">
      <div className="break-words font-bold">
        {props.url ? (
          <a
            href={props.url}
            target="_blank"
            rel="noopener noreferrer"
            className={clsx('rounded text-indigo-700 underline', focusRing)}
          >
            {props.name}
          </a>
        ) : (
          props.name
        )}
      </div>
      <div className="text-sm text-gray-600">{props.note}</div>
    </div>
  );
}
