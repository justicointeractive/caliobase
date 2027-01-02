import {
  Body,
  CanActivate,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  Patch,
  Post,
  Query,
  Request,
  Response,
  Type,
  UnauthorizedException,
  UseGuards,
  UsePipes,
  applyDecorators,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { Type as TransformType } from 'class-transformer';
import {
  Allow,
  IsObject,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { RequestUser } from '../entity-module/RequestUser';
import { assert } from '../lib/assert';
import { CaliobaseConfig, getOrigin } from '../config/config';
import { accountRequestPipe } from '../lib/accountRequestPipe';
import { getEntityDtos } from '../lib/getEntityDtos';
import { CaliobaseAuthProfileEntities } from './auth.module';
import { AuthService, CreateUserRequest } from './auth.service';
import { Public } from './decorators/public.decorator';
import { requireText } from '../lib/requireText';
import { AnyAccount, AnyCaliobaseToken } from './decorators/route-access';
import { AbstractOrganizationProfile } from './entities/abstract-organization-profile.entity';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { Member } from './entities/member.entity';
import { User, User as UserEntity } from './entities/user.entity';
import { JwtSignerService } from './jwt-signer.service';
import { CaliobaseRequestUser } from './jwt.strategy';
import { OrganizationService } from './organization.service';
import {
  SocialProfile,
  SocialProvider,
  SocialValidation,
} from './social-provider';
import { socialReturnPage } from './social-provider/socialReturnPage';

/** The part of a response that Express and Fastify share. */
type HeaderResponse = { header(name: string, value: string): unknown };

class CreatePasswordResetTokenBody {
  @IsString()
  @MinLength(1)
  @ApiProperty()
  email!: string;
}

export class ResetWithTokenBody {
  @IsString()
  @ApiProperty()
  @MinLength(1)
  password!: string;

  // checked by the route, because a missing one is as good as a wrong one
  @Allow()
  @ApiProperty()
  token!: string;
}

class UserLoginBody {
  @IsString()
  @MinLength(1)
  @ApiProperty()
  email!: string;

  @IsString()
  @MinLength(1)
  @ApiProperty()
  password!: string;
}

@Injectable()
class OneTimeCodesGuard implements CanActivate {
  constructor(private config: CaliobaseConfig) {}

  canActivate() {
    if (this.config.allowOneTimeCodes === false) {
      throw new ForbiddenException('one-time codes are turned off');
    }
    return true;
  }
}

class OtpRequest {
  @IsString()
  @MinLength(1)
  @ApiProperty()
  email!: string;
}

class UserLoginWithOtpBody {
  @IsString()
  @MinLength(1)
  @ApiProperty()
  email!: string;

  @IsString()
  @MinLength(1)
  @ApiProperty()
  otp!: string;
}

export class AccessTokenResponse {
  @ApiProperty()
  accessToken!: string;
}

export type AccessTokenUserResponse<
  TUserProfile extends AbstractUserProfile = AbstractUserProfile
> = AccessTokenResponse & {
  user: User<TUserProfile>;
};

export abstract class AbstractAuthController<
  TUserProfile extends AbstractUserProfile = AbstractUserProfile
> {
  abstract userExistsWithEmail(email: string): Promise<boolean>;
  abstract createUserWithPassword(userDetails: {
    email: string;
    password: string;
    profile: Omit<TUserProfile, 'user' | 'userId'> | null;
  }): Promise<AccessTokenUserResponse>;
  abstract createUserWithoutPassword(userDetails: {
    email: string;
    profile: Omit<TUserProfile, 'user' | 'userId'> | null;
  }): Promise<AccessTokenUserResponse>;
  abstract emailResetToken(body: CreatePasswordResetTokenBody): Promise<{
    success: boolean;
  }>;
  abstract resetWithToken(body: ResetWithTokenBody): Promise<{
    success: boolean;
  }>;
  abstract loginUser(body: UserLoginBody): Promise<AccessTokenUserResponse>;
  abstract loginUserWithOtp(
    body: UserLoginWithOtpBody
  ): Promise<AccessTokenUserResponse>;
  abstract sendOtpByEmail(request: OtpRequest): Promise<void>;
  abstract getMe(user: RequestUser): Promise<CaliobaseRequestUser>;
}

export function createAuthController<
  TUserProfile extends AbstractUserProfile,
  TOrganization extends AbstractOrganizationProfile
>({
  profileEntities: { UserProfile },
  socialProviders,
}: {
  profileEntities: CaliobaseAuthProfileEntities<TUserProfile, TOrganization>;
  socialProviders: SocialProvider[];
}): Type<AbstractAuthController> & {
  CreateUserRequest: Type<CreateUserRequest>;
} {
  // #region Supporting Classes
  // checked as an update, because a name can be left out of a sign-up
  const {
    CreateEntityDto: CreateUserProfileEntityDto,
    UpdateEntityDto: CheckedUserProfileDto,
  } = UserProfile
    ? getEntityDtos(UserProfile)
    : { CreateEntityDto: null, UpdateEntityDto: null };

  class SocialRequestBody {
    @IsString()
    @MinLength(1)
    @ApiProperty({
      type: String,
      // an enum without values would be described as a number
      ...(socialProviders.length > 0 && {
        enum: socialProviders.map((p) => p.name),
        enumName: 'SocialProviderName',
      }),
    })
    provider!: string;
  }

  class SocialValidateBody
    extends SocialRequestBody
    implements SocialValidation
  {
    @IsOptional()
    @IsString()
    @ApiPropertyOptional()
    idToken?: string;

    @IsOptional()
    @IsString()
    @ApiPropertyOptional()
    accessToken?: string;

    @IsOptional()
    @IsString()
    @ApiPropertyOptional()
    nonce?: string;
  }

  class UserWithoutPasswordSignupBody {
    @IsString()
    @MinLength(1)
    @ApiProperty()
    email!: string;

    profile!: Omit<TUserProfile, 'user' | 'userId'> | null;
  }

  Reflect.decorate(
    [
      ApiProperty({ type: CreateUserProfileEntityDto ?? Object }),
      IsOptional(),
      IsObject(),
      ValidateNested(),
      TransformType(() => CheckedUserProfileDto ?? Object),
    ],
    UserWithoutPasswordSignupBody.prototype,
    'profile'
  );

  class UserSignupBody extends UserWithoutPasswordSignupBody {
    @IsString()
    @MinLength(1)
    @ApiProperty()
    password!: string;
  }

  class User extends UserEntity {}

  Reflect.decorate(
    [ApiProperty({ type: UserProfile ?? Object })],
    User.prototype,
    'profile'
  );

  class AuthenticationResponse extends AccessTokenResponse {
    @ApiProperty()
    user!: User;
  }

  class SocialAuthenticationResponse extends AuthenticationResponse {
    @ApiProperty()
    socialProfile!: SocialProfile;

    @ApiProperty()
    providerTokenClaims!: Record<string, unknown>;
  }

  class SocialAuthUrlResponse {
    @ApiProperty()
    authUrl!: string;

    @ApiProperty()
    nonce!: string;
  }

  class UpdatePasswordBody {
    @IsString()
    @MinLength(1)
    @ApiProperty()
    currentPassword!: string;

    @IsString()
    @MinLength(1)
    @ApiProperty()
    newPassword!: string;
  }

  class UpdatePasswordResponse {
    @ApiProperty()
    success!: boolean;
  }
  // #endregion

  const SocialSignIn = () =>
    applyDecorators(
      Public(),
      UseGuards({
        canActivate() {
          if (socialProviders.length === 0) {
            throw new ForbiddenException('social sign-in is turned off');
          }
          return true;
        },
      })
    );

  @ApiTags('auth')
  @Controller('auth')
  @ApiBearerAuth()
  @UsePipes(accountRequestPipe)
  class AuthController extends AbstractAuthController {
    static CreateUserRequest = UserSignupBody;

    constructor(
      private authService: AuthService,
      private jwtSigner: JwtSignerService,
      private orgService: OrganizationService,
      private config: CaliobaseConfig
    ) {
      super();
    }

    @SocialSignIn()
    @Post('social/authUrl')
    @ApiBody({ type: SocialRequestBody })
    @ApiCreatedResponse({ type: SocialAuthUrlResponse })
    async socialAuthUrl(
      @Body() body: SocialRequestBody,
      @Request() request: { headers: { origin?: string } }
    ): Promise<SocialAuthUrlResponse> {
      const result = await this.authService.getSocialAuthUrl(body);

      // The page below only answers sites it trusts. Say so now, because there
      // the person would be left with a window that never closes. An app that
      // isn't a web page sends no origin.
      const { origin } = request.headers;
      const returnsTo = new URL(result.authUrl).searchParams.get(
        'redirect_uri'
      );
      if (
        origin != null &&
        origin !== getOrigin(returnsTo) &&
        !this.config.getTrustedOrigins().includes(origin)
      ) {
        throw new ForbiddenException(
          `'${origin}' is not allowed to sign people in here. Whoever runs it ` +
            `can add it to socialSignInOrigins in the Caliobase configuration.`
        );
      }

      return result;
    }

    @SocialSignIn()
    @Get('social/authUrl/return')
    @ApiOkResponse()
    @Header('Content-Type', 'text/html')
    async socialAuthUrlReturn(
      @Response({ passthrough: true }) response: HeaderResponse
    ): Promise<string> {
      return this.sendReturnPage(response, null);
    }

    @SocialSignIn()
    @Post('social/authUrl/return')
    @ApiOkResponse()
    @Header('Content-Type', 'text/html')
    async socialAuthUrlReturnPost(
      @Body() body: unknown,
      @Response({ passthrough: true }) response: HeaderResponse
    ): Promise<string> {
      return this.sendReturnPage(response, body ?? {});
    }

    private sendReturnPage(response: HeaderResponse, result: unknown) {
      const { html, headers } = socialReturnPage({
        result,
        origins: this.config.getTrustedOrigins(),
      });
      for (const [name, value] of Object.entries(headers)) {
        response.header(name, value);
      }
      return html;
    }

    @SocialSignIn()
    @Post('social/validate')
    @ApiBody({ type: SocialValidateBody })
    @ApiCreatedResponse({ type: SocialAuthenticationResponse })
    async socialValidate(
      @Body() body: SocialValidateBody
    ): Promise<SocialAuthenticationResponse> {
      const { user, validationResult } = await this.authService.validateSocial(
        body
      );

      return {
        ...validationResult,
        user,
        accessToken: await this.jwtSigner.sign({
          userId: user.id,
        }),
      };
    }

    @Public()
    @Post('user/create')
    @ApiBody({ type: UserSignupBody })
    @ApiCreatedResponse({ type: AuthenticationResponse })
    async createUserWithPassword(
      @Body()
      body: UserSignupBody
    ): Promise<AuthenticationResponse> {
      const user = await this.authService.createUserWithPassword(body);

      return {
        user,
        accessToken: await this.jwtSigner.sign({
          userId: user.id,
        }),
      };
    }

    @Public()
    @Get('user/existsWithEmail')
    @ApiQuery({ name: 'email', type: String })
    @ApiOkResponse({ type: Boolean })
    async userExistsWithEmail(@Query('email') email: string): Promise<boolean> {
      return await this.authService.userExistsWithEmail(email);
    }

    @Public()
    @Post('user/createWithoutPassword')
    @ApiBody({ type: UserWithoutPasswordSignupBody })
    @ApiCreatedResponse({ type: AuthenticationResponse })
    async createUserWithoutPassword(
      @Body()
      body: UserWithoutPasswordSignupBody
    ): Promise<AuthenticationResponse> {
      const user = await this.authService.createUserWithoutPassword(body);

      return {
        user,
        accessToken: await this.jwtSigner.sign({
          userId: user.id,
        }),
      };
    }

    @Public()
    @Post('user/login')
    @ApiBody({ type: UserLoginBody })
    @ApiCreatedResponse({ type: AuthenticationResponse })
    async loginUser(
      @Body()
      body: UserLoginBody
    ): Promise<AuthenticationResponse> {
      const user = await this.authService.validatePassword(body);

      return {
        user,
        accessToken: await this.jwtSigner.sign({
          userId: user.id,
        }),
      };
    }

    @Public()
    @UseGuards(OneTimeCodesGuard)
    @Post('user/sendOtpByEmail')
    @ApiBody({ type: OtpRequest })
    @ApiOkResponse()
    async sendOtpByEmail(@Body() body: OtpRequest) {
      await this.authService.sendOtpByEmail(body.email);
    }

    @Public()
    @UseGuards(OneTimeCodesGuard)
    @Post('user/loginWithOtp')
    @ApiBody({ type: UserLoginWithOtpBody })
    @ApiCreatedResponse({ type: AuthenticationResponse })
    async loginUserWithOtp(
      @Body()
      body: UserLoginWithOtpBody
    ): Promise<AuthenticationResponse> {
      const user = await this.authService.validateOtp(body);

      return {
        user,
        accessToken: await this.jwtSigner.sign({
          userId: user.id,
        }),
      };
    }

    @AnyCaliobaseToken()
    @Get('me')
    @ApiCreatedResponse({ type: CaliobaseRequestUser })
    async getMe(
      @Request() { user }: RequestUser
    ): Promise<CaliobaseRequestUser> {
      assert(user);
      return user;
    }

    @AnyAccount()
    @Delete('me')
    @ApiNoContentResponse()
    async deleteMe(@Request() request: RequestUser) {
      const user = request.user?.user;
      assert(user);
      await this.authService.deleteUser(user);
    }

    @AnyAccount()
    @Patch('me/password')
    @ApiOkResponse({ type: UpdatePasswordResponse })
    async updatePassword(
      @Body() body: UpdatePasswordBody,
      @Request() { user }: RequestUser
    ): Promise<UpdatePasswordResponse> {
      const userId = user?.user?.id;
      assert(userId);
      await this.authService.setUserPassword(userId, body);
      return { success: true };
    }

    @AnyAccount()
    @Get('me/memberships')
    @ApiOkResponse({ type: [Member] })
    async listUserMemberships(@Request() request: RequestUser) {
      const userId = request.user?.user?.id;
      assert(userId, UnauthorizedException);
      return await this.orgService.findUserMemberships(userId);
    }

    @Public()
    @Post('user/password/emailResetToken')
    @ApiBody({ type: CreatePasswordResetTokenBody })
    @ApiOkResponse()
    async emailResetToken(@Body() body: CreatePasswordResetTokenBody) {
      await this.authService.createAndEmailPasswordResetLink(body.email);

      return {
        success: true,
      };
    }

    @Public()
    @Post('user/password/resetWithToken')
    @ApiBody({ type: ResetWithTokenBody })
    @ApiOkResponse()
    async resetWithToken(@Body() body: ResetWithTokenBody) {
      requireText(body.token, 'token', UnauthorizedException);
      await this.authService.setPasswordWithResetToken(
        body.token,
        body.password
      );

      return {
        success: true,
      };
    }
  }

  return AuthController;
}
