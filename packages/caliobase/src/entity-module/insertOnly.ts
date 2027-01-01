import { ConflictException } from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  EntityMetadata,
  EntitySubscriberInterface,
  ObjectLiteral,
  ObjectType,
  UpdateEvent,
} from 'typeorm';

/**
 * Saves a new record, and refuses when its key is already used. TypeORM's own
 * `save` is for both new and existing records.
 */
export async function insertOnly<T extends ObjectLiteral>(
  manager: EntityManager,
  metadata: EntityMetadata,
  record: T
): Promise<T> {
  const key = metadata.getEntityIdMap(record);
  const hasWholeKey = metadata.primaryColumns.every(
    (column) => column.getEntityValue(record) != null
  );
  if (key && hasWholeKey) {
    const isUsed = await manager
      .createQueryBuilder(metadata.target as ObjectType<T>, 'existing')
      .where(key)
      .getExists();
    if (isUsed) {
      throw keyIsUsed(metadata);
    }
  }

  // The same key can still be saved between that check and TypeORM's own
  // lookup, so this checks again there.
  const guard = getInsertGuard(manager.connection);
  guard.inserting.add(record);
  try {
    return await manager.getRepository<T>(metadata.target).save(record);
  } finally {
    guard.inserting.delete(record);
  }
}

class InsertGuard implements EntitySubscriberInterface {
  inserting = new WeakSet<object>();

  beforeUpdate({ entity, metadata }: UpdateEvent<ObjectLiteral>) {
    if (entity && this.inserting.has(entity)) {
      throw keyIsUsed(metadata);
    }
  }
}

const guards = new WeakMap<DataSource, InsertGuard>();

function getInsertGuard(dataSource: DataSource) {
  let guard = guards.get(dataSource);
  if (!guard) {
    guard = new InsertGuard();
    guards.set(dataSource, guard);
    dataSource.subscribers.push(guard);
  }
  return guard;
}

function keyIsUsed({ name }: EntityMetadata) {
  return new ConflictException(`'${name}' already has a record with this key`);
}
