import { BadRequestError } from '../../utils/appError.js';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
]);

/**
 * Validates file buffer magic bytes against declared MIME type so spoofed extensions/headers are rejected.
 */
export function assertValidDocumentFile(buffer: Buffer, declaredMimeType: string, maxBytes: number): string {
  if (buffer.length === 0) {
    throw new BadRequestError('Uploaded file cannot be empty', undefined, 'EMPTY_FILE');
  }
  if (buffer.length > maxBytes) {
    throw new BadRequestError(
      `File size exceeds maximum allowed limit (${Math.round(maxBytes / (1024 * 1024))} MB)`,
      undefined,
      'FILE_TOO_LARGE'
    );
  }

  const mime = declaredMimeType.toLowerCase().trim();
  if (!ALLOWED_MIME_TYPES.has(mime)) {
    throw new BadRequestError(
      'Unsupported file type. Allowed types: PDF, JPEG, PNG, WebP',
      undefined,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  const isPdf = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (
    (mime === 'application/pdf' && !isPdf) ||
    (mime === 'image/jpeg' && !isJpeg) ||
    (mime === 'image/png' && !isPng) ||
    (mime === 'image/webp' && !isWebp)
  ) {
    throw new BadRequestError(
      'File signature does not match declared MIME type',
      undefined,
      'INVALID_FILE_SIGNATURE'
    );
  }

  return mime;
}
