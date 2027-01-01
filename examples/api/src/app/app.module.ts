import {
  CaliobaseModule,
  S3ObjectStorageProvider,
  TOKEN_TOKEN,
} from '@caliobase/caliobase';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { dataDirectory } from '../dataDirectory';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { Example } from './entities/example.entity';
import { Image } from './entities/image.entity';
import { OrganizationProfile } from './entities/organization-profile.entity';
import { Topic } from './entities/topic.entity';
import { UserProfile } from './entities/user-profile.entity';

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'better-sqlite3',
      database: `${dataDirectory}/test-data.db`,
      autoLoadEntities: true,
    }),
    CaliobaseModule.forRootAsync({
      allowCreateOwnOrganizations: true,
      controllerEntities: [Image, Example, Topic],
      otherEntities: [],
      profileEntities: {
        OrganizationProfile,
        UserProfile,
        socialProfileToUserProfile: null,
      },
      emailTransport: null!,
      objectStorageProvider: new S3ObjectStorageProvider({
        bucket: process.env.S3_BUCKET!,
        cdnUrlPrefix: process.env.STATIC_FILE_BASEURL!,
        keyPrefix: '',
        endpoint: process.env.S3_ENDPOINT,
      }),
      urls: {
        forgotPassword: `https://example.org/forgotPassword?token=${TOKEN_TOKEN}`,
      },
    }),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
