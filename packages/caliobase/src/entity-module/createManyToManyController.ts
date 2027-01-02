import {
  Delete,
  NotFoundException,
  Param,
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
} from '@nestjs/swagger';
import { camelCase, sentenceCase } from 'change-case';
import { ValidatorOptions } from 'class-validator';
import { fromPairs } from 'lodash';
import { singular } from 'pluralize';
import { DataSource, EntityManager, ObjectLiteral } from 'typeorm';
import { ColumnMetadataArgs } from 'typeorm/metadata-args/ColumnMetadataArgs';
import { RelationMetadata } from 'typeorm/metadata/RelationMetadata';
import { RelationMetadataArgs } from 'typeorm/metadata-args/RelationMetadataArgs';
import { ValidatedType } from '.';
import { cloneMetadata } from '../internal-utils/cloneMetadata';
import { assert, assertEqual } from '../lib/assert';
import {
  getPrimaryColumns,
  getTable,
  toColumnRoutePath,
} from '../lib/columnUtils';
import { IManyToManyRelationController } from './IManyToManyRelationController';
import { RequestUser } from './RequestUser';
import { isAlreadyLinked, isInOrganization } from './linkedRecords';
import { ApiParams } from './createEntityController';
import { FollowsAccessRule } from './decorators/FollowsAccessRule.decorator';
import {
  RenameClass,
  getNamedEntityClassName,
} from './decorators/RenameClass.decorator';
import { entityServiceQueryBuilder } from './entityServiceQueryBuilder';
import { findRelationMetadataArgs } from './findRelationMetadataArgs';
import { getPolicyFromStatements } from './getPolicyFromStatements';
import { Roles } from './roles';

