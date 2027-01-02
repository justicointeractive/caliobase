import { BadRequestException, Type } from '@nestjs/common';
import { getMetadataArgsStorage } from 'typeorm';
import { RelationMetadataArgs } from 'typeorm/metadata-args/RelationMetadataArgs';
import { CaliobaseEntity } from './decorators/CaliobaseEntity.decorator';

/**
 * Checks the linked records a request asks for. It can have the ones that the
 * record type loads by itself (`eager`, or in `defaultFindParams`) or lists in
 * `allowedRelations`.
 */
export function checkRequestedRelations(
  entityType: Type<unknown>,
  requested: string[] | null | undefined
) {
  if (requested == null) {
    return;
  }
  const allowed = getAllowedRelations(entityType);
  const isAllowed = (path: string) =>
    allowed.has(path) ||
    // `entity.picture` is another way to write `picture`
    (path.startsWith('entity.') && allowed.has(path.slice('entity.'.length)));

  const refused = requested.find((path) => !isAllowed(path));
  if (refused != null) {
    throw new BadRequestException(
      `'${refused}' is not a linked record that can be asked for here`
    );
  }
}

export function getAllowedRelations(entityType: Type<unknown>) {
  const controller = CaliobaseEntity.get(entityType)?.controller;
  const allowed = new Set<string>();

  addEagerRelations(allowed, entityType);

  for (const path of [
    ...(controller?.defaultFindParams?.relations ?? []),
    ...(controller?.allowedRelations ?? []),
  ]) {
    // allowing `picture.file` allows `picture`, which has to be loaded first
    const parts = path.split('.');
    let type: Type<unknown> | undefined = entityType;
    parts.forEach((part, i) => {
      const prefix = parts.slice(0, i + 1).join('.');
      allowed.add(prefix);
      type = type && findRelatedType(type, part);
      if (type) {
        addEagerRelations(allowed, type, `${prefix}.`);
      }
    });
  }

  return allowed;
}

function addEagerRelations(
  allowed: Set<string>,
  entityType: Type<unknown>,
  prefix = '',
  stack: unknown[] = []
) {
  for (const relation of getRelations(entityType)) {
    if (!relation.options.eager) {
      continue;
    }
    const path = `${prefix}${relation.propertyName}`;
    allowed.add(path);
    const type = getRelatedType(relation);
    if (type && !stack.includes(relation)) {
      addEagerRelations(allowed, type, `${path}.`, [...stack, relation]);
    }
  }
}

function getRelations(entityType: Type<unknown>): RelationMetadataArgs[] {
  return getMetadataArgsStorage().relations.filter(
    ({ target }) =>
      typeof target === 'function' &&
      (target === entityType || entityType.prototype instanceof target)
  );
}

function findRelatedType(entityType: Type<unknown>, propertyName: string) {
  const relation = getRelations(entityType).find(
    (relation) => relation.propertyName === propertyName
  );
  return relation && getRelatedType(relation);
}

function getRelatedType({ type }: RelationMetadataArgs) {
  return typeof type === 'function'
    ? ((type as () => unknown)() as Type<unknown> | undefined)
    : undefined;
}
