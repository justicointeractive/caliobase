import { Module, Provider, Type, ValidationPipeOptions } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { ModuleRef } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DataSource,
  DeepPartial,
  EntitySubscriberInterface,
  EventSubscriber,
  ObjectLiteral,
} from 'typeorm';
import {
  CaliobaseEntity,
  ToFindOptions,
  createFindManyQueryParamClass,
} from '.';
import { EntityOwner, getOwnerProperty } from '../auth';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import { defaultValidatorOptions } from '../defaultValidatorOptions';
import { getEntityDtos } from '../lib/getEntityDtos';
import { ICaliobaseServiceType } from './ICaliobaseService';
import { createEntityController } from './createEntityController';
import { createEntityService } from './createEntityService';
import { getRelationController } from './decorators';
import { RenameClass } from './decorators/RenameClass.decorator';
import { findRelationMetadataArgs } from './findRelationMetadataArgs';
import { assertHasAccessRule } from './getPolicyFromStatements';

export function createEntityModule<TEntity extends ObjectLiteral>(
  entityType: Type<TEntity>,
  validatorOptions: ValidationPipeOptions = defaultValidatorOptions
): ICaliobaseEntityModule<TEntity> {
  assertHasAccessRule(...getExposedTypes(entityType));

  const FindManyParams = createFindManyQueryParamClass(entityType);
  const entityOptions = CaliobaseEntity.get(entityType);

  const { CreateEntityDto, UpdateEntityDto } = getEntityDtos(entityType);

  const EntityService = createEntityService(
    entityType,
    FindManyParams,
    CreateEntityDto as Type<DeepPartial<TEntity>>,
    UpdateEntityDto as Type<DeepPartial<TEntity>>
  );

  const { controllers, otherEntities } = (() => {
    if (Reflect.getMetadata(PATH_METADATA, entityType)) {
      const controllers = createEntityController(
        EntityService,
        FindManyParams,
        validatorOptions
      );

      return controllers;
    }
    return { controllers: [], otherEntities: [] };
  })();

  const aclEntity = getAclEntity(entityType);
  const ownerRelation = getOwnerProperty(entityType);

  if (
    aclEntity == null &&
    ownerRelation == null &&
    CaliobaseEntity.get(entityType)?.organizationOwner !== false
  ) {
    EntityOwner()(entityType.prototype, 'organization');
  }

  const providers: Provider[] = [
    ...(entityOptions?.providers ?? []),
    EntityService,
  ];

  for (const subscriber of entityOptions?.subscribers ?? []) {
    @EventSubscriber()
    @RenameClass(entityType)
    class EntitySubscriber implements EntitySubscriberInterface<TEntity> {
      constructor(dataSource: DataSource, moduleRef: ModuleRef) {
        dataSource.subscribers.push(this);
        Object.assign(
          this,
          typeof subscriber === 'function' ? subscriber(moduleRef) : subscriber
        );
      }

      listenTo() {
        return entityType;
      }
    }

    providers.push(EntitySubscriber);
  }

  @Module({
    imports: [
      ...(entityOptions?.imports ?? []),
      TypeOrmModule.forFeature([
        entityType,
        ...otherEntities,
        ...(aclEntity ? [aclEntity] : []),
      ]),
    ],
    controllers: [...controllers],
    providers,
    exports: [EntityService],
  })
  @RenameClass(entityType)
  class EntityModule {
    static FindManyParams = FindManyParams;
    static CreateEntityDto = CreateEntityDto as Type<DeepPartial<TEntity>>;
    static UpdateEntityDto = UpdateEntityDto as Type<DeepPartial<TEntity>>;
    static EntityService = EntityService;
    static EntityControllers = controllers;
  }

  return EntityModule;
}

/**
 * The record types that requests can reach because of this one: the type
 * itself, and those listed at its address by `@RelationController`.
 */
export function getExposedTypes(
  entityType: Type<unknown>
): { entityType: Type<unknown>; at?: string }[] {
  if (!Reflect.getMetadata(PATH_METADATA, entityType)) {
    return [];
  }
  const children = (getRelationController(entityType)?.properties ?? [])
    .map((propertyName) => findRelationMetadataArgs(entityType, propertyName))
    .filter(({ relationType }) => relationType === 'one-to-many')
    .map(({ type, propertyName }) => ({
      entityType: (type as () => Type<unknown>)(),
      at: `listed by ${entityType.name}.${propertyName}`,
    }));
  return [{ entityType }, ...children];
}

export interface ICaliobaseEntityModule<TEntity> {
  FindManyParams: Type<ToFindOptions<TEntity>>;
  CreateEntityDto: Type<DeepPartial<TEntity>>;
  UpdateEntityDto: Type<DeepPartial<TEntity>>;
  EntityService: ICaliobaseServiceType<
    TEntity,
    DeepPartial<TEntity>,
    DeepPartial<TEntity>
  >;
  EntityControllers?: Type<unknown>[];

  // eslint-disable-next-line @typescript-eslint/ban-types
  new (): {};
}
