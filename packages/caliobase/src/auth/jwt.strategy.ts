import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ApiProperty } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import {
  ExtractJwt,
  JwtFromRequestFunction,
  StrategyOptions as JwtStrategyOptions,
  Strategy,
} from 'passport-jwt';
import { Repository } from 'typeorm';
import { pemKeyMaybeFromBase64 } from '../lib/pemKeyMaybeFromBase64';
import { everyValue } from '../lib/requireText';
import { Member } from './entities/member.entity';
import { Organization } from './entities/organization.entity';
import { User } from './entities/user.entity';
import { CaliobaseJwtPayload } from './jwt-payload';

export class CaliobaseRequestUser {
  @ApiProperty({ type: () => User })
  user!: User | null;

  @ApiProperty({ type: () => Organization })
  organization!: Organization | null;

  @ApiProperty({ type: () => Member })
  member!: Member | null;

  /** Set for a machine's pass. */
  machine?: true;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    // eslint-disable-next-line @typescript-eslint/no-empty-interface
    interface User extends CaliobaseRequestUser {}
  }
}

const fromUrlQueryParameterAndRemove =
  (key: string): JwtFromRequestFunction =>
  (req) => {
    const authToken = req.query[key];
    if (!authToken) {
      return null;
    }
    delete req.query[key];
    return String(authToken);
  };
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @InjectRepository(Member) private memberRepo: Repository<Member>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Organization) private orgRepo: Repository<Organization>,
    config: ConfigService
  ) {
    const publicKeyBase64 = config.get<string>('JWT_PUBLIC_KEY');
    if (publicKeyBase64 == null) {
      throw new Error('missing public key');
    }
    const publicKey = pemKeyMaybeFromBase64(publicKeyBase64);
    const jwtStrategyOptions: JwtStrategyOptions = {
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        fromUrlQueryParameterAndRemove('authToken'),
      ]),
      secretOrKey: publicKey,
    };
    super(jwtStrategyOptions);
  }

  /**
   * Who sent the request, or null when the token's person or organization isn't
   * there any more. That is like sending no token: public routes still work.
   */
  async validate({
    userId,
    organizationId,
    machine,
  }: CaliobaseJwtPayload): Promise<CaliobaseRequestUser | null> {
    // member of organization
    if (userId && organizationId) {
      const member = await this.memberRepo.findOne({
        where: everyValue({ userId, organizationId }),
        relations: ['user', 'organization'],
      });
      return (
        member && {
          user: member.user,
          organization: member.organization,
          member,
          ...(machine && { machine: true }),
        }
      );
    }
    // authed user but no organization context
    if (userId) {
      const user = await this.userRepo.findOne({
        where: everyValue({ id: userId }),
      });
      return (
        user && {
          user,
          member: null,
          organization: null,
        }
      );
    }
    // anonymous access to organization
    if (organizationId) {
      const organization = await this.orgRepo.findOne({
        where: everyValue({ id: organizationId }),
      });
      return (
        organization && {
          user: null,
          member: null,
          organization: organization,
        }
      );
    }
    // unauthed user in no org context
    return {
      user: null,
      member: null,
      organization: null,
    };
  }
}