export function createManyToManyController<T>(
  ReferenceEntity: Type<T>,
  referenceToOtherRelationPropertyName: string,
  options: { validatorOptions: ValidatorOptions }
): { controller: Type<unknown>; manyEntity: Type<unknown> } {
  const manyToManyRelation = findRelationMetadataArgs(
    ReferenceEntity,
    referenceToOtherRelationPropertyName
  );

  assertEqual(manyToManyRelation.relationType, 'many-to-many');

  const OtherEntity =
    getRelatedTypeFromRelationMetadataArgs(manyToManyRelation);

  const referenceEntityPrimaryColumns = getPrimaryColumns(ReferenceEntity).map(
    (col) => ({
      referenceTableColumn: col.propertyName,
      joinTableColumn: camelCase(
        `${getTable(ReferenceEntity)?.name ?? ReferenceEntity.name}_${
          col.propertyName
        }`
      ),
    })
  );
  const otherEntityPrimaryColumns = getPrimaryColumns(OtherEntity).map(
    (col) => ({
      otherTableColumn: col.propertyName,
      joinTableColumn: camelCase(
        `${getTable(OtherEntity)?.name ?? OtherEntity.name}_${col.propertyName}`
      ),
    })
  );

  const referenceSidePathParams = toColumnRoutePath(
    referenceEntityPrimaryColumns.map((c) => c.joinTableColumn)
  );

  const otherSidePathParams = toColumnRoutePath(
    otherEntityPrimaryColumns.map((c) => c.joinTableColumn)
  );

  const referenceSideColumnParams: ApiParamOptions[] =
    referenceEntityPrimaryColumns.map((col) => ({
      name: col.joinTableColumn,
      required: true,
    }));

  const otherSideColumnParams: ApiParamOptions[] =
    otherEntityPrimaryColumns.map((col) => ({
      name: col.joinTableColumn,
      required: true,
    }));

  const bothSideColumnParams = [
    ...referenceSideColumnParams,
    ...otherSideColumnParams,
  ];

  const relationEntityName = `${ReferenceEntity.name}${OtherEntity.name}`;

  /** The keys in the address, by the names of the join table's columns. */
  type RelationParams = Record<string, string>;

  @RenameClass(relationEntityName)
  @ApiBearerAuth()
  class EntityRelationController
    implements IManyToManyRelationController<unknown>
  {
    joinTableName: string;

    constructor(
      private dataSource: DataSource,
      private entityManager: EntityManager
    ) {
      this.joinTableName = dataSource.namingStrategy.joinTableName(
        getTable(ReferenceEntity)!.name!,
        getTable(OtherEntity)!.name!,
        referenceToOtherRelationPropertyName,
        ''
      );
    }

    /**
     * Linking and unlinking both change the reference record, so its own rule
     * has to allow that, and both records have to be this organization's.
     */
    private async checkPermissions(
      params: Record<string, unknown>,
      user: RequestUser['user'],
      { linking }: { linking: boolean }
    ) {
      assert(user, UnauthorizedException);
      const { organization } = user;
      const { manager } = this.dataSource;

      const reference = await entityServiceQueryBuilder(
        ReferenceEntity as Type<ObjectLiteral>,
        manager,
        {
          where: fromPairs(
            referenceEntityPrimaryColumns.map((col) => [
              col.referenceTableColumn,
              params[col.joinTableColumn],
            ])
          ),
          loadEagerRelations: false,
        },
        {
          organization,
          user,
          policy: getPolicyFromStatements<ObjectLiteral>({
            entityType: ReferenceEntity as Type<ObjectLiteral>,
            action: 'update',
            organization,
            user,
          }),
          aclAccessLevels: Roles.fromMiniumLevel('writer'),
        }
      ).getOne();
      assert(reference, NotFoundException, 'Not Found');

      if (linking) {
        const other = await isInOrganization(
          fromPairs(
            otherEntityPrimaryColumns.map((col) => [
              col.otherTableColumn,
              params[col.joinTableColumn],
            ])
          ),
          this.dataSource.getMetadata(OtherEntity),
          { manager, organization }
        );
        assert(other, NotFoundException, 'Not Found');
      }
    }

    private async isLinked(params: RelationParams) {
      const metadata = this.dataSource.getMetadata(ReferenceEntity);
      const [reference, other] = [
        referenceEntityPrimaryColumns.map((col) => [
          col.referenceTableColumn,
          params[col.joinTableColumn],
        ]),
        otherEntityPrimaryColumns.map((col) => [
          col.otherTableColumn,
          params[col.joinTableColumn],
        ]),
      ].map((key) => fromPairs(key));
      return await isAlreadyLinked(
        other,
        metadata.findRelationWithPropertyPath(
          referenceToOtherRelationPropertyName
        ) as RelationMetadata,
        { manager: this.dataSource.manager },
        reference
      );
    }

    @FollowsAccessRule(ReferenceEntity, 'update')
    @Post(
      `${referenceSidePathParams}/${referenceToOtherRelationPropertyName}/${otherSidePathParams}`
    )
    @ApiCreatedResponse({
      type: OtherEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('create'),
    })
    async create(
      @Param() params: RelationParams,
      @Request() { user }: RequestUser
    ) {
      await this.checkPermissions(params, user, { linking: true });
      if (await this.isLinked(params)) {
        return;
      }
      await this.dataSource
        .createQueryBuilder(ReferenceEntity, 'ref')
        .relation(referenceToOtherRelationPropertyName)
        .of(
          fromPairs(
            referenceEntityPrimaryColumns.map((col) => [
              col.referenceTableColumn,
              params[col.joinTableColumn],
            ])
          )
        )
        .add(
          fromPairs(
            otherEntityPrimaryColumns.map((col) => [
              col.otherTableColumn,
              params[col.joinTableColumn],
            ])
          )
        );
    }

    @FollowsAccessRule(ReferenceEntity, 'update')
    @Delete(
      `${referenceSidePathParams}/${referenceToOtherRelationPropertyName}/${otherSidePathParams}`
    )
    @ApiOkResponse({
      type: OtherEntity,
    })
    @ApiParams(bothSideColumnParams)
    @ApiOperation({
      operationId: formatOperationId('remove'),
    })
    async remove(
      @Param() params: RelationParams,
      @Request() { user }: RequestUser
    ) {
      await this.checkPermissions(params, user, { linking: false });

      await this.dataSource
        .createQueryBuilder(ReferenceEntity, 'ref')
        .relation(referenceToOtherRelationPropertyName)
        .of(
          fromPairs(
            referenceEntityPrimaryColumns.map((col) => [
              col.referenceTableColumn,
              params[col.joinTableColumn],
            ])
          )
        )
        .remove(
          fromPairs(
            otherEntityPrimaryColumns.map((col) => [
              col.otherTableColumn,
              params[col.joinTableColumn],
            ])
          )
        );
    }
  }

  cloneMetadata(ReferenceEntity, EntityRelationController);

  function formatOperationId(method: string) {
    const methodKey = camelCase(
      `${method} ${singular(
        sentenceCase(referenceToOtherRelationPropertyName)
      )}`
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
    manyEntity: OtherEntity,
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
