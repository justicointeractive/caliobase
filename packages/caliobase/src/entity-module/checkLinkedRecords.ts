import {
  BadRequestException,
  NotFoundException,
  Type,
  UnauthorizedException,
} from '@nestjs/common';
import { EntityMetadata, ObjectLiteral } from 'typeorm';
import { ColumnMetadata } from 'typeorm/metadata/ColumnMetadata';
import { RelationMetadata } from 'typeorm/metadata/RelationMetadata';
import { User } from '../auth/entities/user.entity';
import { ignoresOtherPeople } from './decorators/IgnoreOtherPeople.decorator';
import { hasSomeRole } from './getPolicyFromStatements';
import {
  Key,
  SaveContext,
  canLink,
  cannotChange,
  exists,
  findAllowed,
  findLinked,
  getHolder,
  getKeyFromParent,
  isAlreadyLinked,
  isBuiltIn,
  isLinkedTo,
  noSuchRecord,
  toKey,
} from './linkedRecords';
import { assertCanMatchRule, assertMatchesRule } from './matchesRule';
import { getLinkedPolicy, getOrganizationScope } from './organizationScope';
import { Roles } from './roles';
import { assertUnchanged, checkMissing } from './unsavedChanges';

/**
 * Checks every link in a record that is about to be saved, and refuses one to
 * another organization's record. It covers each way TypeORM accepts a link: the
 * ID column (`pictureId`), the record (`picture: { id }`), a bare ID
 * (`picture: 'img_1'`), lists, and records nested inside a cascading link.
 *
 * A save does all that the request says, or it is refused. `record` is changed in
 * place, to keep the links that this person can't see and so can't mean to drop.
 */
export async function checkLinkedRecords(
  record: ObjectLiteral,
  metadata: EntityMetadata,
  context: SaveContext,
  {
    existing = {},
    path = '',
  }: {
    /** The saved record, when this is a change to it. */
    existing?: ObjectLiteral;
    path?: string;
  } = {}
): Promise<void> {
  const scope = getOrganizationScope(metadata);

  for (const relation of metadata.relations) {
    const holder = getHolder(record, relation);
    if (holder == null) {
      continue;
    }
    const isOwner =
      scope.type === 'owner' &&
      relation.joinColumns.some((c) => c.propertyName === scope.property);
    if (isOwner) {
      // setOwner decides this one, not the request
      continue;
    }

    const at = `${path}${relation.propertyPath}`;
    await checkPeople(holder, relation, context, at, existing);

    const idColumns = relation.joinColumns.filter(
      (column) => column.propertyName !== relation.propertyName
    );
    if (idColumns.some((c) => holder[c.propertyName] != null)) {
      const existingHolder = getHolder(existing, relation) ?? {};
      const key = toKey(
        relation.joinColumns.map((column) => [
          column.referencedColumn as ColumnMetadata,
          holder[column.propertyName] ?? existingHolder[column.propertyName],
        ])
      );
      if (key) {
        await assertCanLink(key, relation, context, at, existing);
      }
    }

    const value = await holder[relation.propertyName];
    if (value === null && idColumns.some((c) => holder[c.propertyName])) {
      // what a record looks like to someone who can't see the linked one
      delete holder[relation.propertyName];
    }
    if (value == null) {
      continue;
    }
    if (Array.isArray(value)) {
      const items: unknown[] = [];
      for (const item of value) {
        items.push(
          item == null
            ? item
            : await checkLinkedValue(item, relation, context, {
                at,
                existing,
                parent: { ...existing, ...record },
              })
        );
      }
      holder[relation.propertyName] = items;
      await checkMissing(items, holder, relation, context, {
        at,
        existing,
        parent: { ...existing, ...record },
      });
    } else {
      holder[relation.propertyName] = await checkLinkedValue(
        value,
        relation,
        context,
        { at, existing, parent: { ...existing, ...record } }
      );
    }
  }
}

/** Makes a new record belong to the organization. */
export function setOwner(
  record: ObjectLiteral,
  metadata: EntityMetadata,
  organization: { id: string } | null
) {
  for (const [relation, column] of getOwnerProperties(metadata)) {
    delete record[column];
    record[relation] = organization && { id: organization.id };
  }
}

/**
 * Refuses a request that names another organization as the record's owner. Takes
 * out the owner otherwise, because Caliobase sets it, and it never changes.
 */
export function withoutOwner<T extends ObjectLiteral>(
  values: T,
  metadata: EntityMetadata,
  organization: { id: string } | null
): T {
  const rest: ObjectLiteral = { ...values };
  for (const [relation, column] of getOwnerProperties(metadata)) {
    for (const id of [rest[column], getId(rest[relation])]) {
      if (id != null && id !== organization?.id) {
        throw new NotFoundException(
          `'${relation}' can only be the organization of the access token`
        );
      }
    }
    delete rest[column];
    delete rest[relation];
  }
  return rest as T;
}

function getId(value: unknown) {
  return value !== null && typeof value === 'object'
    ? (value as ObjectLiteral)['id']
    : value;
}

