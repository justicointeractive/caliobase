import {
  BadRequestException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { async as cryptoRandomString } from 'crypto-random-string';
import { addHours } from 'date-fns';
import { omit } from 'lodash';
import { DataSource, MoreThanOrEqual } from 'typeorm';
import {
  CaliobaseConfig,
  EmailTransport,
  formatWithToken,
} from '../config/config';
import { forgotPasswordEmail } from '../emails/forgotPasswordEmail';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { EmailLayout } from '../emails/layout';
import { otpEmail } from '../emails/otpEmail';
import { assert } from '../lib/assert';
import { requireEmailAddress } from '../lib/requireEmailAddress';
import { everyValue, requireText } from '../lib/requireText';
import { AbstractUserProfile } from './entities/abstract-user-profile.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserOtpRepository } from './entities/user-otp.entity';
import { UserPasswordRepository } from './entities/user-password.entity';
import { UserSocialLogin } from './entities/user-social-login.entity';
import { User } from './entities/user.entity';
import { OrganizationService } from './organization.service';
import { AbstractProfileService } from './profiles.service';
import {
  SocialProvider,
  SocialProvidersToken,
  SocialRequest,
  SocialValidation,
} from './social-provider/social-provider';
import { UserExistsError } from './user-exists-error';

export type CreateUserRequest = {
  email: string;
  password: string;
  profile: Partial<AbstractUserProfile> | null;
};

@Injectable()
export class AuthService {
  providers: Map<string, SocialProvider>;

  private readonly logger = new Logger('Caliobase');

  private readonly socialLoginRepo =
    this.dataSource.getRepository(UserSocialLogin);
  private readonly userRepo = this.dataSource.getRepository(User);

  private readonly userPasswordRepo = UserPasswordRepository.forDataSource(
    this.dataSource
  );

  private readonly userOtpRepo = UserOtpRepository.forDataSource(
    this.dataSource
  );

  private readonly passwordResetTokenRepo =
    this.dataSource.getRepository(PasswordResetToken);

  constructor(
    @Inject(SocialProvidersToken) socialProviders: SocialProvider[],
    @Inject(CaliobaseConfig) private config: CaliobaseConfig,
    private orgService: OrganizationService,
    private profileService: AbstractProfileService,
    private dataSource: DataSource,
    private readonly authRateLimit: AuthRateLimitService
  ) {
    this.providers = new Map(
      socialProviders.map((provider) => [provider.name, provider])
    );
  }

  async getSocialAuthUrl(request: SocialRequest) {
    const socialProvider = this.providers.get(request.provider);

    if (socialProvider == null) {
      throw new BadRequestException(
        `no provider registered for social profile type ${request.provider}`
      );
    }

    if (socialProvider.createAuthorizationUrl == null) {
      throw new BadRequestException(
        'selected provider does not offer auth url creation'
      );
    }

    return await socialProvider.createAuthorizationUrl();
  }

  async validateSocial(request: SocialValidation) {
    requireText(request.provider, 'provider');

    await this.authRateLimit.consume(
      'socialValidate',
      `${request.provider}:${
        request.nonce ?? request.idToken ?? request.accessToken ?? 'unknown'
      }`
    );

    const socialProvider = this.providers.get(request.provider);

    if (socialProvider == null) {
      throw new BadRequestException(
        `no provider registered for social profile type ${request.provider}`
      );
    }

    const validationResult = await socialProvider.validate(request);
    const mappedToMembership = await socialProvider.mapToMembership?.(
      validationResult
    );

    const { providerUserId, provider, email, emailVerified } = normalizeEmailOf(
      validationResult.socialProfile
    );

    requireText(providerUserId, 'the id of a person', UnauthorizedException);

    const socialLogin = await this.socialLoginRepo.findOne({
      where: everyValue({
        provider,
        providerUserId,
      }),
      relations: ['user'],
    });

    let user = socialLogin?.user;

    if (user == null) {
      user = await this.userRepo.save(
        this.userRepo.create({
          email,
          emailVerified,
        })
      );

      await this.socialLoginRepo.save(
        this.socialLoginRepo.create({
          user,
          provider,
          providerUserId,
        })
      );
    }

    const createProfile = this.profileService.socialProfileToUserProfile?.(
      validationResult.socialProfile
    );

    user.profile =
      (createProfile &&
        (await this.profileService.createUserProfile(user, createProfile))) ||
      undefined;

    if (mappedToMembership != null) {
      await this.orgService.administrativelyAddMember(
        { id: mappedToMembership.organizationId },
        user,
        mappedToMembership.role
      );
    }

    return {
      user,
      validationResult,
    };
  }

  async validatePassword({
    email,
    password,
  }: {
    email: string;
    password: string;
  }) {
    requireText(email, 'email');
    requireText(password, 'password');

    await this.authRateLimit.consume('passwordLogin', normalizeEmail(email));

    const user = await this.findUserByEmail(email);

    await this.userPasswordRepo.assertCurrentPassword(user, password);

    assert(user);

    return user;
  }

  async validateOtp({ email, otp }: { email: string; otp: string }) {
    requireText(email, 'email', UnauthorizedException);
    requireText(otp, 'otp', UnauthorizedException);

    await this.authRateLimit.consume('otpLogin', normalizeEmail(email));

    const user = await this.findUserByEmail(email);

    await this.userOtpRepo.assertCurrentOtp(user, otp);

    assert(user);

    return user;
  }

  async createUserWithPassword({
    password,
    profile: createProfile,
    ...createUser
  }: CreateUserRequest): Promise<User & { profile: unknown }> {
    // before the person is saved
    requireText(password, 'password');

    const user = await this.createUserWithoutPassword({
      ...createUser,
      profile: createProfile,
    });

    await this.userPasswordRepo.setUserPassword(user, password);

    return user;
  }

  async createUserWithoutPassword({
    profile: createProfile,
    email,
  }: Omit<CreateUserRequest, 'password'>) {
    requireText(email, 'email');

    // Only the email address, because that is all a sign-up sets on the
    // account.
    const user = await this.userRepo
      .save(this.userRepo.create(normalizeEmailOf({ email })))
      .catch((e) => {
        if (e.code === '23505') {
          throw new UserExistsError();
        }
        throw e;
      });

    const profile =
      (createProfile &&
        (await this.profileService.createUserProfile(user, createProfile))) ||
      undefined;

    return { ...omit(user, ['createdAt', 'updatedAt']), profile };
  }

  async userExistsWithEmail(email: string) {
    return (await this.findUserByEmail(email)) != null;
  }

  private async findUserByEmail(email: string) {
    requireText(email, 'email');
    return await this.userRepo.findOne({
      where: everyValue({ email: normalizeEmail(email) }),
    });
  }

  async sendOtpByEmail(email: string) {
    requireEmailAddress(email);

    await this.authRateLimit.consume('otpRequest', normalizeEmail(email));

    const user = await this.findUserByEmail(email);
    const { otp } = await this.userOtpRepo.createUserOtp(user);

    await this.sendAccountEmail({
      to: user?.email ?? normalizeEmail(email),
      subject: `One Time Password`,
      html: otpEmail(
        this.config.emailTemplates?.layout ?? EmailLayout,
        user ? { accountExists: true, otp } : { accountExists: false }
      ),
    });
  }

  /**
   * Nothing in the answer or the log says which address it was, or whether it
   * has an account. What a mail server says often has the address in it.
   */
  private async sendAccountEmail(
    message: Parameters<EmailTransport['sendMail']>[0]
  ) {
    try {
      await this.config.emailTransport.sendMail(message);
    } catch (error) {
      const { name, code } = (error ?? {}) as { name?: string; code?: string };
      this.logger.error(
        `The email '${message.subject}' could not be sent: ` +
          [name, code].filter(Boolean).join(' ')
      );
      throw new InternalServerErrorException('the email could not be sent');
    }
  }

  async deleteUser(user: User) {
    await this.userRepo.remove(user);
  }

  async setUserPassword(
    id: string,
    {
      currentPassword,
      newPassword,
    }: { currentPassword: string; newPassword: string }
  ) {
    requireText(currentPassword, 'currentPassword');
    requireText(newPassword, 'newPassword');

    const user = await this.userRepo.findOneByOrFail(everyValue({ id }));

    await this.userPasswordRepo.assertCurrentPassword(user, currentPassword);

    await this.userPasswordRepo.setUserPassword(user, newPassword);
  }

  async createAndEmailPasswordResetLink(userEmail: string) {
    requireEmailAddress(userEmail);

    await this.authRateLimit.consume(
      'passwordResetRequest',
      normalizeEmail(userEmail)
    );

    const user = await this.findUserByEmail(userEmail);
    const token = await cryptoRandomString({ length: 128, type: 'hex' });

    const saveToken =
      user &&
      this.passwordResetTokenRepo.save(
        this.passwordResetTokenRepo.create({
          user,
          token,
          validUntil: addHours(Date.now(), 1),
        })
      );
    const sendEmail = this.sendAccountEmail({
      to: user?.email ?? normalizeEmail(userEmail),
      subject: `Password Reset Request`,
      html: forgotPasswordEmail(
        this.config.emailTemplates?.layout ?? EmailLayout,
        user
          ? {
              accountExists: true,
              resetUrl: formatWithToken(this.config.urls.forgotPassword, token),
              resetToken: token,
            }
          : { accountExists: false }
      ),
    });
    // Together, so that saving doesn't make the answer later for an account.
    await Promise.all([saveToken, sendEmail]);
  }

  async setPasswordWithResetToken(resetToken: string, newPassword: string) {
    requireText(resetToken, 'token', UnauthorizedException);
    requireText(newPassword, 'password');

    await this.authRateLimit.consume('passwordResetToken', resetToken);

    const token = await this.passwordResetTokenRepo
      .findOneOrFail({
        where: everyValue({
          token: resetToken,
          validUntil: MoreThanOrEqual(new Date()),
        }),
        relations: ['user'],
      })
      .catch((e) => {
        if (e.name === 'EntityNotFoundError') {
          throw new UnauthorizedException('invalid or expired token');
        }
        throw e;
      });

    await this.userPasswordRepo.setUserPassword(token.user, newPassword);

    token.validUntil = new Date();
    await this.passwordResetTokenRepo.save(token);

    return { success: true };
  }
}

export function normalizeEmail(email: string) {
  return email.toLowerCase().trim();
}

export function normalizeEmailOf<T extends { email?: string }>(obj: T): T {
  return { ...obj, email: obj.email && normalizeEmail(obj.email) };
}
