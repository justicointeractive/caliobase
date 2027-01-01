import { Module, Type } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { nonNull } from 'circumspect';
import { ValidatorOptions } from 'class-validator';
import { uniqBy } from 'lodash';
import { ObjectLiteral } from 'typeorm';
import { defaultValidatorOptions } from '../defaultValidatorOptions';
import { createEntityModule, getExposedTypes } from './createEntityModule';
import { assertHasAccessRule } from './getPolicyFromStatements';

export type CaliobaseEntitiesModuleOptions = {
  controllerEntities: Type<unknown>[];
  otherEntities: Type<unknown>[];
  validatorOptions?: ValidatorOptions;
  profileEntities: {
    OrganizationProfile: Type<unknown> | null;
    UserProfile: Type<unknown> | null;
  };
};

@Module({})
export class CaliobaseEntitiesModule {
  static async forRootAsync({
    controllerEntities,
    otherEntities,
    validatorOptions,
    profileEntities,
  }: CaliobaseEntitiesModuleOptions) {
    const recordTypes = [
      ...controllerEntities,
      profileEntities.OrganizationProfile,
      profileEntities.UserProfile,
    ].filter(nonNull);

    // name every type that needs a rule at once, instead of one for each start
    assertHasAccessRule(
      ...uniqBy(recordTypes.flatMap(getExposedTypes), 'entityType')
    );

    return {
      module: CaliobaseEntitiesModule,
      imports: [
        TypeOrmModule.forFeature([...otherEntities]),
        ...recordTypes.map((entity) =>
          createEntityModule(entity as Type<ObjectLiteral>, {
            ...defaultValidatorOptions,
            ...validatorOptions,
          })
        ),
      ],
    };
  }
}