/** Only staff can name someone else in a record. */
async function checkPeople(
  holder: ObjectLiteral,
  relation: RelationMetadata,
  context: SaveContext,
  at: string,
  existing: ObjectLiteral
) {
  const { user } = context;
  if (
    relation.inverseEntityMetadata.target !== User ||
    hasSomeRole(user, Roles.fromMiniumLevel('moderator'))
  ) {
    return;
  }
  const entityType = relation.entityMetadata.target as Type<unknown>;
  const properties = [
    relation.propertyName,
    ...relation.joinColumns
      .map((column) => column.propertyName)
      .filter((name) => name !== relation.propertyName),
  ];
  for (const property of properties) {
    const value = await holder[property];
    for (const id of (Array.isArray(value) ? value : [value]).map(getId)) {
      if (
        id == null ||
        id === user.user?.id ||
        (await isAlreadyLinked({ id }, relation, context, existing))
      ) {
        continue;
      }
      if (!ignoresOtherPeople(entityType, properties)) {
        throw new UnauthorizedException(
          `only staff can name someone else in '${at}'`
        );
      }
      delete holder[property];
    }
  }
}

function getOwnerProperties(metadata: EntityMetadata): [string, string][] {
  const scope = getOrganizationScope(metadata);
  return scope.type === 'owner'
    ? metadata.relations
        .filter(({ joinColumns }) =>
          joinColumns.some((c) => c.propertyName === scope.property)
        )
        .map(({ propertyName }) => [propertyName, scope.property])
    : [];
}

async function checkLinkedValue(
  value: unknown,
  relation: RelationMetadata,
  context: SaveContext,
  {
    at,
    existing,
    parent,
  }: { at: string; existing: ObjectLiteral; parent: ObjectLiteral }
): Promise<unknown> {
  const target = relation.inverseEntityMetadata;
  const referenced = relation.joinColumns.map(
    (column) => column.referencedColumn as ColumnMetadata
  );
  const ownKey = relation.isOwning && !relation.isManyToMany ? referenced : [];

  if (typeof value !== 'object') {
    const [column] = ownKey.length > 0 ? ownKey : target.primaryColumns;
    await assertCanLink(
      toKey([[column, value]]) as Key,
      relation,
      context,
      at,
      existing
    );
    return value;
  }

  const item = value as ObjectLiteral;
  const primaryKey = toKey(
    target.primaryColumns.map((column) => [
      column,
      column.getEntityValue(item) ?? getKeyFromParent(column, relation, parent),
    ])
  );
  const referencedKey =
    ownKey.length > 0 && !ownKey.every((column) => column.isPrimary)
      ? toKey(ownKey.map((column) => [column, column.getEntityValue(item)]))
      : null;

  if (referencedKey) {
    await assertCanLink(referencedKey, relation, context, at, existing);
  }

  const isSavedRecord =
    primaryKey != null &&
    !(relation.isCascadeInsert && !(await exists(primaryKey, target, context)));

  if (!isSavedRecord) {
    if (!relation.isCascadeInsert) {
      if (referencedKey) {
        return item;
      }
      throw new BadRequestException(
        `'${at}' can only be a record that is already saved, with its key`
      );
    }
    return await checkNewRecord(item, relation, context, at);
  }

  await assertCanLink(primaryKey, relation, context, at, existing);

  // Linking from this side changes the other record, because its column holds
  // the link. Its own rule has to allow that.
  const changesOther = relation.isOneToMany || relation.isOneToOneNotOwner;
  if (
    changesOther &&
    !(await isLinkedTo(primaryKey, relation, context, parent))
  ) {
    if (!(await findAllowed(primaryKey, target, 'update', context))) {
      throw cannotChange(target, at);
    }
  }

  if (!relation.isCascadeUpdate) {
    return item;
  }

  const saved = await findLinked(
    primaryKey,
    relation,
    'update',
    context,
    existing
  );
  if (!saved) {
    await assertUnchanged(item, primaryKey, relation, context, at, existing);
    return { ...primaryKey, ...referencedKey };
  }

  const changes = withoutOwner(item, target, context.organization);
  if (saved.isUnowned) {
    setOwner(changes, target, context.organization);
  }
  await checkLinkedRecords(changes, target, context, {
    existing: saved.record,
    path: `${at}.`,
  });
  return changes;
}

async function checkNewRecord(
  item: ObjectLiteral,
  relation: RelationMetadata,
  context: SaveContext,
  at: string
) {
  const target = relation.inverseEntityMetadata;
  const policy = isBuiltIn(target)
    ? null
    : getLinkedPolicy(target, 'create', context.user);
  if (policy == null) {
    throw new UnauthorizedException(
      `user is not authorized to create '${target.name}' through '${at}'`
    );
  }
  const created = context.manager.create(
    target.target as Type<ObjectLiteral>,
    withoutOwner(item, target, context.organization)
  );
  setOwner(created, target, context.organization);
  assertCanMatchRule(created, target, policy);
  await checkLinkedRecords(created, target, context, { path: `${at}.` });
  context.afterSave.push(() =>
    assertMatchesRule(created, target, policy, context)
  );
  return created;
}

async function assertCanLink(
  key: Key,
  relation: RelationMetadata,
  context: SaveContext,
  at: string,
  existing: ObjectLiteral
) {
  if (
    !(await canLink(key, relation, context)) &&
    !(await isAlreadyLinked(key, relation, context, existing))
  ) {
    throw noSuchRecord(at);
  }
}
