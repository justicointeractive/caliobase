import { Type, UnauthorizedException } from '@nestjs/common';
import {
  Brackets,
  EntityMetadata,
  ObjectLiteral,
  SelectQueryBuilder,
} from 'typeorm';
import { CaliobaseRequestUser } from '../auth';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import { getOwnerProperty } from '../auth/decorators/owner.decorator';
import { Organization } from '../auth/entities/organization.entity';
import {
  AccessPolicies,
  EffectivePolicy,
} from './decorators/AccessPolicies.decorator';
import { CaliobaseEntity } from './decorators/CaliobaseEntity.decorator';
import { getPolicyFromStatements } from './getPolicyFromStatements';
import { EntityActions, Role, Roles } from './roles';

export type OrganizationContext = {
  organization: { id: string } | null;
  user: CaliobaseRequestUser;
};

/** What a condition needs from the query it is going to be part of. */
type QueryParts = {
  subQuery: SelectQueryBuilder<ObjectLiteral>['subQuery'];
  setParameter: (key: string, value: unknown) => unknown;
};

type OrganizationScope =
  /** The record has a column that says which organization it belongs to. */
  | { type: 'owner'; property: string }
  /** The record belongs to the organizations in its acl. */
  | { type: 'acl' }
  /** The record belongs to no organization, so all of them share it. */
  | { type: 'shared' };

/** How to tell which organization a record belongs to. */
export function getOrganizationScope(
  metadata: EntityMetadata
): OrganizationScope {
  const entityType = metadata.target as Type<unknown>;

  if (entityType === Organization) {
    return { type: 'owner', property: 'id' };
  }

  const ownerProperty = getOwnerProperty(entityType);
  if (ownerProperty) {
    return { type: 'owner', property: `${String(ownerProperty)}Id` };
  }

  if (getAclEntity(entityType)) {
    return { type: 'acl' };
  }

  // built-in types, such as members, don't use @EntityOwner
  const organizationId = metadata.findColumnWithPropertyName('organizationId');
  const isOwned =
    organizationId != null &&
    metadata.relations.some(
      (relation) =>
        relation.propertyName === 'organization' &&
        relation.inverseEntityMetadata.target === Organization
    );
  if (isOwned && CaliobaseEntity.get(entityType)?.organizationOwner !== false) {
    return { type: 'owner', property: 'organizationId' };
  }

  return { type: 'shared' };
}

/**
 * The SQL condition for a record that belongs to the organization, or null when
 * every organization shares the type.
 */
export function organizationCondition(
  query: QueryParts,
  alias: string,
  metadata: EntityMetadata,
  organization: { id: string } | null,
  aclAccessLevels: Role[] = Roles.AllRoles
): string | null {
  const scope = getOrganizationScope(metadata);
  if (scope.type === 'shared') {
    return null;
  }
  if (organization?.id == null) {
    return '1 = 0';
  }
  if (scope.type === 'acl') {
    return aclCondition(query, alias, metadata, organization, aclAccessLevels);
  }
  query.setParameter('caliobaseOrganizationId', organization.id);
  return `${alias}.${scope.property} = :caliobaseOrganizationId`;
}

/** The SQL condition for a record that should have an organization and doesn't. */
export function unownedCondition(alias: string, metadata: EntityMetadata) {
  const scope = getOrganizationScope(metadata);
  return scope.type === 'owner'
    ? `${alias}.${scope.property} IS NULL`
    : '1 = 0';
}

/** The SQL condition for a record shared with the organization by acl. */
export function aclCondition(
  query: QueryParts,
  alias: string,
  metadata: EntityMetadata,
  organization: { id: string } | null,
  aclAccessLevels: Role[]
) {
  if (organization?.id == null || aclAccessLevels.length === 0) {
    return '1 = 0';
  }
  const aclAlias = `${alias}_acl`;
  const levels = aclAccessLevels.map((level) => {
    const name = `caliobaseAcl_${level}`;
    query.setParameter(name, level);
    return `:${name}`;
  });
  query.setParameter('caliobaseOrganizationId', organization.id);
  const acl = query
    .subQuery()
    .select('1')
    .from(getAclEntity(metadata.target as Type<unknown>), aclAlias)
    .where(
      `${aclAlias}.objectId = ${alias}.${metadata.primaryColumns[0].propertyPath}` +
        ` AND ${aclAlias}.organizationId = :caliobaseOrganizationId` +
        ` AND ${aclAlias}.access IN (${levels.join(', ')})`
    );
  return `EXISTS ${acl.getQuery()}`;
}

/** The policy for a linked record, or null when it must be left out. */
export function getLinkedPolicy(
  metadata: EntityMetadata,
  action: EntityActions,
  user: CaliobaseRequestUser
): EffectivePolicy<ObjectLiteral> | null {
  const entityType = metadata.target as Type<ObjectLiteral>;
  if (
    CaliobaseEntity.get(entityType) == null &&
    AccessPolicies.get(entityType) == null &&
    getAclEntity(entityType) == null
  ) {
    // Not a record type with rules of its own, such as an uploaded file. It is
    // only ever reached through a record that links to it, so that record's rule
    // is the one that counts.
    return { effect: 'allow', itemFilters: [{}] };
  }
  try {
    return getPolicyFromStatements<ObjectLiteral>({
      entityType,
      action,
      user,
      organization: user.organization,
    });
  } catch (error) {
    if (error instanceof UnauthorizedException) {
      return null;
    }
    throw error;
  }
}

/**
 * The SQL condition for loading a linked record: it can't belong to another
 * organization, and its own access rule has to show it to this person.
 *
 * A record with no owner at all is still shown. Server code that saves straight
 * to a repository makes those, and they can only be reached through a link that
 * already exists, because `checkLinkedRecords` refuses a new one.
 */
export function linkedRecordCondition(
  query: QueryParts,
  alias: string,
  metadata: EntityMetadata,
  action: 'get' | 'list',
  { organization, user }: OrganizationContext
): string | undefined {
  const policy = getLinkedPolicy(metadata, action, user);
  if (policy == null) {
    return '1 = 0';
  }

  const scope = getOrganizationScope(metadata);
  const isOwn = organizationCondition(query, alias, metadata, organization);
  const conditions = [
    scope.type === 'owner' && isOwn
      ? `(${isOwn} OR ${alias}.${scope.property} IS NULL)`
      : isOwn,
  ];

  if (!policy.itemFilters.some(isUnrestricted)) {
    const allowed: string[] = [];
    if (policy.itemFilters.length > 0) {
      const ruleAlias = `${alias}_rule`;
      const rule = query
        .subQuery()
        .select('1')
        .from(metadata.target, ruleAlias)
        .where(
          metadata.primaryColumns
            .map(
              ({ propertyPath }) =>
                `${ruleAlias}.${propertyPath} = ${alias}.${propertyPath}`
            )
            .join(' AND ')
        )
        .andWhere(new Brackets((qb) => qb.where(policy.itemFilters)));
      allowed.push(`EXISTS ${rule.getQuery()}`);
    }
    if (policy.acl) {
      allowed.push(
        aclCondition(query, alias, metadata, organization, Roles.AllRoles)
      );
    }
    conditions.push(`(${allowed.join(' OR ') || '1 = 0'})`);
  }

  return (
    conditions.filter((condition) => condition != null).join(' AND ') ||
    undefined
  );
}

export function isUnrestricted(itemFilter: object) {
  return Object.keys(itemFilter).length === 0;
}
