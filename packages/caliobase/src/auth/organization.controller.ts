import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Request,
  Type,
  UnauthorizedException,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type as TransformType } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { RequestUser } from '../entity-module/RequestUser';
import { AllRoles, Role } from '../entity-module/roles';
import { assert } from '../lib/assert';
import { accountRequestPipe } from '../lib/accountRequestPipe';
import { getEntityDtos } from '../lib/getEntityDtos';
import { AccessTokenResponse } from './auth.controller';
import { CaliobaseAuthProfileEntities } from './auth.module';
import { CaliobaseConfig } from '../config/config';
import { Public } from './decorators/public.decorator';
import { RequireRoleOrHigher } from './decorators/role.decorator';
import { AnyAccount, assertNotMachine } from './decorators/route-access';
import { AbstractOrganizationProfile } from './entities/abstract-organization-profile.entity';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { MemberInvitationToken } from './entities/member-invitation-token.entity';
import { Member } from './entities/member.entity';
import { Organization as OrganizationEntity } from './entities/organization.entity';
import {
  CreateOrganizationRequest,
  OrganizationService,
} from './organization.service';

class CreateInvitationRequest {
  @ApiProperty()
  @IsArray()
  @IsIn(AllRoles, { each: true })
  roles!: Role[];
}

class OrganizationTokenRequest {
  @IsOptional()
  @IsBoolean()
  @ApiPropertyOptional()
  joinAsGuestIfNotMember?: boolean;
}

export abstract class AbstractOrganizationController {}

export function createOrganizationController<
  TUser extends AbstractUserProfile,
  TOrganization extends AbstractOrganizationProfile
