import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { MAX_UPLOAD_BYTES } from '../../packages/shared/profile';
import { stagingKey, type Photos } from './photos';

export class S3Photos implements Photos {
  constructor(
    private readonly bucket: string,
    private readonly s3 = new S3Client({ maxAttempts: 2, requestChecksumCalculation: 'WHEN_REQUIRED' }),
  ) {}

  async grant(name: string, size: number) {
    const id = randomUUID();
    const url = await getSignedUrl(this.s3, new PutObjectCommand({
      Bucket: this.bucket, Key: stagingKey(name, id),
      ContentLength: size, ContentType: 'image/webp', IfNoneMatch: '*',
    }), { expiresIn: 300, signableHeaders: new Set(['content-length', 'content-type', 'if-none-match']) });
    return { id, url, headers: { 'content-type': 'image/webp', 'if-none-match': '*' } };
  }

  private async image(key: string) {
    try {
      // Range caps bytes even if an operator accidentally places a larger object here.
      const object = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key, Range: 'bytes=0-' + MAX_UPLOAD_BYTES }));
      const length = object.ContentRange?.split('/').at(-1);
      if (object.ContentType !== 'image/webp' || Number(length) > MAX_UPLOAD_BYTES || (object.ContentLength ?? 0) > MAX_UPLOAD_BYTES) {
        if (object.Body instanceof Readable) object.Body.destroy();
        return undefined;
      }
      return object.Body ? Buffer.from(await object.Body.transformToByteArray()) : undefined;
    } catch (error) {
      // S3 can return 403 for missing keys when ListBucket is not granted.
      if (error instanceof S3ServiceException && [403, 404, 416].includes(error.$metadata.httpStatusCode ?? 0)) return undefined;
      throw error;
    }
  }

  async staged(name: string, id: string) { return this.image(stagingKey(name, id)); }

  async save(body: Buffer) {
    const key = 'uploads/photos/' + randomUUID() + '.webp';
    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: body, ContentType: 'image/webp', IfNoneMatch: '*',
    }));
    return key;
  }

  async fetch(key: string) { return this.image(key); }

  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
