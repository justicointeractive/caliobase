import { BadRequestException, Type } from '@nestjs/common';
import { fromPairs, toPairs } from 'lodash';
import {
  Brackets,
  EntityManager,
  EntityMetadata,
  ObjectLiteral,
  SelectQueryBuilder,
} from 'typeorm';
import { RelationMetadata } from 'typeorm/metadata/RelationMetadata';
import { CaliobaseFindOptions } from '.';
import { EffectivePolicy } from './decorators/AccessPolicies.decorator';
import {
  OrganizationContext,
  aclCondition,
  isUnrestricted,
  linkedRecordCondition,
  organizationCondition,
  unownedCondition,
} from './organizationScope';
import { AllRoles, Role } from './roles';

export function entityServiceQueryBuilder<TEntity extends ObjectLiteral>(
  entityType: Type<TEntity>,
  entityManager: EntityManager,
  {
    where,
    order,
    select,
    limit,
    skip,
    loadEagerRelations,
    relations,
  }: CaliobaseFindOptions<TEntity>,
  {
    policy,
    aclAccessLevels = AllRoles,
    isUnowned = false,
    ...context
  }: OrganizationContext & {
    policy: EffectivePolicy<TEntity>;
    aclAccessLevels?: Role[];
    /** Finds records with no organization instead of this organization's. */
    isUnowned?: boolean;
  }
) {
  const { organization } = context;
  const repository = entityManager.getRepository(entityType);
  const { metadata } = repository;

  const query = repository.createQueryBuilder('entity');

  const joinLinkedRecord = (
    parentAlias: string,
    relation: RelationMetadata,
    alias: string
  ) => {
    query.leftJoinAndSelect(
      `${parentAlias}.${relation.propertyPath}`,
      alias,
      linkedRecordCondition(
        query,
        alias,
        relation.inverseEntityMetadata,
        isToMany(relation) ? 'list' : 'get',
        context
      )
    );
  };

  if (relations) {
    relations.forEach((path) => {
      const parts = getRelationParts(path, metadata);
      joinLinkedRecord(
        parts.slice(0, -1).join('_') || 'entity',
        findRelation(metadata, parts),
        parts.join('_')
      );
    });
  } else if (loadEagerRelations !== false) {
    recursiveJoinEagerRelations(
      joinLinkedRecord,
      'entity',
      metadata.relations,
      []
    );
  }

  for (const [key, value] of Object.entries(where)) {
    // if key is a *-to-many relation, join and filter on the relation
    const relation = metadata.relations.find(
      (r) => r.propertyName === key && isToMany(r)
    );
    if (relation) {
      const joinAlias = `${key}_where`;
      query.innerJoin(
        `entity.${key}`,
        joinAlias,
        linkedRecordCondition(
          query,
          joinAlias,
          relation.inverseEntityMetadata,
          'list',
          context
        )
      );
      for (const [k, v] of Object.entries(value)) {
        query.andWhere(`${joinAlias}.${k} = :${joinAlias}_${k}`, {
          [`${joinAlias}_${k}`]: v,
        });
      }
    } else {
      query.andWhere({ [key]: value });
    }
  }

  // *-to-many relations...

  // query.innerJoin(
  //   'entity.category',
  //   'category',
  //   'category.id = :categoryId',
  //   {}
  // );

  const isOwnRecord = isUnowned
    ? unownedCondition('entity', metadata)
    : organizationCondition(
        query,
        'entity',
        metadata,
        organization,
        aclAccessLevels
      );
  if (isOwnRecord) {
    query.andWhere(`(${isOwnRecord})`);
  }

  if (!policy.itemFilters.some(isUnrestricted)) {
    query.andWhere(
      new Brackets((qb) => {
        qb.where('1 = 0');
        if (policy.itemFilters.length > 0) {
          qb.orWhere(new Brackets((qb) => qb.where(policy.itemFilters)));
        }
        if (policy.acl) {
          qb.orWhere(
            aclCondition(
              query,
              'entity',
              metadata,
              organization,
              aclAccessLevels
            )
          );
        }
      })
    );
  }

  if (order != null) {
    query.orderBy(
      fromPairs(
        toPairs(order).map(([key, value]) => [
          `entity.${key}`,
          value as 'ASC' | 'DESC',
        ])
      )
    );
  }

  // console.log(query.getQueryAndParameters());

  if (limit != null) {
    query.take(limit);
  }
  if (skip != null) {
    query.skip(skip);
  }

  if (select) {
    query.select(select.map(quote));
  }

  return query as SelectQueryBuilder<TEntity>;
}

function recursiveJoinEagerRelations(
  join: (
    parentAlias: string,
    relation: RelationMetadata,
    alias: string
  ) => void,
  prefix: string,
  relations: RelationMetadata[],
  stack: RelationMetadata[] = []
) {
  relations
    .filter((r) => r.isEager)
    .forEach((eagerRelation) => {
      const alias = [...stack, eagerRelation]
        .map((r) => r.propertyName)
        .join('_');
      join(prefix, eagerRelation, alias);
      if (!stack.includes(eagerRelation)) {
        recursiveJoinEagerRelations(
          join,
          alias,
          eagerRelation.inverseEntityMetadata.relations,
          [...stack, eagerRelation]
        );
      }
    });
}

/** `entity.picture` is another way to write `picture`. */
function getRelationParts(path: string, metadata: EntityMetadata) {
  const parts = path.split('.');
  return parts.length > 1 &&
    parts[0] === 'entity' &&
    !metadata.findRelationWithPropertyPath('entity')
    ? parts.slice(1)
    : parts;
}

function findRelation(metadata: EntityMetadata, parts: string[]) {
  let relation: RelationMetadata | undefined;
  for (const part of parts) {
    relation = (
      relation?.inverseEntityMetadata ?? metadata
    ).findRelationWithPropertyPath(part);
    if (relation == null) {
      throw new BadRequestException(
        `'${parts.join('.')}' is not a linked record of '${metadata.name}'`
      );
    }
  }
  return relation as RelationMetadata;
}

function isToMany(relation: RelationMetadata) {
  return relation.isManyToMany || relation.isOneToMany;
}

function quote(key: string) {
  return `"${key}"`;
}
