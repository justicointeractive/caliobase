import { isRecord } from './errorResponse';
import { ICaliobaseObjectStorageObject } from './types';

type StoredFile = Pick<
  ICaliobaseObjectStorageObject,
  'cdnUrl' | 'contentLength' | 'key'
>;

export function isStoredFile(value: unknown): value is StoredFile {
  return isRecord(value) && typeof value['cdnUrl'] === 'string';
}

/** Object keys and addresses both end with the name of the uploaded file. */
export function getFileName({ key, cdnUrl }: StoredFile) {
  const path = key ?? cdnUrl;
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The stored address holds the plain file name, such as `Plan #2.pdf`. */
export function getFileUrl({ key, cdnUrl }: StoredFile) {
  if (key == null || !cdnUrl.endsWith(key)) {
    return cdnUrl;
  }
  const prefix = cdnUrl.slice(0, -key.length);
  return prefix + key.split('/').map(encodeURIComponent).join('/');
}

const units = ['bytes', 'KB', 'MB', 'GB'];

export function formatFileSize(bytes: number) {
  const unit = Math.min(
    Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
    units.length - 1
  );
  const size = bytes / 1024 ** unit;
  return `${size.toFixed(unit > 1 && size < 10 ? 1 : 0)} ${units[unit]}`;
}
