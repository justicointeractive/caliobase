import { NotFoundException, Type, UnauthorizedException } from '@nestjs/common';
import {
  EntityManager,
  EntityMetadata,
  ObjectLiteral,
  ObjectType,
  SelectQueryBuilder,
} from 'typeorm';
import { ColumnMetadata } from 'typeorm/metadata/ColumnMetadata';
import { RelationMetadata } from 'typeorm/metadata/RelationMetadata';
import { Member } from '../auth/entities/member.entity';
import { Organization } from '../auth/entities/organization.entity';
import { User } from '../auth/entities/user.entity';
import { ObjectStorageObject } from '../object-storage/object-storage-object.entity';
import { getRequiredWriteAccessLevel } from './decorators/RequireAccessLevel.decorator';
import { entityServiceQueryBuilder } from './entityServiceQueryBuilder';
import {
  OrganizationContext,
  getLinkedPolicy,
  getOrganizationScope,
  organizationCondition,
} from './organizationScope';
import { EntityActions, Role, Roles } from './roles';

/** What checking and saving a record's links needs to look up. */
export type SaveContext = OrganizationContext & {
  manager: EntityManager;
  /** Runs after the record is saved, in the same transaction. */
  afterSave: (() => void | Promise<void>)[];
};

export type Key = ObjectLiteral;

/** The same answer whether it is missing or belongs to someone else. */
export function noSuchRecord(at: string) {
  return new NotFoundException(
    `'${at}' does not match a record in this organization`
  );
}

export function cannotChange({ name }: EntityMetadata, at: string) {
  return new UnauthorizedException(
    `user is not authorized to change '${name}' through '${at}'`
  );
}

/** People, organizations and files are only linked to, never saved this way. */
export function isBuiltIn({ target }: EntityMetadata) {
  return [User, Organization, Member, ObjectStorageObject].some(
    (type) => type === target
  );
}

/**
 * Whether the saved record has this link already. Editors send the whole record
 * back, so they have to be able to save one without changing the link.
 */
export async function isAlreadyLinked(
  key: Key,
  relation: RelationMetadata,
  { manager }: Pick<SaveContext, 'manager'>,
  existing: ObjectLiteral
) {
  const metadata = relation.entityMetadata;
  const existingKey = toKey(
    metadata.primaryColumns.map((column) => [
      column,
      column.getEntityValue(existing),
    ])
  );
  if (existingKey == null) {
    return false;
  }
  return await whereLinked(
    manager
      .createQueryBuilder(metadata.target as ObjectType<ObjectLiteral>, 'saved')
      .innerJoin(`saved.${relation.propertyPath}`, 'linked')
      .where(existingKey),
    key,
    relation
  ).getExists();
}

/** `where(key)` would be about the record with the link, not the linked one. */
function whereLinked(
  query: SelectQueryBuilder<ObjectLiteral>,
  key: Key,
  { inverseEntityMetadata }: RelationMetadata
) {
  inverseEntityMetadata.columns
    .filter((column) => column.getEntityValue(key) != null)
    .forEach((column, i) =>
      query.andWhere(`linked.${column.propertyPath} = :linkedKey${i}`, {
        [`linkedKey${i}`]: column.getEntityValue(key),
      })
    );
  return query;
}

/**
 * A linked record that this person can use in this way. One with no organization
 * counts if it is linked already. Changing it also takes that no other
 * organization links to it. Records
 * that were saved inside another one could end up like that.
 */
export async function findLinked(
  key: Key,
  relation: RelationMetadata,
  action: EntityActions,
  context: SaveContext,
  existing: ObjectLiteral
): Promise<{ record: ObjectLiteral; isUnowned: boolean } | null> {
  const target = relation.inverseEntityMetadata;
  if (isBuiltIn(target)) {
    return null;
  }
  const owned = await findAllowed(key, target, action, context);
  if (owned) {
    return { record: owned, isUnowned: false };
  }
  const unowned = await findAllowed(key, target, action, context, {
    isUnowned: true,
  });
  return unowned &&
    (await isAlreadyLinked(key, relation, context, existing)) &&
    // everyone who links to it can see it
    (action === 'get' || !(await isLinkedElsewhere(key, relation, context)))
    ? { record: unowned, isUnowned: true }
    : null;
}

