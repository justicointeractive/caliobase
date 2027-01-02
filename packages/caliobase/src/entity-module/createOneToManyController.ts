import {
  Body,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Request,
  Type,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParamOptions,
  PartialType,
} from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { camelCase, sentenceCase } from 'change-case';
import { ValidatorOptions } from 'class-validator';
import { singular } from 'pluralize';
import {
  DataSource,
  FindOptionsWhere,
  getMetadataArgsStorage,
  ObjectLiteral,
  Repository,
} from 'typeorm';
import { ColumnMetadataArgs } from 'typeorm/metadata-args/ColumnMetadataArgs';
import { RelationMetadataArgs } from 'typeorm/metadata-args/RelationMetadataArgs';
import { ValidatedType } from '.';
import { getAclEntity } from '../auth/acl/getAclEntityAndProperty';
import { RequireRoleOrHigher } from '../auth/decorators/role.decorator';
import { AclItem } from '../auth/entities/acl.entity';
import { CaliobaseRequestUser } from '../auth/jwt.strategy';
import { cloneMetadata } from '../internal-utils/cloneMetadata';
import { assert, assertEqual } from '../lib/assert';
import {
  getPrimaryColumns,
  isGenerated,
  toColumnRoutePath,
} from '../lib/columnUtils';
import {
  ApiOkPaginatedResponse,
  PaginationItemResponse,
  PaginationItemsResponse,
} from '../lib/envelopes';
import { ApiParams } from './createEntityController';
import { FollowsAccessRule } from './decorators/FollowsAccessRule.decorator';
import {
  getNamedEntityClassName,
  RenameClass,
} from './decorators/RenameClass.decorator';
import { findRelationMetadataArgs } from './findRelationMetadataArgs';
import { IOneToManyRelationController } from './IOneToManyRelationController';
import { aclService } from './aclService';
import { isInOrganization } from './linkedRecords';
import { createEntityService } from './createEntityService';
import { getRequiredWriteAccessLevel } from './decorators/RequireAccessLevel.decorator';
import { entityServiceQueryBuilder } from './entityServiceQueryBuilder';
import { getLinkedPolicy } from './organizationScope';
import { RequestUser } from './RequestUser';
import { EntityActions, Roles } from './roles';

