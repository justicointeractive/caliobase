import { ObjectLiteral, ObjectType } from 'typeorm';
import { isEqual } from 'lodash';
import { RelationMetadata } from 'typeorm/metadata/RelationMetadata';
import {
  Key,
  SaveContext,
  cannotChange,
  findLinked,
  getHolder,
  getKeyFromParent,
  isInOrganization,
  noSuchRecord,
  toKey,
} from './linkedRecords';
import { linkedRecordCondition } from './organizationScope';

/**
 * People send a whole record back to change one part of it, so a linked record
 * that they can't change is fine as it was. Anything else can't be saved, and is
 * refused instead of being left out.
 */
export async function assertUnchanged(
  item: ObjectLiteral,
  key: Key,
  relation: RelationMetadata,
  context: SaveContext,
  at: string,
  existing: ObjectLiteral
): Promise<void> {
  const target = relation.inverseEntityMetadata;
  const columns = target.columns.filter(
    (column) =>
      !column.isPrimary &&
      // the column of a link with no property of its own is checked below
      column.propertyName !== column.relationMetadata?.propertyName &&
      column.getEntityValue(item) !== undefined
  );
  const relations = target.relations.filter(
    ({ propertyName }) => item[propertyName] !== undefined
  );
  if (columns.length === 0 && relations.length === 0) {
    return;
  }

  if (!(await findLinked(key, relation, 'get', context, existing))) {
    // don't say whether it matches a record that they can't see
    throw (await isInOrganization(key, target, context))
      ? cannotChange(target, at)
      : noSuchRecord(at);
  }

  const saved = await context.manager
    .getRepository(target.target as ObjectType<ObjectLiteral>)
    .findOneOrFail({
      where: key,
      relations: relations.map(({ propertyName }) => propertyName),
      loadEagerRelations: false,
    });

  for (const column of columns) {
    if (!isSame(column.getEntityValue(item), column.getEntityValue(saved))) {
      throw cannotChange(target, at);
    }
  }

  for (const inner of relations) {
    const keyOf = (value: unknown) => getItemKey(value, inner, saved);
    const current = toList(saved[inner.propertyName]).map((value) =>
      JSON.stringify(keyOf(value))
    );
    for (const value of toList(item[inner.propertyName])) {
      const innerKey = keyOf(value);
      if (!innerKey || !current.includes(JSON.stringify(innerKey))) {
        throw cannotChange(target, at);
      }
      if (inner.isCascadeUpdate && typeof value === 'object') {
        await assertUnchanged(
          value as ObjectLiteral,
          innerKey,
          inner,
          context,
          `${at}.${inner.propertyPath}`,
          saved
        );
      }
    }
  }
}

/**
 * A list replaces the one that is saved. Keeps the linked records that this
 * person can't see, and checks that they can remove the others that are missing.
 */
export async function checkMissing(
  items: unknown[],
  holder: ObjectLiteral,
  relation: RelationMetadata,
  context: SaveContext,
  {
    at,
    existing,
    parent,
  }: { at: string; existing: ObjectLiteral; parent: ObjectLiteral }
) {
  const metadata = relation.entityMetadata;
  const target = relation.inverseEntityMetadata;
  const parentKey = toKey(
    metadata.primaryColumns.map((column) => [
      column,
      column.getEntityValue(existing),
    ])
  );
  if (!parentKey || !relation.persistenceEnabled) {
    return;
  }

  const load = async (isVisible: boolean) => {
    const query = context.manager.createQueryBuilder(
      metadata.target as ObjectType<ObjectLiteral>,
      'saved'
    );
    const saved = await query
      .leftJoinAndSelect(
        `saved.${relation.propertyPath}`,
        'linked',
        isVisible
          ? linkedRecordCondition(query, 'linked', target, 'list', context)
          : undefined
      )
      .where(parentKey)
      .getOne();
    return new Map(
      toList(saved && getHolder(saved, relation)?.[relation.propertyName]).map(
        (one) => {
          const key = getItemKey(one, relation, existing) as Key;
          return [JSON.stringify(key), key];
        }
      )
    );
  };

  const sent = new Set(
    items.map((item) => JSON.stringify(getItemKey(item, relation, parent)))
  );
  const visible = await load(true);

  for (const [id, key] of await load(false)) {
    if (sent.has(id)) {
      continue;
    }
    if (!visible.has(id)) {
      const hidden = { ...key };
      items.push(hidden);
      // it isn't theirs to see in the answer either
      context.afterSave.push(() => {
        items.splice(items.indexOf(hidden), 1);
      });
      continue;
    }
    const removal = relation.inverseRelation?.orphanedRowAction;
    if (relation.isOneToMany && removal !== 'disable') {
      const action =
        removal === 'delete' || removal === 'soft-delete' ? 'delete' : 'update';
      if (!(await findLinked(key, relation, action, context, existing))) {
        throw cannotChange(target, at);
      }
    }
  }
}

function getItemKey(
  item: unknown,
  relation: RelationMetadata,
  parent: ObjectLiteral
) {
  return toKey(
    relation.inverseEntityMetadata.primaryColumns.map((column) => [
      column,
      item !== null && typeof item === 'object'
        ? column.getEntityValue(item) ??
          getKeyFromParent(column, relation, parent)
        : item,
    ])
  );
}

function toList(value: unknown): unknown[] {
  return (Array.isArray(value) ? value : [value]).filter((one) => one != null);
}

function isSame(sent: unknown, saved: unknown) {
  if (sent == null || saved == null) {
    return sent == saved;
  }
  if (saved instanceof Date) {
    return new Date(sent as string).getTime() === saved.getTime();
  }
  if (typeof saved === 'object') {
    return isEqual(JSON.parse(JSON.stringify(sent)), saved);
  }
  // a number can be text in the database's answer
  return (
    String(sent) === String(saved) ||
    (typeof sent === 'number' && sent === Number(saved))
  );
}
