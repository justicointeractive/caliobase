import {
  ConflictException,
  PreconditionFailedException,
  Type,
} from '@nestjs/common';
import { createHash } from 'crypto';
import {
  DataSource,
  EntityManager,
  getMetadataArgsStorage,
  ObjectLiteral,
} from 'typeorm';
import { refuseWhenInUse } from './recordInUse';
import { RequestUser } from './RequestUser';

/**
 * Stops one person's save from silently replacing another's.
 *
 * An entity opts in with TypeORM's `@VersionColumn()`. Responses that hold one
 * record then carry its version in an `ETag`. A client sends that tag back in
 * `If-Match`, and a save or delete made from an older copy gets a 412 response
 * (RFC 9110, section 13.1.1).
 */

/** The versions a client will accept, or `*` for whichever is stored now. */
export type IfMatch = '*' | readonly number[];

const entityTagPattern = /(?:W\/)?"(\d+)\.[\w-]*"/g;

const maxAttempts = 10;

const staleRecord = Symbol('caliobase:stale-record');

export type VersionedWork<T> = (
  manager: EntityManager
) => Promise<T | typeof staleRecord>;

export function getVersionProperty(entityType: Type<unknown>) {
  return getMetadataArgsStorage().columns.find(
    (column) =>
      column.mode === 'version' &&
      typeof column.target !== 'string' &&
      (entityType === column.target ||
        entityType.prototype instanceof column.target)
  )?.propertyName;
}

/**
 * Reads the versions from an `If-Match` header. An unfamiliar tag never
 * matches. A weak tag does, because proxies mark tags weak when they compress a
 * response.
 */
export function getIfMatch(request: RequestUser): IfMatch | undefined {
  const header = request.headers?.['if-match'];
  if (header == null) {
    return undefined;
  }
  if (header.trim() === '*') {
    return '*';
  }
  return Array.from(header.matchAll(entityTagPattern), ([, version]) =>
    Number(version)
  );
}

/**
 * Adds the record's `ETag` to the response. The tag includes a hash of the body
 * so that caches notice a change in a linked record. Only the version decides
 * whether a save is allowed.
 */
export function withEntityTag<TBody>(
  { res: response }: RequestUser,
  versionProperty: string | undefined,
  record: unknown,
  body: TBody
): TBody {
  const version = versionProperty && getVersion(record, versionProperty);
  if (response && version) {
    const hash = createHash('sha256')
      .update(JSON.stringify(body))
      .digest('base64url')
      .slice(0, 16);
    response.setHeader('ETag', `"${version}.${hash}"`);
    response.appendHeader('Access-Control-Expose-Headers', 'ETag');
  }
  return body;
}

/**
 * Runs a save in a transaction. When `save` returns `claimVersions.stale`, the
 * record changed first: with `If-Match` the save is refused, and without it the
 * save starts again from the newer record.
 *
 * A refused save changes nothing, so its transaction is committed. TypeORM runs
 * simultaneous SQLite transactions on one connection, where rolling this one
 * back could also undo the save that came first.
 */
export async function saveVersioned<T>(
  dataSource: DataSource,
  ifMatch: IfMatch | undefined,
  save: VersionedWork<T>
): Promise<T> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const result = await dataSource.transaction(save);
    if (result !== staleRecord) {
      return result;
    }
    if (ifMatch != null) {
      throw new PreconditionFailedException(
        'this record was changed or deleted after it was read'
      );
    }
  }
  throw new ConflictException('this record is being changed too often');
}

/** Like `saveVersioned`, and answers 409 when other records use these ones. */
export async function deleteIfMatch<T>(
  dataSource: DataSource,
  ifMatch: IfMatch | undefined,
  deleteRecords: VersionedWork<T>
): Promise<T> {
  return await refuseWhenInUse(() =>
    saveVersioned(dataSource, ifMatch, deleteRecords)
  );
}

/**
 * Moves each record to its next version, but only from the version that was
 * read. The database compares and changes the version in one statement, so only
 * one of two simultaneous saves can succeed.
 *
 * Returns `staleRecord` to hand back to `saveVersioned`, or undefined when the
 * save can go ahead. Entities without a version column always go ahead.
 */
export async function claimVersions(
  manager: EntityManager,
  entityType: Type<ObjectLiteral>,
  records: readonly ObjectLiteral[],
  ifMatch: IfMatch | undefined
) {
  const { metadata } = manager.getRepository(entityType);
  const { versionColumn } = metadata;
  if (versionColumn == null) {
    return undefined;
  }
  if (ifMatch != null && records.length === 0) {
    return staleRecord;
  }

  for (const record of records) {
    const version = Number(versionColumn.getEntityValue(record));
    if (Array.isArray(ifMatch) && !ifMatch.includes(version)) {
      return staleRecord;
    }

    const nextVersion = { [versionColumn.propertyName]: version + 1 };
    const { affected } = await manager
      .createQueryBuilder()
      .update<ObjectLiteral>(entityType)
      .set(nextVersion)
      // The save or delete that follows tells subscribers what happened.
      .callListeners(false)
      .where({
        ...metadata.getEntityIdMap(record),
        [versionColumn.propertyName]: version,
      })
      .execute();
    if (affected !== 1) {
      return staleRecord;
    }
    Object.assign(record, nextVersion);
  }
  return undefined;
}

function getVersion(record: unknown, versionProperty: string) {
  return typeof record === 'object' && record != null
    ? Number(Reflect.get(record, versionProperty))
    : undefined;
}
