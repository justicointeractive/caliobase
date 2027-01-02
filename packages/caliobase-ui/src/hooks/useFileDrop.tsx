import { nonNull } from 'circumspect';
import React, {
  DragEventHandler,
  MouseEventHandler,
  useCallback,
  useState,
} from 'react';
import { acceptsFile } from '../lib/acceptsFile';

export function useFileDrop({
  acceptTypes,
  onChange,
}: {
  acceptTypes: string;
  onChange: (value: File[] | null) => void;
}) {
  const handleChooseFile = useCallback<MouseEventHandler>(
    (e) => {
      e.preventDefault();
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = acceptTypes;
      input.onchange = () => {
        input.remove();
        onChange(input.files ? Array.from(input.files) : null);
      };
      input.addEventListener('cancel', () => input.remove());
      // Safari can forget an input that isn't part of the page.
      input.hidden = true;
      document.body.append(input);
      input.click();
    },
    [acceptTypes, onChange]
  );

  const [dragOver, setDragOver] = useState(false);

  const handleFileDrop = useCallback<DragEventHandler>(
    async (e) => {
      e.preventDefault();

      const files = await getFilesFromDrop(e, acceptTypes);
      onChange(files);

      setDragOver(false);
    },
    [acceptTypes, onChange]
  );

  const handleDragOver = useCallback<DragEventHandler>((e) => {
    e.preventDefault();
    setDragOver(true);
  }, []);

  const handleDragOut = useCallback<DragEventHandler>((e) => {
    e.preventDefault();
    setDragOver(false);
  }, []);

  return {
    handleChooseFile,
    handleDragOut,
    handleDragOver,
    handleFileDrop,
    dragOver,
  };
}

async function getFilesFromDrop(e: React.DragEvent, acceptTypes: string) {
  const files: File[] = [];

  await addFilesRecursive(
    Array.from(e.dataTransfer.items, (item) => item.webkitGetAsEntry()).filter(
      nonNull
    ),
    files
  );

  return files.filter(nonNull).filter((file) => acceptsFile(file, acceptTypes));
}

async function addFilesRecursive(items: FileSystemEntry[], files: File[]) {
  for (const entry of items) {
    if (isFile(entry)) {
      files.push(await getFile(entry));
    }

    if (isDir(entry)) {
      await addFilesRecursive(await readEntries(entry), files);
    }
  }
}

function getFile(entry: FileSystemFileEntry) {
  return new Promise<File>((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

function readEntries(dir: FileSystemDirectoryEntry) {
  const reader = dir.createReader();
  return new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject)
  );
}

function isFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile;
}

function isDir(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory;
}
