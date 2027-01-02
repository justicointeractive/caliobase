import {
  Body,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Request,
  Type,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiExtraModels,
  ApiParam,
  ApiParamOptions,
  ApiQuery,
} from '@nestjs/swagger';
import { ValidatorOptions } from 'class-validator';
import { DeepPartial, FindOptionsWhere } from 'typeorm';
import { ToFindOptions } from '.';
import { CaliobaseRequestUser, Organization } from '../auth';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import { cloneMetadata } from '../internal-utils/cloneMetadata';
import { assert } from '../lib/assert';
import {
  getPrimaryColumns,
  isGenerated,
  pickColumnProperties,
  toColumnRoutePath,
} from '../lib/columnUtils';
import {
  ApiCreatedItemResponse,
  ApiOkItemResponse,
  ApiOkPaginatedResponse,
  PaginationItemResponse,
  PaginationItemsResponse,
} from '../lib/envelopes';
import { ICaliobaseController } from './ICaliobaseController';
import {
  ICaliobaseService,
  ICaliobaseServiceOptions,
  ICaliobaseServiceType,
} from './ICaliobaseService';
import { RequestUser } from './RequestUser';
import { createAclController } from './createAclController';
import { createManyToManyController } from './createManyToManyController';
import { createOneToManyController } from './createOneToManyController';
import { CaliobaseEntity, getRelationController } from './decorators';
import { FollowsAccessRule } from './decorators/FollowsAccessRule.decorator';
import { RenameClass } from './decorators/RenameClass.decorator';
import { getIfMatch, getVersionProperty, withEntityTag } from './entityVersion';
import { findRelationMetadataArgs } from './findRelationMetadataArgs';

export type EntityControllerConstructor<TEntity> = new (
  service: ICaliobaseService<
    TEntity,
    DeepPartial<TEntity>,
    DeepPartial<TEntity>
  >
) => ICaliobaseController<TEntity>;

export function createEntityController<
  TEntity,
  TCreate extends DeepPartial<TEntity>,
  TUpdate extends DeepPartial<TEntity>
