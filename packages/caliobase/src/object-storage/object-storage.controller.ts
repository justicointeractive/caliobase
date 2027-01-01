import {
  Body,
  Controller,
  Param,
  Post,
  Request,
  UnauthorizedException,
  UsePipes,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsArray, IsNumber, IsString, Min, MinLength } from 'class-validator';
import { RequestUser } from '../entity-module/RequestUser';
import { accountRequestPipe } from '../lib/accountRequestPipe';
import { assert } from '../lib/assert';
import {
  CompleteUploadRequest,
  SignedUploadUrl,
  Upload,
} from './AbstractObjectStorageProvider';
import { ObjectStorageObject } from './object-storage-object.entity';
import { ObjectStorageService } from './object-storage.service';

export class ObjectStorageCreateRequest {
  @IsString()
  @MinLength(1)
  @ApiProperty()
  fileName!: string;

  @IsString()
  @ApiProperty()
  contentType!: string;

  @IsNumber()
  @Min(0)
  @ApiProperty()
  contentLength!: number;
}

export class ObjectStorageCreateResponse {
  @ApiProperty()
  object!: ObjectStorageObject;

  @ApiProperty()
  upload!: Upload;
}

export class RefreshUploadUrlsRequest {
  @IsString()
  @ApiProperty()
  uploadId!: string;

  @IsArray()
  @IsNumber({}, { each: true })
  @ApiProperty({ type: [Number] })
  parts!: number[];
}

@ApiTags('object-storage')
@Controller('object-storage')
@ApiBearerAuth()
@UsePipes(accountRequestPipe)
export class ObjectStorageController {
  constructor(private objectStorageService: ObjectStorageService) {}

  @Post()
  @ApiBody({ type: ObjectStorageCreateRequest })
  @ApiCreatedResponse({
    type: ObjectStorageCreateResponse,
  })
  async createObjectStorageObject(
    @Body() file: ObjectStorageCreateRequest,
    @Request() request: RequestUser
  ): Promise<ObjectStorageCreateResponse> {
    const member = request.user?.member;
    assert(member, UnauthorizedException);
    const { user, organization } = member;

    const { fileName, contentType, contentLength } = file;
    const object = await this.objectStorageService.createObject({
      fileName,
      contentType,
      contentLength,
      organization,
      uploadedBy: user,
    });

    return object;
  }

  @Post(':objectId/complete')
  @ApiBody({ type: CompleteUploadRequest })
  @ApiOkResponse({
    type: ObjectStorageObject,
  })
  async completeUpload(
    @Param('objectId') objectId: string,
    @Body() completeUploadRequest: CompleteUploadRequest,
    @Request() request: RequestUser
  ): Promise<ObjectStorageObject> {
    const member = request.user?.member;
    assert(member, UnauthorizedException);

    const object = await this.objectStorageService.completeUpload(
      objectId,
      { ...completeUploadRequest },
      { organization: member.organization }
    );

    return object;
  }

  @Post(':objectId/refresh-urls')
  @ApiBody({ type: RefreshUploadUrlsRequest })
  @ApiOkResponse({
    type: [SignedUploadUrl],
  })
  async refreshUploadUrls(
    @Param('objectId') objectId: string,
    @Body() refreshRequest: RefreshUploadUrlsRequest,
    @Request() request: RequestUser
  ): Promise<SignedUploadUrl[]> {
    const member = request.user?.member;
    assert(member, UnauthorizedException);

    const urls = await this.objectStorageService.refreshUploadUrls(
      objectId,
      refreshRequest,
      { organization: member.organization }
    );

    return urls;
  }
}
