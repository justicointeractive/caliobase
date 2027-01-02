import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

/** What each database calls a delete that would leave a broken link. */
const brokenLinkCodes: readonly unknown[] = [
  '23503', // PostgreSQL
  '23001', // PostgreSQL, with ON DELETE RESTRICT
  'ER_ROW_IS_REFERENCED', // MySQL
  'ER_ROW_IS_REFERENCED_2', // MySQL
  'SQLITE_CONSTRAINT_FOREIGNKEY', // better-sqlite3
  'SQLITE_CONSTRAINT_TRIGGER', // better-sqlite3, with ON DELETE RESTRICT
];

/**
 * Answers 409 when a record can't be deleted because others still link to it,
 * rather than failing as if something had gone wrong in the server.
 */
export async function refuseWhenInUse<T>(
  deleteRecords: () => Promise<T>
): Promise<T> {
  try {
    return await deleteRecords();
  } catch (error) {
    if (isBrokenLink(error)) {
      throw new ConflictException('this record is used by other records');
    }
    throw error;
  }
}

function isBrokenLink(error: unknown) {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const { driverError } = error;
  return 'code' in driverError && brokenLinkCodes.includes(driverError.code);
}