>(
  ControllerService: ICaliobaseServiceType<TEntity, TCreate, TUpdate>,
  findManyOptions: Type<ToFindOptions<TEntity>>,
  validatorOptions: ValidatorOptions
): { controllers: Type<unknown>[]; otherEntities: Type<unknown>[] } {
  const Entity = ControllerService.Entity;

  const entityOptions = CaliobaseEntity.get<TEntity>(Entity);
  const entityHasOrganizationOwner = entityOptions?.organizationOwner !== false;

  function getOwnerIdMixIn(user?: CaliobaseRequestUser): {
    organization: Pick<Organization, 'id'> | null;
  } {
    if (!entityHasOrganizationOwner) {
      return { organization: null };
    }

    const organizationId = user?.organization?.id;

    if (organizationId == null) {
      throw new Error(
        'supplied access token does not provide an appropriate owner id'
      );
    }

    return { organization: { id: organizationId } };
  }

  /**
   * Why there was nothing to change. It only says that the record is there to
   * someone who can read it.
   */
  async function whyNotFound(
    action: 'update' | 'delete',
    service: ICaliobaseService<TEntity, TCreate, TUpdate>,
    where: FindOptionsWhere<TEntity>,
    options: ICaliobaseServiceOptions
  ) {
    const canRead = await service.findOne({ where }, options).catch((error) => {
      if (error instanceof UnauthorizedException) {
        return null;
      }
      throw error;
    });
    return canRead
      ? new UnauthorizedException(
          `user is not authorized to ${action} this '${Entity.name}'`
        )
      : new NotFoundException(`there is no such '${Entity.name}'`);
  }

  const AclEntity = getAclEntity(ControllerService.Entity);

  const primaryColumns = getPrimaryColumns(ControllerService.Entity);

  const primaryUngeneratedColumns = primaryColumns.filter(
    (col) => !isGenerated(col)
  );

  const primaryUngeneratedColumnParams: ApiParamOptions[] =
    primaryUngeneratedColumns.map((col) => ({
      name: col.propertyName,
      required: true,
    }));

  const primaryColumnParams: ApiParamOptions[] = primaryColumns.map((col) => ({
    name: col.propertyName,
    required: true,
  }));

  const hasPrimaryGeneratedColumn = primaryColumns.some(isGenerated);

  const primaryUngeneratedColumnRoutePath = toColumnRoutePath(
    primaryUngeneratedColumns
  );
  const primaryColumnRoutePath = toColumnRoutePath(primaryColumns);

  const versionProperty = getVersionProperty(ControllerService.Entity);

  const otherEntities: Type<unknown>[] = [];
  const controllers: Type<unknown>[] = [];

  {
    @RenameClass(ControllerService.Entity)
    @ApiBearerAuth()
    @ApiExtraModels(ControllerService.Entity)
    class EntityController implements ICaliobaseController<TEntity> {
      constructor(
        @Inject(ControllerService)
        public readonly service: InstanceType<typeof ControllerService>
      ) {}

      @FollowsAccessRule(Entity, 'create')
      @Post(primaryUngeneratedColumnRoutePath)
      @ApiBody({
        type: ControllerService.CreateDto,
      })
      @ApiCreatedItemResponse(
        {
          type: ControllerService.Entity,
        },
        { nullable: false }
      )
      @ApiParams(primaryUngeneratedColumnParams)
      async create(
        @Body(
          new ValidationPipe({
            expectedType: ControllerService.CreateDto,
            ...validatorOptions,
          })
        )
        createDto: TCreate,
        @Param() params: DeepPartial<TEntity>,
        @Request() request: RequestUser
      ) {
        const { user } = request;
        assert(user, UnauthorizedException);
        const item = await this.service.create(
          { ...createDto, ...params, ...getOwnerIdMixIn(user) },
          {
            user,
            ...getOwnerIdMixIn(user),
          }
        );
        return withEntityTag(
          request,
          versionProperty,
          item,
          new PaginationItemResponse(item)
        );
      }

      @FollowsAccessRule(Entity, 'list')
      @Get()
      @ApiQuery({
        type: findManyOptions,
      })
      @ApiOkPaginatedResponse({
        type: ControllerService.Entity,
      })
      async findAll(
        @Query(
          new ValidationPipe({
            expectedType: findManyOptions,
            ...validatorOptions,
          })
        )
        listOptions: ToFindOptions<TEntity>,
        @Request() { user }: RequestUser
      ) {
        assert(user, UnauthorizedException);
        const { items, total } = await this.service.findAll(
          listOptions.toFindOptions(),
          {
            user,
            ...getOwnerIdMixIn(user),
          }
        );
        return new PaginationItemsResponse(items, total);
      }

      @FollowsAccessRule(Entity, 'get')
      @Get(primaryColumnRoutePath)
      @ApiOkItemResponse(
        {
          type: ControllerService.Entity,
        },
        { nullable: true }
      )
      @ApiParams(primaryColumnParams)
      async findOne(
        @Param() params: DeepPartial<TEntity>,
        @Query(
          new ValidationPipe({
            expectedType: findManyOptions,
            ...validatorOptions,
          })
        )
        listOptions: ToFindOptions<TEntity> | null,
        @Request() request: RequestUser
      ) {
        const { user } = request;
        assert(user, UnauthorizedException);
        const item = await this.service.findOne(
          {
            ...listOptions?.toFindOptions(),
            where: pickColumnProperties(primaryColumns, params as unknown),
          },
          {
            user,
            ...getOwnerIdMixIn(user),
          }
        );
        return withEntityTag(
          request,
          versionProperty,
          item,
          new PaginationItemResponse(item)
        );
      }

      @Decorate(
        !hasPrimaryGeneratedColumn
          ? [
              FollowsAccessRule(Entity, 'update'),
              Put(primaryColumnRoutePath),
              ApiBody({
                type: ControllerService.UpdateDto,
              }),
              ApiParams(primaryColumnParams),
              ApiOkItemResponse(
                {
                  type: ControllerService.Entity,
                },
                {
                  nullable: false,
                }
              ),
            ]
          : []
      )
      async upsert(
        @Param() params: DeepPartial<TEntity>,
        @Body(
          new ValidationPipe({
            expectedType: ControllerService.UpdateDto,
            ...validatorOptions,
          })
        )
        updateDto: TUpdate,
        @Request() request: RequestUser
      ) {
        const { user } = request;
        assert(user, UnauthorizedException);
        const item = await this.service.upsert(
          pickColumnProperties(primaryColumns, params as unknown),
          updateDto,
          {
            user,
            ...getOwnerIdMixIn(user),
            ifMatch: getIfMatch(request),
          }
        );
        return withEntityTag(
          request,
          versionProperty,
          item,
          new PaginationItemResponse(item)
        );
      }

      @FollowsAccessRule(Entity, 'update')
      @Patch(primaryColumnRoutePath)
      @ApiBody({
        type: ControllerService.UpdateDto,
      })
      @ApiParams(primaryColumnParams)
      @ApiOkPaginatedResponse({
        type: ControllerService.Entity,
      })
      async update(
        @Param() params: DeepPartial<TEntity>,
        @Body(
          new ValidationPipe({
            expectedType: ControllerService.UpdateDto,
            ...validatorOptions,
          })
        )
        updateDto: TUpdate,
        @Request() request: RequestUser
      ) {
        const { user } = request;
        assert(user, UnauthorizedException);
        const where = pickColumnProperties(primaryColumns, params as unknown);
        const options = {
          user,
          ...getOwnerIdMixIn(user),
          ifMatch: getIfMatch(request),
        };
        const updated = await this.service.update(where, updateDto, options);
        if (updated.length === 0) {
          throw await whyNotFound('update', this.service, where, options);
        }
        return withEntityTag(
          request,
          versionProperty,
          updated[0],
          new PaginationItemsResponse(updated)
        );
      }

      @FollowsAccessRule(Entity, 'delete')
      @Delete(primaryColumnRoutePath)
      @ApiParams(primaryColumnParams)
      @ApiOkPaginatedResponse({
        type: ControllerService.Entity,
      })
      async remove(@Param() params: unknown, @Request() request: RequestUser) {
        const { user } = request;
        assert(user, UnauthorizedException);
        const where = pickColumnProperties(primaryColumns, params);
        const options = {
          user,
          ...getOwnerIdMixIn(user),
          ifMatch: getIfMatch(request),
        };
        const removed = await this.service.remove(where, options);
        if (removed.length === 0) {
          throw await whyNotFound('delete', this.service, where, options);
        }
        return new PaginationItemsResponse(removed);
      }
    }

    cloneMetadata(ControllerService.Entity, EntityController);

    const extend = entityOptions?.controller?.extend;

    const ExtendedEntityController = extend
      ? (() => {
          Reflect.deleteMetadata('design:paramtypes', EntityController);
          Reflect.deleteMetadata('self:paramtypes', EntityController);
          return extend(EntityController, ControllerService);
        })()
      : EntityController;

    controllers.push(ExtendedEntityController);
  }

  if (AclEntity != null) {
    const { controller, manyEntity } = createAclController(Entity, {
      validatorOptions,
    });
    controllers.push(controller);
    otherEntities.push(manyEntity);
  }

  getRelationController(Entity)?.properties.forEach((propertyName) => {
    const relation = findRelationMetadataArgs(Entity, propertyName);

    switch (relation.relationType) {
      case 'one-to-many': {
        const { controller, manyEntity } = createOneToManyController(
          Entity,
          String(propertyName),
          {
            validatorOptions,
          }
        );
        controllers.push(controller);
        otherEntities.push(manyEntity);
        break;
      }
      case 'many-to-many': {
        const { controller, manyEntity } = createManyToManyController(
          Entity,
          String(propertyName),
          {
            validatorOptions,
          }
        );
        controllers.push(controller);
        otherEntities.push(manyEntity);
        break;
      }
      default: {
        throw new Error(
          `uncontrollable relation type '${relation.relationType}', only 'one-to-many' and 'many-to-many' are supported`
        );
      }
    }
  });

  return { controllers, otherEntities };
}

export const ApiParams: (
  apiParamOptions: ApiParamOptions[]
) => MethodDecorator = (apiParamOptions) => (target, key, descriptor) => {
  apiParamOptions.forEach((option) =>
    ApiParam(option)(target, key, descriptor)
  );
};

export const Decorate: (decorators: MethodDecorator[]) => MethodDecorator =
  (decorators) => (target, key, descriptor) => {
    decorators
      .slice()
      .reverse()
      .forEach((decorator) => decorator(target, key, descriptor));
  };
