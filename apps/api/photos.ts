import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { MAX_UPLOAD_BYTES } from '../../packages/shared/profile';
import { tokenHash } from './auth';
import { ApiError } from './validation';

export interface Upload {
  id: string;
  url: string;
  headers: Record<string, string>;
}

export interface Photos {
  grant(name: string, size: number): Promise<Upload>;
  staged(name: string, id: string): Promise<Buffer | undefined>;
  save(body: Buffer): Promise<string>;
  fetch(key: string): Promise<Buffer | undefined>;
  remove(key: string): Promise<void>;
}

export function stagingKey(name: string, id: string) {
  return 'uploads/staging/' + tokenHash(name) + '/' + id + '.webp';
}

export async function sanitizePhoto(body: Buffer) {
  if (body.length > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Choose a WebP photo of at most 200 KB.');
  try {
    const image = sharp(body, { limitInputPixels: 360_000, failOn: 'warning' });
    const { format, width, height, pages } = await image.metadata();
    if (format !== 'webp' || !width || !height || width > 600 || height > 600 || (pages ?? 1) !== 1) throw new Error();
    const sanitized = await image.rotate().webp({ quality: 78 }).toBuffer();
    if (sanitized.length > MAX_UPLOAD_BYTES) throw new Error();
    return sanitized;
  } catch {
    throw new ApiError(422, 'Use a still WebP photo no larger than 600 × 600 pixels.');
  }
}

export class MemoryPhotos implements Photos {
  private readonly grants = new Map<string, { name: string; expires: number; size: number; body?: Buffer }>();
  private readonly files = new Map<string, Buffer>();

  async grant(name: string, size: number) {
    for (const [id, upload] of this.grants) if (upload.expires <= Date.now()) this.grants.delete(id);
    const id = randomUUID();
    this.grants.set(id, { name, expires: Date.now() + 300_000, size });
    return { id, url: '/api/local-upload/' + id, headers: { 'content-type': 'image/webp', 'if-none-match': '*' } };
  }

  async put(id: string, type: string | null, condition: string | null, body: Buffer) {
    const grant = this.grants.get(id);
    if (!grant || grant.expires <= Date.now()) throw new ApiError(403, 'The upload link expired. Request another.');
    if (grant.body) throw new ApiError(412, 'This upload link has already been used.');
    if (condition !== '*' || type !== 'image/webp' || body.length !== grant.size) throw new ApiError(400, 'Upload type or size does not match the request.');
    grant.body = body;
  }

  async staged(name: string, id: string) {
    const grant = this.grants.get(id);
    return grant?.name === name && grant.expires > Date.now() ? grant.body : undefined;
  }

  async save(body: Buffer) {
    const key = 'uploads/photos/' + randomUUID() + '.webp';
    this.files.set(key, body);
    return key;
  }

  async fetch(key: string) { return this.files.get(key); }
  async remove(key: string) { this.files.delete(key); }
}

export async function inlinePhoto(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 1_333_336 ||
      value.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(value)) {
    throw new ApiError(400, 'Send the image as standard base64 without a data URL prefix.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > 1_000_000) throw new ApiError(413, 'Resize the image to 1 MB or less.');
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format ?? '') || (meta.pages ?? 1) !== 1) throw new Error();
    for (const width of [600, 420]) {
      const encoded = await image.clone().rotate().resize(width, width, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 76 }).toBuffer();
      if (encoded.length <= MAX_UPLOAD_BYTES) return encoded;
    }
  } catch { /* Never expose decoder errors. */ }
  throw new ApiError(422, 'Choose a still JPG, PNG or WebP photo under 16 megapixels.');
}