export function createOneToManyController<TOneEntity>(
  OneEntity: Type<TOneEntity>,
  oneToManyRelationPropertyName: string,
  options: { validatorOptions: ValidatorOptions }
): { controller: Type<unknown>; manyEntity: Type<unknown> } {
  const oneToManyRelation = findRelationMetadataArgs(
    OneEntity,
    oneToManyRelationPropertyName
  );

  assertEqual(oneToManyRelation.relationType, 'one-to-many');

  const ManyEntity = getRelatedTypeFromRelationMetadataArgs(oneToManyRelation);

  const manyToOneRelation = getInverseRelation(oneToManyRelation, ManyEntity);

  // get the columns of the many side that are references to the one side
  const manyToOneReferencingColumns = manyToOneRelation
    ? getPrimaryColumns(OneEntity).map((col) =>
        relationColumnPropertyName(manyToOneRelation, col)
      )
    : [];

  function pickParentKey(params: ObjectLiteral): ObjectLiteral {
    return Object.fromEntries(
      getPrimaryColumns(OneEntity).map((col, i) => [
        col.propertyName,
        params[manyToOneReferencingColumns[i]] ??
          (manyToOneRelation &&
            params[manyToOneRelation.propertyName]?.[col.propertyName]),
      ])
    );
  }

  const oneSidePathParams = toColumnRoutePath(manyToOneReferencingColumns);

  const oneSideColumnParams: ApiParamOptions[] =
    manyToOneReferencingColumns.map((col) => ({ name: col, required: true }));

  // when creating, primary non-generated columns should be in url
  const manyEntityPrimaryNonGeneratedColumns = getPrimaryColumns(ManyEntity)
    .filter(
      (col) =>
        !manyToOneReferencingColumns.includes(col.propertyName) &&
        !isGenerated(col)
    )
    .map((col) => col.propertyName);

  const manyEntityPrimaryNonGeneratedPathParams = toColumnRoutePath(
    manyEntityPrimaryNonGeneratedColumns
  );

  // when updating/deleting/finding, all primary columns should be in url
  const manyEntityPrimaryColumns = getPrimaryColumns(ManyEntity)
    .filter((col) => !manyToOneReferencingColumns.includes(col.propertyName))
    .map((col) => col.propertyName);

  const manyEntityPrimaryPathParams = toColumnRoutePath(
    manyEntityPrimaryColumns
  );

  const manySideColumnParams: ApiParamOptions[] = manyEntityPrimaryColumns.map(
    (col) => ({ name: col, required: true })
  );

  const bothSideColumnParams = [
    ...oneSideColumnParams,
    ...manySideColumnParams,
  ];

  const relationEntityName = `${OneEntity.name}${ManyEntity.name}`;

  @RenameClass(relationEntityName)
  class CreateEntityRelationParams extends ValidatedType(
    ManyEntity as Type<Record<string, unknown>>,
    {
      include: [
        ...manyToOneReferencingColumns,
        ...manyEntityPrimaryNonGeneratedColumns,
      ],
    }
  ) {}

  @RenameClass(relationEntityName)
  class UpdateEntityRelationParams extends ValidatedType(
    ManyEntity as Type<Record<string, unknown>>,
    {
      include: [...manyToOneReferencingColumns, ...manyEntityPrimaryColumns],
    }
  ) {}

  @RenameClass(relationEntityName)
  class CreateEntityRelationDto extends ValidatedType(
    ManyEntity as Type<Record<string, unknown>>,
    {
      exclude: [
        ...manyToOneReferencingColumns,
        ...manyEntityPrimaryNonGeneratedColumns,
      ],
    }
  ) {}

  @RenameClass(relationEntityName)
  class UpdateEntityRelationDto extends PartialType(CreateEntityRelationDto) {}

  const isAcl = getAclEntity(OneEntity) === ManyEntity;

  /** A list of who a record is shared with has levels instead of a rule. */
  const IsFor = (action: EntityActions) =>
    isAcl
      ? RequireRoleOrHigher(
          action === 'get' || action === 'list' ? 'guest' : 'manager'
        )
      : FollowsAccessRule(ManyEntity as Type<unknown>, action);

  /** The child's own address and this one share its checks and access rule. */
  const ManyService = createEntityService(
    ManyEntity as Type<ObjectLiteral>,
    Object as never,
    CreateEntityRelationDto as Type<ObjectLiteral>,
    UpdateEntityRelationDto as Type<ObjectLiteral>
  );

  @RenameClass(relationEntityName)
  @ApiBearerAuth()
  class EntityRelationController
    implements IOneToManyRelationController<typeof ManyEntity>
  {
    private readonly many: Pick<
      InstanceType<typeof ManyService>,
      'create' | 'findAll' | 'findOne' | 'update' | 'remove'
    >;

    constructor(
      private dataSource: DataSource,
      @InjectRepository(ManyEntity)
      manyRepo: Repository<typeof ManyEntity>
    ) {
      this.many = isAcl
        ? aclService(manyRepo as unknown as Repository<AclItem<unknown>>)
        : new ManyService(dataSource);
    }

    /** Finds the parent in this organization, or answers that there is none. */
    private async getContext(
      params: ObjectLiteral,
      access: 'read' | 'write',
      user?: CaliobaseRequestUser
    ) {
      assert(user, UnauthorizedException);
      const context = { user, organization: user.organization };
      if (isAcl) {
        return context;
      }

      const { manager } = this.dataSource;
      const metadata = this.dataSource.getMetadata(OneEntity);
      const key = pickParentKey(params);

      if (access === 'read') {
        const policy = getLinkedPolicy(metadata, 'get', user);
        assert(
          policy,
          UnauthorizedException,
          `user is not authorized to perform 'get' on '${OneEntity.name}'`
        );
        const parent = await entityServiceQueryBuilder(
          OneEntity as Type<ObjectLiteral>,
          manager,
          { where: key, loadEagerRelations: false },
          { ...context, policy }
        ).getOne();
        assert(parent, NotFoundException, 'Not Found');
      } else {
        assert(
          await isInOrganization(
            key,
            metadata,
            { manager, ...context },
            Roles.fromMiniumLevel(
              (manyToOneRelation &&
                getRequiredWriteAccessLevel(
                  ManyEntity,
                  manyToOneRelation.propertyName
                )) ??
                'writer'
            )
          ),
          NotFoundException,
          'Not Found'
        );
      }
      return context;
    }

    @IsFor('create')
    @Post(
      `${oneSidePathParams}/${oneToManyRelationPropertyName}/${manyEntityPrimaryNonGeneratedPathParams}`
    )
    @ApiCreatedResponse({
      type: ManyEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('create'),
    })
    async create(
      @Body(
        new ValidationPipe({
          expectedType: CreateEntityRelationDto,
          ...options.validatorOptions,
        })
      )
      body: CreateEntityRelationDto,
      @Param(new ValidationPipe({ expectedType: CreateEntityRelationParams }))
      params: CreateEntityRelationParams,
      @Request() { user }: RequestUser
    ) {
      const context = await this.getContext(params, 'write', user);
      return new PaginationItemResponse(
        (await this.many.create({ ...body, ...params }, context)) as never
      );
    }

    @IsFor('list')
    @Get(
      `${oneSidePathParams}/${oneToManyRelationPropertyName}/${manyEntityPrimaryNonGeneratedPathParams}`
    )
    @ApiOkPaginatedResponse({
      type: ManyEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('findAll'),
    })
    async findAll(
      @Param(new ValidationPipe({ expectedType: CreateEntityRelationParams }))
      params: CreateEntityRelationParams,
      @Request() { user }: RequestUser
    ) {
      const context = await this.getContext(params, 'read', user);
      const { items } = await this.many.findAll(
        { where: params as FindOptionsWhere<ObjectLiteral> },
        context
      );
      return new PaginationItemsResponse(items as never[]);
    }

    @IsFor('get')
    @Get(
      `${oneSidePathParams}/${oneToManyRelationPropertyName}/${manyEntityPrimaryPathParams}`
    )
    @ApiOkResponse({
      type: ManyEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('findOne'),
    })
    async findOne(
      @Param(new ValidationPipe({ expectedType: UpdateEntityRelationParams }))
      params: UpdateEntityRelationParams,
      @Request() { user }: RequestUser
    ) {
      const context = await this.getContext(params, 'read', user);
      const item = await this.many.findOne(
        { where: params as FindOptionsWhere<ObjectLiteral> },
        context
      );
      assert(item, NotFoundException, 'Not Found');
      return new PaginationItemResponse(item as never);
    }

    @IsFor('update')
    @Patch(
      `${oneSidePathParams}/${oneToManyRelationPropertyName}/${manyEntityPrimaryPathParams}`
    )
    @ApiOkResponse({
      type: ManyEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('update'),
    })
    async update(
      @Body(
        new ValidationPipe({
          expectedType: UpdateEntityRelationDto,
          ...options.validatorOptions,
        })
      )
      body: UpdateEntityRelationDto,
      @Param(new ValidationPipe({ expectedType: UpdateEntityRelationParams }))
      params: UpdateEntityRelationParams,
      @Request() { user }: RequestUser
    ) {
      const context = await this.getContext(params, 'write', user);
      const found = await this.many.update(
        params as FindOptionsWhere<ObjectLiteral>,
        body,
        context
      );
      assert(found.length > 0, NotFoundException, 'Not Found');
      return new PaginationItemsResponse(found as never[]);
    }

    @IsFor('delete')
    @Delete(
      `${oneSidePathParams}/${oneToManyRelationPropertyName}/${manyEntityPrimaryPathParams}`
    )
    @ApiOkResponse({
      type: ManyEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('remove'),
    })
    async remove(
      @Param(new ValidationPipe({ expectedType: UpdateEntityRelationParams }))
      params: UpdateEntityRelationParams,
      @Request() { user }: RequestUser
    ) {
      const context = await this.getContext(params, 'write', user);
      const found = await this.many.remove(
        params as FindOptionsWhere<ObjectLiteral>,
        context
      );
      assert(found.length > 0, NotFoundException, 'Not Found');
      return new PaginationItemsResponse(found as never[]);
    }
  }

  cloneMetadata(OneEntity, EntityRelationController);

  function formatOperationId(method: string) {
    const methodKey = camelCase(
      `${method} ${singular(sentenceCase(oneToManyRelationPropertyName))}`
    );
    const controllerKey = getNamedEntityClassName(
      EntityRelationController,
      'Entity',
      relationEntityName
    );
    return `${controllerKey}_${methodKey}`;
  }

  return {
    controller: EntityRelationController,
    manyEntity: ManyEntity,
  };
}

