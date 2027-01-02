import { Type, UnauthorizedException } from '@nestjs/common';
import { CaliobaseRequestUser, Organization } from '../auth';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import { unwrapValueWithContext } from '../lib/unwrapValueWithContext';
import {
  AccessPolicies,
  EffectivePolicy,
  PolicyStatements,
} from './decorators/AccessPolicies.decorator';
import { EntityActions, Roles } from './roles';

export function getPolicyFromStatements<TEntity>({
  entityType,
  action,
  policyStatements = AccessPolicies.get<TEntity>(entityType),
  organization,
  user,
}: {
  entityType: Type<TEntity>;
  action: EntityActions;
  policyStatements?: PolicyStatements<TEntity>;
  organization: Pick<Organization, 'id'> | null;
  user: CaliobaseRequestUser;
}): EffectivePolicy<TEntity> {
  if (user.organization?.id !== organization?.id) {
    throw new UnauthorizedException(
      'access token supplied is not applicable to this organization context'
    );
  }

  if (!hasAccessRule(entityType)) {
    throw new UnauthorizedException(
      `'${entityType.name}' has no access rule, so nobody can use it`
    );
  }

  const statements = (policyStatements ?? []).filter((statement) => {
    if (statement.effect === 'deny') {
      throw new Error('deny statements are not implemented');
    }
    if (statement.users) {
      const statementUsers = statement.users;
      if (typeof statementUsers === 'function') {
        if (!statementUsers(user)) {
          return false;
        }
      } else if (statementUsers.role) {
        const allowedRoles = Array.isArray(statementUsers.role)
          ? statementUsers.role
          : Roles.fromMiniumLevel(statementUsers.role);
        if (!hasSomeRole(user, allowedRoles)) {
          return false;
        }
      }
    }
    return statement.action === '*' || statement.action.includes(action);
  });

  // An acl says what an organization may do with a record. It doesn't say that
  // anyone holding the organization's public token may do it too.
  const acl =
    getAclEntity(entityType) != null &&
    hasSomeRole(
      user,
      action === 'get' || action === 'list'
        ? Roles.AllRoles
        : Roles.fromMiniumLevel('writer')
    );

  if (statements.length === 0 && !acl) {
    throw new UnauthorizedException(
      `user is not authorized to perform '${action}' on '${entityType.name}'`
    );
  }

  return {
    effect: 'allow',
    itemFilters: statements.map(({ items }) =>
      items ? unwrapValueWithContext(items, { user }) : {}
    ),
    acl,
  };
}

export function hasSomeRole(
  user: CaliobaseRequestUser | undefined,
  roles: string[]
) {
  return user?.member?.roles?.some((role) => roles.includes(role)) ?? false;
}

export function hasAccessRule(entityType: Type<unknown>) {
  return (
    AccessPolicies.get(entityType) != null || getAclEntity(entityType) != null
  );
}

/**
 * Stops the app at startup. Refusing each request instead would look like an
 * empty site, and nothing would say which record type caused it.
 */
export function assertHasAccessRule(
  ...exposed: { entityType: Type<unknown>; at?: string }[]
) {
  const missing = exposed.filter(
    ({ entityType }) => !hasAccessRule(entityType)
  );
  if (missing.length === 0) {
    return;
  }
  const names = missing.map(
    ({ entityType, at }) => `'${entityType.name}'${at ? ` (${at})` : ''}`
  );
  throw new Error(
    `${names.join(', ')} ${missing.length === 1 ? 'has' : 'have'} no access ` +
      `rule. Add an 'accessPolicy' to @CaliobaseEntity that says who can use ` +
      `it, or 'accessPolicy: []' if nobody should.`
  );
}
