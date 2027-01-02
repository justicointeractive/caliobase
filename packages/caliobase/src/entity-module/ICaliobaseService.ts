import { Type } from '@nestjs/common';
import { DataSource, DeepPartial, FindOptionsWhere } from 'typeorm';
import { CaliobaseRequestUser } from '../auth';
import { CaliobaseFindOptions } from './createFindManyQueryParamClass';
import { IfMatch } from './entityVersion';

export interface ICaliobaseServiceOptions {
  organization: { id: string } | null;
  user: CaliobaseRequestUser;
  /** Refuse a save or delete unless the stored record is at one of these versions. */
  ifMatch?: IfMatch;
}

export interface ICaliobaseService<TEntity, TCreate, TUpdate> {
  create(create: TCreate, options: ICaliobaseServiceOptions): Promise<TEntity>;
  findAll(
    listOptions: CaliobaseFindOptions<TEntity>,
    options: ICaliobaseServiceOptions
  ): Promise<{ items: TEntity[]; total: number }>;
  findOne(
    findOptions: CaliobaseFindOptions<TEntity>,
    options: ICaliobaseServiceOptions
  ): Promise<TEntity | null>;
  upsert(
    conditions: FindOptionsWhere<TEntity>,
    create: TUpdate,
    options: ICaliobaseServiceOptions
  ): Promise<TEntity>;
  update(
    conditions: FindOptionsWhere<TEntity>,
    update: TUpdate,
    options: ICaliobaseServiceOptions
  ): Promise<TEntity[]>;
  remove(
    conditions: FindOptionsWhere<TEntity>,
    options: ICaliobaseServiceOptions
  ): Promise<TEntity[]>;
}

export interface ICaliobaseServiceType<
  TEntity,
  TCreate extends DeepPartial<TEntity>,
  TUpdate extends DeepPartial<TEntity>
> {
  new (dataSource: DataSource): ICaliobaseService<TEntity, TCreate, TUpdate>;
  Entity: Type<TEntity>;
  CreateDto: Type<TCreate>;
  UpdateDto: Type<TUpdate>;
}