function getRelatedTypeFromRelationMetadataArgs(
  oneToManyRelation: RelationMetadataArgs
) {
  const ManyEntity =
    oneToManyRelation.type instanceof Function &&
    (oneToManyRelation.type as () => Type<unknown>)();

  if (!(ManyEntity instanceof Function)) {
    throw new TypeError(`could not get type on 'many' side of one to many`);
  }
  return ManyEntity;
}

function getInverseRelation(
  oneToManyRelation: RelationMetadataArgs,
  ManyEntity: Type<unknown>
) {
  const manyEntityPropertyMap = createShallowRelationPropertyMap(ManyEntity);
  const inverseRelation: RelationMetadataArgs | undefined =
    typeof oneToManyRelation.inverseSideProperty === 'string'
      ? manyEntityPropertyMap[oneToManyRelation.inverseSideProperty]
      : oneToManyRelation.inverseSideProperty?.(manyEntityPropertyMap);
  return inverseRelation;
}

export function relationColumnPropertyName(
  inverseRelation: RelationMetadataArgs | string,
  col: ColumnMetadataArgs
): string {
  const relationPropertyName =
    typeof inverseRelation === 'string'
      ? inverseRelation
      : inverseRelation.propertyName;
  return camelCase(`${relationPropertyName} ${col.propertyName}`);
}

function createShallowRelationPropertyMap(ManyEntity: Type<unknown>) {
  return getMetadataArgsStorage()
    .filterRelations(ManyEntity)
    .reduce((map, relation) => {
      map[relation.propertyName] = relation;
      return map;
    }, {} as Record<string, RelationMetadataArgs>);
}
