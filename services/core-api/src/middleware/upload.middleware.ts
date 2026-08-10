/**
 * src/middleware/upload.middleware.ts
 *
 * Multer configuration for secure evidence file upload (photos, audio, video).
 *
 * Security measures:
 *   1. Extension forced from MIME type, NEVER from client filename
 *   2. MIME type whitelist (image/audio/video only)
 *   3. File content validation by magic bytes (basic)
 *   4. UUID-based filenames (no user-controllable names)
 *   5. Size limits enforced
 */

import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';

// Target upload location: packages/api/public/uploads
const uploadDir = path.resolve(__dirname, '../../public/uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Allowed MIME types with forced safe extensions
// CRITICAL: Extension is derived from MIME, never from user input
const ALLOWED_MIME_TYPES: Record<string, { ext: string; magicBytes: number[] }> = {
  // Images
  'image/jpeg': { ext: '.jpg', magicBytes: [0xFF, 0xD8, 0xFF] },
  'image/png': { ext: '.png', magicBytes: [0x89, 0x50, 0x4E, 0x47] },
  'image/webp': { ext: '.webp', magicBytes: [0x52, 0x49, 0x46, 0x46] },
  'image/gif': { ext: '.gif', magicBytes: [0x47, 0x49, 0x46, 0x38] },
  // Audio
  'audio/mpeg': { ext: '.mp3', magicBytes: [0xFF, 0xFB] },
  'audio/wav': { ext: '.wav', magicBytes: [0x52, 0x49, 0x46, 0x46] },
  'audio/webm': { ext: '.webm', magicBytes: [0x1A, 0x45, 0xDF, 0xA3] },
  'audio/ogg': { ext: '.ogg', magicBytes: [0x4F, 0x67, 0x67, 0x53] },
  'audio/aac': { ext: '.aac', magicBytes: [0xFF, 0xF1] },
  // Video
  'video/mp4': { ext: '.mp4', magicBytes: [0x00, 0x00, 0x00] },
  'video/webm': { ext: '.webm', magicBytes: [0x1A, 0x45, 0xDF, 0xA3] },
  'video/ogg': { ext: '.ogv', magicBytes: [0x4F, 0x67, 0x67, 0x53] },
  'video/quicktime': { ext: '.mov', magicBytes: [0x00, 0x00, 0x00] },
};

// File size limits by type
const SIZE_LIMITS = {
  image: 10 * 1024 * 1024,  // 10MB
  audio: 5 * 1024 * 1024,    // 5MB
  video: 50 * 1024 * 1024,   // 50MB
};

function getSizeLimit(mimeType: string): number {
  if (mimeType.startsWith('image/')) return SIZE_LIMITS.image;
  if (mimeType.startsWith('audio/')) return SIZE_LIMITS.audio;
  if (mimeType.startsWith('video/')) return SIZE_LIMITS.video;
  return SIZE_LIMITS.image; // Default
}

/**
 * Memory storage to validate file content before saving
 */
const memoryStorage = multer.memoryStorage();

/**
 * Validate magic bytes at the start of file buffer
 */
function validateMagicBytes(buffer: Buffer, expectedBytes: number[]): boolean {
  if (buffer.length < expectedBytes.length) {
    return false;
  }
  for (let i = 0; i < expectedBytes.length; i++) {
    if (buffer[i] !== expectedBytes[i]) {
      return false;
    }
  }
  return true;
}

/**
 * File filter with magic byte validation
 */
function secureFileFilter(
  _req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
): void {
  const mimeConfig = ALLOWED_MIME_TYPES[file.mimetype];

  if (!mimeConfig) {
    cb(new Error('File type not allowed. Only image, audio, and video files are permitted.'));
    return;
  }

  // We'll validate magic bytes after receiving the buffer
  (file as any).allowedExt = mimeConfig.ext;
  cb(null, true);
}

/**
 * Create secure upload middleware instance
 */
export const uploadMiddleware = multer({
  storage: memoryStorage, // Use memory first for validation
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB absolute max
    files: 1,
  },
  fileFilter: secureFileFilter,
});

/**
 * Process and save uploaded file with security measures
 * Call this after uploadMiddleware in the route handler
 */
export async function processAndSaveFile(
  file: Express.Multer.File
): Promise<{ filepath: string; filename: string }> {
  const mimeConfig = ALLOWED_MIME_TYPES[file.mimetype];
  if (!mimeConfig) {
    throw new Error('Invalid file type');
  }

  // Validate magic bytes
  const buffer = file.buffer;
  if (!validateMagicBytes(buffer, mimeConfig.magicBytes)) {
    throw new Error('File content does not match declared MIME type');
  }

  // Generate secure random filename (UUID-based)
  const uniqueId = crypto.randomUUID();
  const safeFilename = `evidence-${uniqueId}${mimeConfig.ext}`;
  const filepath = path.join(uploadDir, safeFilename);

  // Validate file size
  const maxSize = getSizeLimit(file.mimetype);
  if (buffer.length > maxSize) {
    throw new Error(`File size exceeds maximum allowed (${maxSize / 1024 / 1024}MB)`);
  }

  // Write to disk
  await fs.promises.writeFile(filepath, buffer);

  return {
    filepath,
    filename: safeFilename,
  };
}

/**
 * Delete a file safely (only from upload directory)
 */
export async function deleteUploadedFile(filename: string): Promise<void> {
  const filepath = path.join(uploadDir, filename);

  // Ensure file is within upload directory (prevent path traversal)
  const resolvedPath = path.resolve(filepath);
  if (!resolvedPath.startsWith(path.resolve(uploadDir))) {
    throw new Error('Invalid file path: path traversal detected');
  }

  if (fs.existsSync(resolvedPath)) {
    await fs.promises.unlink(resolvedPath);
  }
}