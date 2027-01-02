import { Type, UnauthorizedException } from '@nestjs/common';
import {
  EntityManager,
  EntityMetadata,
  FindOperator,
  ObjectLiteral,
} from 'typeorm';
import { EffectivePolicy } from './decorators/AccessPolicies.decorator';
import { entityServiceQueryBuilder } from './entityServiceQueryBuilder';
import { OrganizationContext, isUnrestricted } from './organizationScope';

/**
 * Refuses a new record that the rule's `items` can't match. It runs before
 * anything is saved, so that an app's own code for a saved record doesn't run.
 */
export function assertCanMatchRule(
  record: ObjectLiteral,
  metadata: EntityMetadata,
  policy: EffectivePolicy<ObjectLiteral>
) {
  if (!policy.acl && policy.itemFilters.every((f) => cannotMatch(record, f))) {
    throw refusal(metadata);
  }
}

/**
 * Checks a saved record against the rule's `items`, in the same way as for
 * reading it. This covers conditions like `LessThan`, and values that the
 * database fills in.
 */
export async function assertMatchesRule(
  record: ObjectLiteral,
  metadata: EntityMetadata,
  policy: EffectivePolicy<ObjectLiteral>,
  { manager, ...context }: OrganizationContext & { manager: EntityManager }
) {
  if (policy.acl || policy.itemFilters.some(isUnrestricted)) {
    return;
  }
  const matches = await entityServiceQueryBuilder(
    metadata.target as Type<ObjectLiteral>,
    manager,
    {
      where: metadata.getEntityIdMap(record) as ObjectLiteral,
      loadEagerRelations: false,
    },
    { ...context, policy }
  ).getExists();
  if (!matches) {
    throw refusal(metadata);
  }
}

function cannotMatch(record: ObjectLiteral, filter: ObjectLiteral): boolean {
  return Object.entries(filter).some(([property, expected]) => {
    if (expected === undefined) {
      // such as the ID of someone who isn't signed in
      return true;
    }
    const value = record[property];
    if (
      value === undefined ||
      expected === null ||
      expected instanceof FindOperator
    ) {
      return false;
    }
    if (typeof expected === 'object' && !(expected instanceof Date)) {
      return value !== null && typeof value === 'object'
        ? cannotMatch(value, expected)
        : false;
    }
    return String(value) !== String(expected);
  });
}

function refusal({ name }: EntityMetadata) {
  return new UnauthorizedException(
    `user is not authorized to create this '${name}'`
  );
}
