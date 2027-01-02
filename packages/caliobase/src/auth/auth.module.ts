import { DynamicModule, Module, Type } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, ModulesContainer, Reflector } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { nonNull } from 'circumspect';
import { decorateWithProfileType } from '../lib/decorateWithProfileType';
import { pemKeyMaybeFromBase64 } from '../lib/pemKeyMaybeFromBase64';
import {
  AbstractAuthController,
  createAuthController,
} from './auth.controller';
import {
  AuthRateLimitOptions,
  AuthRateLimitOptionsToken,
  AuthRateLimitService,
} from './auth-rate-limit.service';
import { AuthService, CreateUserRequest } from './auth.service';
import { AbstractOrganizationProfile } from './entities/abstract-organization-profile.entity';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { MemberInvitationToken } from './entities/member-invitation-token.entity';
import { MachineAccessToken } from './entities/machine-access-token.entity';
import { Member } from './entities/member.entity';
import { Organization } from './entities/organization.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserOtp } from './entities/user-otp.entity';
import { UserPassword } from './entities/user-password.entity';
import { UserSocialLogin } from './entities/user-social-login.entity';
import { User } from './entities/user.entity';
import { GatewayGuard, guardGateways } from './guards/guardGateways';
import { JwtAuthGuard } from './guards/jwt.guard';
import { JwtSignerService } from './jwt-signer.service';
import { JwtStrategy } from './jwt.strategy';
import { MachineAuthController } from './machine-auth.controller';
import { MachineAuthService } from './machine-auth.service';
import { MachineOidcIssuer, MachineOidcIssuersToken } from './machine-oidc';
import {
  AbstractOrganizationController,
  createOrganizationController,
} from './organization.controller';
import {
  CreateOrganizationRequest,
  OrganizationService,
} from './organization.service';
import {
  AbstractProfileService,
  createProfilesService,
} from './profiles.service';
import { createRootController } from './root.controller';
import {
  DefaultSocialProviders,
  SocialProfile,
  SocialProvider,
  SocialProvidersToken,
} from './social-provider';

export type CaliobaseAuthProfileEntities<
  TUser extends AbstractUserProfile,
  TOrganization extends AbstractOrganizationProfile
> = {
  UserProfile: Type<TUser> | null;
  OrganizationProfile: Type<TOrganization> | null;

  socialProfileToUserProfile:
    | ((socialProfile: SocialProfile) => Omit<TUser, keyof AbstractUserProfile>)
    | null;
};

export type CaliobaseAuthCreateProfileRequests<
  TUser extends CreateUserRequest,
  TOrganization extends CreateOrganizationRequest
> = {
  CreateUserProfile: Type<TUser>;
  CreateOrganizationProfile: Type<TOrganization>;
};

export type CaliobaseAuthModuleOptions<
  TUser extends AbstractUserProfile,
  TOrganization extends AbstractOrganizationProfile
> = {
  socialProviders?: SocialProvider[];
  machineOidcIssuers?: MachineOidcIssuer[];
  authRateLimit?: AuthRateLimitOptions;
  profileEntities: CaliobaseAuthProfileEntities<TUser, TOrganization>;
};

@Module({})
export class CaliobaseAuthModule {
  static async forRootAsync<
    TUser extends AbstractUserProfile,
    TOrganization extends AbstractOrganizationProfile
  >({
    socialProviders = DefaultSocialProviders,
    machineOidcIssuers = [],
    authRateLimit,
    profileEntities,
  }: CaliobaseAuthModuleOptions<TUser, TOrganization>): Promise<DynamicModule> {
    const builtInEntities = [
      Member,
      Organization,
      UserPassword,
      UserOtp,
      UserSocialLogin,
      User,
      PasswordResetToken,
      MemberInvitationToken,
      MachineAccessToken,
    ];

    for (const socialProvider of socialProviders) {
      await socialProvider.init?.();
    }

    decorateWithProfileType({
      Entity: User,
      ProfileEntity: profileEntities.UserProfile,
      profileToEntityProperty: 'user',
      entityToProfileProperty: 'profile',
    });

    decorateWithProfileType({
      Entity: Organization,
      ProfileEntity: profileEntities.OrganizationProfile,
      profileToEntityProperty: 'organization',
      entityToProfileProperty: 'profile',
    });

    const authController = createAuthController({
      socialProviders,
      profileEntities,
    });
    const organizationController = createOrganizationController({
      profileEntities,
    });
    const profilesService = createProfilesService(profileEntities);

    const createProfileRequests: CaliobaseAuthCreateProfileRequests<
      CreateUserRequest,
      CreateOrganizationRequest
    > = {
      CreateUserProfile: authController.CreateUserRequest,
      CreateOrganizationProfile:
        organizationController.CreateOrganizationRequest,
    };

    const rootController = createRootController({
      createProfileRequests,
      socialProviders,
    });

    return {
      module: CaliobaseAuthModule,
      global: true,
      imports: [
        TypeOrmModule.forFeature(
          [
            ...builtInEntities,
            profileEntities.UserProfile,
            profileEntities.OrganizationProfile,
          ].filter(nonNull)
        ),
        ConfigModule,
        JwtModule.registerAsync({
          imports: [ConfigModule],
          inject: [ConfigService],
          useFactory: async (config: ConfigService) => {
            const privateKeyBase64 = config.get<string>('JWT_PRIVATE_KEY');
            if (privateKeyBase64 == null) {
              throw new Error('could not get private key');
            }
            const privateKey = pemKeyMaybeFromBase64(privateKeyBase64);

            return {
              privateKey,
              signOptions: {
                algorithm: 'RS256',
              },
            };
          },
        }),
      ],
      providers: [
        JwtStrategy,
        JwtSignerService,
        AuthRateLimitService,
        {
          provide: AuthRateLimitOptionsToken,
          useValue: authRateLimit,
        },
        MachineAuthService,
        {
          provide: MachineOidcIssuersToken,
          useValue: machineOidcIssuers,
        },
        AuthService,
        OrganizationService,
        {
          provide: SocialProvidersToken,
          useValue: socialProviders,
        },
        {
          provide: APP_GUARD,
          useClass: JwtAuthGuard,
        },
        {
          provide: GatewayGuard,
          useFactory: guardGateways,
          inject: [ModulesContainer, Reflector],
        },
        { provide: AbstractAuthController, useClass: authController },
        {
          provide: AbstractOrganizationController,
          useClass: organizationController,
        },
        { provide: AbstractProfileService, useClass: profilesService },
      ],
      controllers: [
        authController,
        organizationController,
        rootController,
        MachineAuthController,
      ],
      exports: [AuthService, MachineAuthService],
    };
  }
}