/** Whether a record of another organization has the same link. */
async function isLinkedElsewhere(
  key: Key,
  relation: RelationMetadata,
  { manager, organization }: SaveContext
) {
  const metadata = relation.entityMetadata;
  const scope = getOrganizationScope(metadata);
  if (relation.isOneToMany || scope.type !== 'owner') {
    return false;
  }
  return await whereLinked(
    manager
      .createQueryBuilder(metadata.target as ObjectType<ObjectLiteral>, 'other')
      .innerJoin(`other.${relation.propertyPath}`, 'linked')
      .where(`other.${scope.property} <> :id`, { id: organization?.id }),
    key,
    relation
  ).getExists();
}

export async function canLink(
  key: Key,
  relation: RelationMetadata,
  { manager, organization, user }: SaveContext
) {
  const target = relation.inverseEntityMetadata;

  if (target.target === User) {
    if (key['id'] === user.user?.id) {
      return true;
    }
    return (
      organization != null &&
      (await manager.getRepository(Member).existsBy({
        userId: key['id'],
        organizationId: organization.id,
      }))
    );
  }

  return await isInOrganization(
    key,
    target,
    { manager, organization },
    Roles.fromMiniumLevel(
      getRequiredWriteAccessLevel(
        relation.entityMetadata.target as Type<unknown>,
        relation.propertyName
      ) ?? (relation.isManyToMany ? 'guest' : 'writer')
    )
  );
}

export async function isInOrganization(
  key: Key,
  metadata: EntityMetadata,
  {
    manager,
    organization,
  }: { manager: EntityManager; organization: { id: string } | null },
  aclAccessLevels: Role[] = Roles.AllRoles
) {
  if (getOrganizationScope(metadata).type === 'shared') {
    // the database itself refuses a link to a record that isn't there
    return true;
  }
  const query = manager.createQueryBuilder(
    metadata.target as ObjectType<ObjectLiteral>,
    'linked'
  );
  const condition = organizationCondition(
    query,
    'linked',
    metadata,
    organization,
    aclAccessLevels
  );
  return await query.where(key).andWhere(`(${condition})`).getExists();
}

export async function exists(
  key: Key,
  metadata: EntityMetadata,
  { manager }: SaveContext
) {
  return await manager
    .createQueryBuilder(metadata.target as ObjectType<ObjectLiteral>, 'linked')
    .where(key)
    .getExists();
}

export async function findAllowed(
  key: Key,
  metadata: EntityMetadata,
  action: EntityActions,
  { manager, organization, user }: SaveContext,
  { isUnowned = false } = {}
) {
  const policy = getLinkedPolicy(metadata, action, user);
  if (policy == null) {
    return null;
  }
  return await entityServiceQueryBuilder(
    metadata.target as Type<ObjectLiteral>,
    manager,
    { where: key, loadEagerRelations: false },
    {
      organization,
      user,
      policy,
      isUnowned,
      aclAccessLevels:
        action === 'get' ? Roles.AllRoles : Roles.fromMiniumLevel('writer'),
    }
  ).getOne();
}

/** Whether the other record already points at this one. */
export async function isLinkedTo(
  key: Key,
  relation: RelationMetadata,
  { manager }: SaveContext,
  parent: ObjectLiteral
) {
  const link = toKey(
    (relation.inverseRelation?.joinColumns ?? []).map((column) => [
      column,
      column.referencedColumn?.getEntityValue(parent),
    ])
  );
  if (link == null) {
    return false;
  }
  const other = await manager
    .createQueryBuilder(
      relation.inverseEntityMetadata.target as ObjectType<ObjectLiteral>,
      'linked'
    )
    .where(key)
    .andWhere(link)
    .getExists();
  return other;
}

/** A child's key can include its parent's, which the request leaves out. */
export function getKeyFromParent(
  column: ColumnMetadata,
  relation: RelationMetadata,
  parent: ObjectLiteral
) {
  return relation.inverseRelation?.joinColumns
    .find(({ databasePath }) => databasePath === column.databasePath)
    ?.referencedColumn?.getEntityValue(parent);
}

export function getHolder(
  record: ObjectLiteral,
  relation: RelationMetadata
): ObjectLiteral | undefined {
  return (relation.embeddedMetadata?.parentPropertyNames ?? []).reduce(
    (holder: ObjectLiteral | undefined, name) => holder?.[name],
    record
  );
}

/** Null unless every part of the key is there. */
export function toKey(parts: [ColumnMetadata, unknown][]): Key | null {
  if (parts.length === 0 || parts.some(([, value]) => value == null)) {
    return null;
  }
  return parts.reduce<Key>(
    (key, [column, value]) => Object.assign(key, column.createValueMap(value)),
    {}
  );
}