>({
  profileEntities: { OrganizationProfile },
}: {
  profileEntities: CaliobaseAuthProfileEntities<TUser, TOrganization>;
}): Type<AbstractOrganizationController> & {
  CreateOrganizationRequest: Type<CreateOrganizationRequest>;
} {
  // #region Supporting Classes
  // checked as an update, because a name can be left out of a sign-up
  const {
    CreateEntityDto: CreateOrganizationProfileEntityDto,
    UpdateEntityDto: CheckedOrganizationProfileDto,
  } = OrganizationProfile
    ? getEntityDtos(OrganizationProfile)
    : { CreateEntityDto: null, UpdateEntityDto: null };

  class ConcreteCreateOrganizationRequest {
    profile!: AbstractOrganizationProfile | null;
  }

  Reflect.decorate(
    [
      ApiProperty({
        type: CreateOrganizationProfileEntityDto ?? Object,
      }),
      IsOptional(),
      IsObject(),
      ValidateNested(),
      TransformType(() => CheckedOrganizationProfileDto ?? Object),
    ],
    ConcreteCreateOrganizationRequest.prototype,
    'profile'
  );

  class Organization extends OrganizationEntity {}

  Reflect.decorate(
    [ApiProperty({ type: OrganizationProfile ?? Object })],
    Organization.prototype,
    'profile'
  );

  // #endregion
  @ApiTags('organization')
  @Controller('organization')
  @ApiBearerAuth()
  @UsePipes(accountRequestPipe)
  class OrganizationController extends AbstractOrganizationController {
    static CreateOrganizationRequest = ConcreteCreateOrganizationRequest;

    constructor(
      private orgService: OrganizationService,
      private config: CaliobaseConfig
    ) {
      super();
    }

    @AnyAccount()
    @Post()
    @ApiCreatedResponse({ type: Organization })
    @ApiBody({ type: ConcreteCreateOrganizationRequest })
    async create(
      @Body() body: ConcreteCreateOrganizationRequest,
      @Request() request: RequestUser
    ) {
      const userId = request.user?.user?.id;
      assert(userId, UnauthorizedException);
      assert(
        this.config.allowCreateOwnOrganizations,
        ForbiddenException,
        'creating organizations is turned off'
      );
      return await this.orgService.createOrganization(userId, {
        profile: body.profile,
      });
    }

    @Public()
    @Post('token')
    @ApiCreatedResponse({ type: AccessTokenResponse })
    @ApiBody({ type: OrganizationTokenRequest, required: false })
    async getRootOrganizationToken(
      @Request() request: RequestUser,
      @Body() body?: OrganizationTokenRequest
    ): Promise<AccessTokenResponse> {
      return this.getOrganizationToken(Organization.RootId, request, body);
    }

    @Public()
    @Post(':id/token')
    @ApiCreatedResponse({ type: AccessTokenResponse })
    @ApiBody({ type: OrganizationTokenRequest, required: false })
    async getOrganizationToken(
      @Param('id') organizationId: string,
      @Request() request: RequestUser,
      @Body() body?: OrganizationTokenRequest
    ): Promise<AccessTokenResponse> {
      assertNotMachine(request.user);
      const userId = request.user?.user?.id;

      const accessToken =
        userId != null
          ? await this.orgService.createMemberAccessToken(
              userId,
              organizationId,
              body
            )
          : await this.orgService.createGuestAccessToken(organizationId);

      return {
        accessToken,
      };
    }

    @Post('invitation')
    @ApiCreatedResponse({ type: MemberInvitationToken })
    @ApiBody({ type: CreateInvitationRequest })
    async createInvitation(
      @Body() createInvitationRequest: CreateInvitationRequest,
      @Request() request: RequestUser
    ): Promise<MemberInvitationToken> {
      const member = request.user?.member;
      assert(member, UnauthorizedException);
      assertNotMachine(request.user);
      const invite = await this.orgService.createInvitation(
        member,
        createInvitationRequest.roles
      );
      return invite;
    }

    @Public()
    @Get('invitation/:token')
    @ApiOkResponse({ type: MemberInvitationToken })
    async getInvitation(
      @Param('token') token: string
    ): Promise<MemberInvitationToken | null> {
      const invite = await this.orgService.getInvitation(token);
      return invite;
    }

    @AnyAccount()
    @Post('invitation/:token/claim')
    @ApiCreatedResponse({ type: Member })
    async claimInvitation(
      @Param('token') token: string,
      @Request() request: RequestUser
    ): Promise<Member | null> {
      const userId = request.user?.user?.id;
      assert(userId, UnauthorizedException);
      const member = await this.orgService.claimInvitation(userId, token);
      return member;
    }

    @Get('member')
    @ApiOkResponse({ type: [Member] })
    @RequireRoleOrHigher('manager')
    async listMembers(@Request() request: RequestUser) {
      const orgId = request.user?.organization?.id;
      assert(orgId, UnauthorizedException);
      return await this.orgService.findOrganizationMembers(orgId);
    }

    @Get('member/:userId')
    @ApiOkResponse({ type: Member })
    @RequireRoleOrHigher('manager')
    async getMember(
      @Param('userId') targetUserId: string,
      @Request() request: RequestUser
    ): Promise<Member | null> {
      const actingMember = request.user?.member;
      assert(actingMember, UnauthorizedException);
      const targetMember = await this.orgService.getMember(
        targetUserId,
        actingMember.organizationId
      );
      return targetMember;
    }

    @Patch('member/:userId')
    @ApiOkResponse({ type: Member })
    @ApiBody({ type: CreateInvitationRequest })
    @RequireRoleOrHigher('manager')
    async updateMember(
      @Param('userId') targetUserId: string,
      @Request() request: RequestUser,
      @Body() updateRequest: CreateInvitationRequest
    ): Promise<Member | null> {
      const actingMember = request.user?.member;
      assert(actingMember, UnauthorizedException);
      assertNotMachine(request.user);
      const targetMember = await this.orgService.getMember(
        targetUserId,
        actingMember.organizationId
      );
      assert(targetMember, NotFoundException);
      return await this.orgService.updateMember(
        actingMember,
        targetMember,
        updateRequest
      );
    }

    @Delete('member/:userId')
    @ApiOkResponse({ type: Member })
    @RequireRoleOrHigher('manager')
    async removeMember(
      @Param('userId') targetUserId: string,
      @Request() request: RequestUser
    ): Promise<Member | null> {
      const actingMember = request.user?.member;
      assert(actingMember, UnauthorizedException);
      const targetMember = await this.orgService.getMember(
        targetUserId,
        actingMember.organizationId
      );
      assert(targetMember, NotFoundException);
      return await this.orgService.removeMember(actingMember, targetMember);
    }
  }

  return OrganizationController;
}
