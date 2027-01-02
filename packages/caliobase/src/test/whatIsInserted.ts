import { DataSource, EntityTarget, ObjectLiteral } from 'typeorm';

/**
 * What this app inserts of a type meanwhile. The test files share a database and
 * run side by side, so counting its rows would count theirs too.
 */
export async function whatIsInserted<T extends ObjectLiteral>(
  dataSource: DataSource,
  type: EntityTarget<T>,
  action: () => Promise<unknown>
) {
  const inserted: unknown[] = [];
  const subscriber = {
    afterInsert: ({
      entity,
      metadata,
    }: {
      entity: unknown;
      metadata: unknown;
    }) => {
      if (metadata === dataSource.getMetadata(type)) {
        inserted.push(entity);
      }
    },
  };
  dataSource.subscribers.push(subscriber);
  try {
    await action();
  } finally {
    dataSource.subscribers.splice(
      dataSource.subscribers.indexOf(subscriber),
      1
    );
  }
  return inserted;
}
