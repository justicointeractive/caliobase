import { Injectable, Type } from '@nestjs/common';
import { DataSource, DeepPartial, Repository } from 'typeorm';
import { checkLinkedRecords } from '../entity-module/checkLinkedRecords';
import { CaliobaseAuthProfileEntities } from './auth.module';
import { AbstractOrganizationProfile } from './entities/abstract-organization-profile.entity';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { Organization } from './entities/organization.entity';
import { User } from './entities/user.entity';
import { SocialProfile } from './social-provider';

export abstract class AbstractProfileService<
  TUser extends AbstractUserProfile = AbstractUserProfile,
  TOrganization extends AbstractOrganizationProfile = AbstractOrganizationProfile
> {
  abstract createUserProfile(
    user: User,
    profile: DeepPartial<TUser>
  ): Promise<TUser | null>;

  abstract socialProfileToUserProfile:
    | ((socialAuth: SocialProfile) => Omit<TUser, keyof AbstractUserProfile>)
    | null;

  abstract createOrganizationProfile(
    organization: Organization,
    profile: DeepPartial<TOrganization>
  ): Promise<TOrganization | null>;
}

export function createProfilesService<
  TUserProfile extends AbstractUserProfile,
  TOrganizationProfile extends AbstractOrganizationProfile
>({
  UserProfile,
  OrganizationProfile,
  socialProfileToUserProfile,
}: CaliobaseAuthProfileEntities<TUserProfile, TOrganizationProfile>): Type<
  AbstractProfileService<TUserProfile, TOrganizationProfile>
> {
  @Injectable()
  class ProfilesService extends AbstractProfileService<TUserProfile> {
    userProfileRepo: Repository<TUserProfile> | null;
    organizationProfileRepo: Repository<TOrganizationProfile> | null;

    constructor(private dataSource: DataSource) {
      super();
      this.userProfileRepo =
        UserProfile && this.dataSource.getRepository(UserProfile);
      this.organizationProfileRepo =
        OrganizationProfile &&
        this.dataSource.getRepository(OrganizationProfile);
    }

    async createUserProfile(
      user: User,
      profile: DeepPartial<TUserProfile>
    ): Promise<TUserProfile | null> {
      if (this.userProfileRepo == null) {
        return null;
      }
      const created = this.userProfileRepo.create({
        ...profile,
        userId: user.id,
        user,
      }) as TUserProfile;
      await checkLinkedRecords(created, this.userProfileRepo.metadata, {
        manager: this.userProfileRepo.manager,
        user: { user, organization: null, member: null },
        organization: null,
        afterSave: [],
      });
      return await this.userProfileRepo.save(created);
    }

    socialProfileToUserProfile = socialProfileToUserProfile;

    async createOrganizationProfile(
      organization: Organization,
      profile: DeepPartial<TOrganizationProfile>
    ): Promise<TOrganizationProfile | null> {
      if (this.organizationProfileRepo == null) {
        return null;
      }
      const created = this.organizationProfileRepo.create({
        ...profile,
        organizationId: organization.id,
        organization,
      }) as TOrganizationProfile;
      await checkLinkedRecords(created, this.organizationProfileRepo.metadata, {
        manager: this.organizationProfileRepo.manager,
        user: { user: null, organization, member: null },
        organization,
        afterSave: [],
      });
      return await this.organizationProfileRepo.save(created);
    }
  }

  return ProfilesService;
}
