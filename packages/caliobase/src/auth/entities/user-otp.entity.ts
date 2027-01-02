import { UnauthorizedException } from '@nestjs/common';
import { hash } from 'bcrypt';
import { async as cryptoRandomString } from 'crypto-random-string';
import {
  Column,
  DataSource,
  Entity,
  JoinColumn,
  MoreThanOrEqual,
  OneToOne,
  PrimaryColumn,
  RelationId,
} from 'typeorm';
import { assert } from '../../lib/assert';
import { everyValue } from '../../lib/requireText';
import { compareSecret, hashRounds } from '../compareSecret';
import { BaseEntity } from './base.entity';
import { User } from './user.entity';

@Entity()
export class UserOtp extends BaseEntity {
  @PrimaryColumn()
  @RelationId((otp: UserOtp) => otp.user)
  userId!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn()
  user!: User;

  @Column()
  hash!: string;

  @Column()
  expiresAt!: Date;
}

export class UserOtpRepository {
  static forDataSource(dataSource: DataSource) {
    return dataSource.getRepository(UserOtp).extend({
      /**
       * Without an account, this takes about as long and saves nothing, so that
       * the time doesn't tell whether there is one.
       */
      async createUserOtp(user: User | null) {
        const otp = await cryptoRandomString({ length: 6, type: 'numeric' });
        const otpHash = await hash(otp, hashRounds);
        if (user == null) {
          return { otp };
        }
        await this.manager.connection.transaction(async (manager) => {
          await manager.delete(UserOtp, everyValue({ userId: user.id }));
          await manager.save(
            UserOtp,
            manager.create(UserOtp, {
              user,
              hash: otpHash,
              expiresAt: new Date(Date.now() + 1000 * 60 * 15),
            })
          );
        });
        return { otp };
      },

      async assertCurrentOtp(
        user: User | null,
        otp: string,
        consumeOtp = true
      ) {
        const matches = await this.compareUserOtp(user, otp);

        if (!matches) {
          throw new UnauthorizedException('otps do not match');
        }

        assert(user, Error, 'user is null');

        if (consumeOtp) {
          await this.manager.delete(UserOtp, everyValue({ userId: user.id }));
        }
      },

      async compareUserOtp(user: User | null, otp: string) {
        const fromDb =
          user &&
          (await this.findOne({
            where: everyValue({
              userId: user.id,
              expiresAt: MoreThanOrEqual(new Date()),
            }),
          }));

        return await compareSecret(otp, fromDb?.hash);
      },
    });
  }
}
