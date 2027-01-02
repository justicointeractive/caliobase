import { faTrash, faUpload } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import clsx from 'clsx';
import { MouseEventHandler, useCallback, useEffect, useState } from 'react';
import { useFileDrop } from '../hooks/useFileDrop';
import { usePendingUpload } from '../hooks/usePendingUpload';
import { useUploadImage } from '../hooks/useUploadImage';
import { ContentField } from '../lib';
import { focusRing } from '../lib/focusRing';
import { touchTarget } from '../lib/touch';

export function ImageUpload({
  image: existingFile,
  onChange,
  field,
  describedBy,
}: {
  field: ContentField;
  image: unknown | null;
  onChange: (value: unknown | null) => void;
  isValid: boolean;
  describedBy?: string;
}) {
  const { uploadImageFile, toUrl } = useUploadImage();

  const [pendingFile, setPendingFile] = usePendingUpload(
    field,
    uploadImageFile
  );
  const previewUrl = usePreviewUrl(pendingFile);

  const {
    handleChooseFile,
    handleDragOut,
    handleDragOver,
    handleFileDrop,
    dragOver,
  } = useFileDrop({
    acceptTypes: 'image/*',
    onChange: useCallback(
      (files) => {
        if (files?.[0]) {
          setPendingFile(files[0]);
        }
      },
      [setPendingFile]
    ),
  });

  const hasFile = !!(pendingFile || existingFile);

  const handleClearFile = useCallback<MouseEventHandler>(
    (e) => {
      e.preventDefault();
      setPendingFile(null);
      onChange(null);
    },
    [onChange, setPendingFile]
  );

  return (
    <div
      role="group"
      aria-label={field.label}
      aria-describedby={describedBy}
      className="relative"
      onDragOver={handleDragOver}
      onDrop={handleFileDrop}
    >
      <div className="h-[220px] rounded bg-gray-300">
        {previewUrl || existingFile ? (
          <img
            className="absolute inset-0 h-full w-full object-contain object-center"
            src={previewUrl || toUrl(existingFile)}
            alt={`Preview of ${field.label}`}
          />
        ) : (
          <button
            type="button"
            className={clsx(
              'absolute inset-2 grid place-content-center place-items-center gap-3 rounded text-gray-700',
              focusRing
            )}
            onClick={handleChooseFile}
          >
            <FontAwesomeIcon className="h-12 w-12" icon={faUpload} />
            <div>
              <span className="block font-bold">{field.label}</span>
              <span className="[@media(pointer:coarse)]:hidden">
                Drop an image here to upload or click to browse.
              </span>
              <span className="hidden [@media(pointer:coarse)]:inline">
                Tap to choose a picture.
              </span>
            </div>
          </button>
        )}
      </div>
      {hasFile && (
        <div className="absolute bottom-1 left-1 flex gap-1">
          <button
            type="button"
            aria-label={`Replace ${field.label}`}
            className={clsx(
              'flex items-center justify-center rounded border border-gray-400 bg-gray-200 p-2 text-gray-700',
              touchTarget,
              focusRing
            )}
            onClick={handleChooseFile}
          >
            <FontAwesomeIcon className="h-3 w-3" icon={faUpload} />
          </button>
          <button
            type="button"
            aria-label={`Remove ${field.label}`}
            className={clsx(
              'flex items-center justify-center rounded border border-gray-400 bg-gray-200 p-2 text-gray-700',
              touchTarget,
              focusRing
            )}
            onClick={handleClearFile}
          >
            <FontAwesomeIcon className="h-3 w-3" icon={faTrash} />
          </button>
        </div>
      )}
      {dragOver && (
        <div
          className="absolute inset-0 flex items-center justify-center rounded bg-indigo-600/80 text-indigo-50"
          onDragLeave={handleDragOut}
        >
          Drop file here to upload
        </div>
      )}
    </div>
  );
}

function usePreviewUrl(file: File | null) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (file == null) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return previewUrl;
}
