import { Injectable, NotFoundException } from '@nestjs/common';
import { format } from 'date-fns';
import { nanoid } from 'nanoid';
import { DataSource, EntityNotFoundError } from 'typeorm';
import { URL } from 'url';
import { everyValue } from '../lib/requireText';
import {
  storageError,
  validateOperationOptions,
  withRequest,
} from './operation';
import {
  AbstractObjectStorageProvider,
  CompleteUploadRequest,
  ObjectStorageObject,
  ObjectStorageOperationOptions,
  RefreshSignedUrlsRequest,
  SignedUploadUrl,
  SignedUploadUrlResult,
} from '.';

export type ObjectCreateRequest = {
  contentLength: number;
  contentType: string;
  fileName: string;
  /**
   * Organization that owns the file.
   */
  organization: { id: string };
  /**
   * User who uploaded the file.
   */
  uploadedBy?: { id: string };
  /**
   * Date used in the object key.
   * @default new Date()
   * */
  date?: Date;
  /**
   * External ID for the object.
   */
  externalId?: string;
};

export type ObjectCreateFromUrlRequest = {
  source: URL | File;
} & ObjectStorageOperationOptions &
  Omit<ObjectCreateRequest, 'contentLength' | 'contentType'>;

/**
 * Limits an operation to uploads of this organization. Pass it whenever the
 * object's ID comes from a request.
 */
export type ObjectStorageUploadFilter = {
  organization?: { id: string };
};

@Injectable()
export class ObjectStorageService {
  objectRepo = this.dataSource.getRepository(ObjectStorageObject);

  constructor(
    private dataSource: DataSource,
    private objectStorageProvider: AbstractObjectStorageProvider
  ) {}

  /** A new address each time, so a file never replaces another. */
  getKeyForFile({
    organization,
    date = new Date(),
    fileName,
  }: Pick<ObjectCreateRequest, 'organization' | 'date' | 'fileName'>) {
    const safeFileName = fileName
      .split(/[\\/]+/)
      .filter((part) => part !== '' && part !== '.' && part !== '..')
      .join('/');
    const folder = format(date, 'yyyy/MM/dd');
    return `${organization.id}/${folder}/${nanoid()}/${safeFileName}`;
  }

  async createObject(
    file: ObjectCreateRequest,
    options: ObjectStorageOperationOptions = {}
  ) {
    validateOperationOptions(options);
    options.signal?.throwIfAborted();
    const { contentLength, contentType, organization, uploadedBy } = file;

    const key = this.getKeyForFile(file);

    const cdnUrl = `${this.objectStorageProvider.options.cdnUrlPrefix}${key}`;

    const object = await this.objectRepo.save(
      this.objectRepo.create({
        organization,
        uploadedBy,
        contentLength,
        contentType,
        key,
        cdnUrl,
        status: 'pending',
      })
    );

    try {
      options.signal?.throwIfAborted();
      const upload = await this.objectStorageProvider.createUpload(
        object,
        options
      );
      return { object, upload };
    } catch (error) {
      throw storageError(error, { objectId: object.id, key: object.key });
    }
  }

  async completeUpload(
    objectId: string,
    completion: CompleteUploadRequest,
    {
      organization,
      ...options
    }: ObjectStorageOperationOptions & ObjectStorageUploadFilter = {}
  ) {
    validateOperationOptions(options);
    options.signal?.throwIfAborted();
    const object = await this.findUpload(objectId, { organization });

    options.signal?.throwIfAborted();
    await this.objectStorageProvider.completeUpload(
      object,
      completion,
      options
    );
    try {
      options.signal?.throwIfAborted();
      object.status = 'ready';
      return await this.objectRepo.save(object);
    } catch (error) {
      throw storageError(error, {
        objectId: object.id,
        key: object.key,
        committed: true,
      });
    }
  }

  async refreshUploadUrls(
    objectId: string,
    request: RefreshSignedUrlsRequest,
    {
      organization,
      ...options
    }: ObjectStorageOperationOptions & ObjectStorageUploadFilter = {}
  ): Promise<SignedUploadUrl[]> {
    validateOperationOptions(options);
    options.signal?.throwIfAborted();
    const object = await this.findUpload(objectId, { organization });
    options.signal?.throwIfAborted();
    return await this.objectStorageProvider.refreshSignedUrls(
      object,
      request,
      options
    );
  }

  private async findUpload(
    objectId: string,
    { organization }: ObjectStorageUploadFilter
  ) {
    return await this.objectRepo
      .findOneOrFail({
        where: everyValue({
          id: objectId,
          ...(organization && { organization: { id: organization.id } }),
        }),
      })
      .catch((error) => {
        if (error instanceof EntityNotFoundError) {
          throw new NotFoundException('there is no such upload');
        }
        throw error;
      });
  }

  async urlOrFileToFile(
    sourceUrlOrBuffer: URL | File,
    options: ObjectStorageOperationOptions = {}
  ): Promise<File> {
    validateOperationOptions(options);
    options.signal?.throwIfAborted();
    if (sourceUrlOrBuffer instanceof File) {
      return sourceUrlOrBuffer;
    }
    return withRequest(options, async (signal) => {
      const response = await fetch(sourceUrlOrBuffer, { signal });
      try {
        if (!response.ok) {
          throw new Error(
            `Failed to fetch ${sourceUrlOrBuffer}: ${response.status} ${response.statusText}`
          );
        }
        const contentType = response.headers.get('content-type') ?? '';
        const buffer = await response.arrayBuffer();
        return new File([buffer], '', { type: contentType });
      } finally {
        if (response.body && !response.body.locked) {
          await response.body.cancel();
        }
      }
    });
  }

  async uploadFileFromUrl(file: ObjectCreateFromUrlRequest) {
    const options = {
      signal: file.signal,
      requestTimeoutMs: file.requestTimeoutMs,
    };
    const buffer = await this.urlOrFileToFile(file.source, options);
    const { object, upload } = await this.createObject(
      { ...file, contentLength: buffer.size, contentType: buffer.type },
      options
    );
    try {
      const uploadedParts: SignedUploadUrlResult[] = [];
      for (const part of upload.parts) {
        await withRequest(options, async (signal) => {
          const response = await fetch(part.url, {
            method: part.method,
            body: buffer.slice(part.rangeStart, part.rangeEnd),
            signal,
          });
          try {
            if (!response.ok) {
              throw new Error(
                `Failed to upload part ${part.part}: ${response.status} ${response.statusText}`
              );
            }
            uploadedParts.push({
              part: part.part,
              etag: response.headers.get('etag') ?? '',
            });
          } finally {
            if (response.body && !response.body.locked) {
              await response.body.cancel();
            }
          }
        });
      }
      await this.completeUpload(
        object.id,
        { uploadId: upload.uploadId, parts: uploadedParts },
        options
      );
      return object;
    } catch (cause) {
      const error = storageError(cause, {
        objectId: object.id,
        key: object.key,
        uploadId: upload.uploadId,
      });
      try {
        if (!error.objectStorage?.committed) {
          await this.objectStorageProvider.abortUpload?.(
            object,
            upload.uploadId,
            { requestTimeoutMs: options.requestTimeoutMs ?? 30_000 }
          );
        }
      } catch (cleanupError) {
        error.cleanupError = cleanupError;
      }
      // Keep pending metadata for reconciliation of ambiguous remote outcomes.
      throw error;
    }
  }
}
