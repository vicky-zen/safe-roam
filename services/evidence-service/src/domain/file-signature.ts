import { ALLOWED_EVIDENCE_MIME_TYPES, ValidationError } from '@saferoam/contracts';

const MIME_DEFAULT_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'application/octet-stream': 'bin',
};

function startsWithBytes(buf: Buffer, sig: readonly number[], offset = 0): boolean {
  if (buf.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (buf[offset + i] !== sig[i]) return false;
  }
  return true;
}

function startsWithAscii(buf: Buffer, text: string, offset = 0): boolean {
  if (buf.length < offset + text.length) return false;
  return buf.subarray(offset, offset + text.length).toString('ascii') === text;
}

function isDangerousActiveContent(header: Buffer): boolean {
  // Trim leading ASCII whitespace / UTF-8 BOM
  let start = 0;
  if (header.length >= 3 && header[0] === 0xef && header[1] === 0xbb && header[2] === 0xbf) {
    start = 3;
  }
  while (start < header.length && (header[start] === 0x20 || header[start] === 0x09 || header[start] === 0x0a || header[start] === 0x0d)) {
    start += 1;
  }
  const headText = header
    .subarray(start, Math.min(header.length, start + 128))
    .toString('utf8')
    .toLowerCase();

  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<?php') ||
    headText.startsWith('#!/')
  ) {
    return true;
  }

  // Reject native executable headers (Windows PE MZ, Linux ELF, Mach-O)
  if (
    startsWithBytes(header, [0x4d, 0x5a]) || // MZ
    startsWithBytes(header, [0x7f, 0x45, 0x4c, 0x46]) || // ELF
    startsWithBytes(header, [0xfe, 0xed, 0xfa, 0xce]) ||
    startsWithBytes(header, [0xfe, 0xed, 0xfa, 0xcf]) ||
    startsWithBytes(header, [0xcf, 0xfa, 0xed, 0xfe]) ||
    startsWithBytes(header, [0xce, 0xfa, 0xed, 0xfe]) ||
    startsWithBytes(header, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return true;
  }

  return false;
}

function isMpegAudioFrameSync(header: Buffer): boolean {
  if (header.length < 2) return false;
  // 11-bit frame sync (0xFFE0), valid MPEG version (bits 4-3 != 01), valid layer (bits 2-1 != 00)
  return (
    header[0] === 0xff &&
    (header[1]! & 0xe0) === 0xe0 &&
    (header[1]! & 0x18) !== 0x08 &&
    (header[1]! & 0x06) !== 0x00
  );
}

export function normalizeMimeType(rawMimeType: string | null | undefined): string {
  return String(rawMimeType ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase();
}

export function validateFileSignature(
  rawDeclaredMimeType: string,
  headerBytes: Buffer
): { mimeType: string; detectedFormat: string } {
  const mimeType = normalizeMimeType(rawDeclaredMimeType);
  if (!ALLOWED_EVIDENCE_MIME_TYPES.has(mimeType)) {
    throw new ValidationError(
      `Unsupported upload media type '${mimeType || 'unknown'}'. Allowed formats: JPEG, PNG, WebP, MP3/MP4/WebM/OGG/WAV audio, MP4/WebM video, PDF, or encrypted binary payload.`
    );
  }

  if (!Buffer.isBuffer(headerBytes) || headerBytes.length === 0) {
    throw new ValidationError('Evidence upload payload cannot be empty.');
  }

  if (isDangerousActiveContent(headerBytes)) {
    throw new ValidationError('Upload rejected: active markup, script, or executable file signature detected.');
  }

  switch (mimeType) {
    case 'image/jpeg':
      if (startsWithBytes(headerBytes, [0xff, 0xd8, 0xff])) {
        return { mimeType, detectedFormat: 'jpeg' };
      }
      break;
    case 'image/png':
      if (startsWithBytes(headerBytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return { mimeType, detectedFormat: 'png' };
      }
      break;
    case 'image/webp':
      if (startsWithAscii(headerBytes, 'RIFF', 0) && startsWithAscii(headerBytes, 'WEBP', 8)) {
        return { mimeType, detectedFormat: 'webp' };
      }
      break;
    case 'audio/mpeg':
      if (startsWithAscii(headerBytes, 'ID3', 0) || isMpegAudioFrameSync(headerBytes)) {
        return { mimeType, detectedFormat: 'mp3' };
      }
      break;
    case 'audio/mp4':
    case 'video/mp4':
      if (startsWithAscii(headerBytes, 'ftyp', 4)) {
        return { mimeType, detectedFormat: 'mp4' };
      }
      break;
    case 'audio/webm':
    case 'video/webm':
      if (startsWithBytes(headerBytes, [0x1a, 0x45, 0xdf, 0xa3])) {
        return { mimeType, detectedFormat: 'webm' };
      }
      break;
    case 'audio/ogg':
      if (startsWithAscii(headerBytes, 'OggS', 0)) {
        return { mimeType, detectedFormat: 'ogg' };
      }
      break;
    case 'audio/wav':
      if (startsWithAscii(headerBytes, 'RIFF', 0) && startsWithAscii(headerBytes, 'WAVE', 8)) {
        return { mimeType, detectedFormat: 'wav' };
      }
      break;
    case 'application/pdf':
      if (startsWithAscii(headerBytes, '%PDF-', 0)) {
        return { mimeType, detectedFormat: 'pdf' };
      }
      break;
    case 'application/octet-stream':
      return { mimeType, detectedFormat: 'octet-stream' };
    default:
      break;
  }

  throw new ValidationError(
    `File signature does not match declared MIME type '${mimeType}'.`
  );
}

export function assertEvidenceTypeMatchesMime(
  evidenceType: 'photo' | 'audio',
  mimeType: string
): void {
  const normalized = normalizeMimeType(mimeType);
  if (evidenceType === 'photo') {
    if (!normalized.startsWith('image/') && normalized !== 'application/octet-stream') {
      throw new ValidationError(
        `Photo evidence requires an image upload (received '${normalized || 'unknown'}').`
      );
    }
    return;
  }

  if (evidenceType === 'audio') {
    if (
      !normalized.startsWith('audio/') &&
      normalized !== 'video/webm' &&
      normalized !== 'video/mp4' &&
      normalized !== 'application/octet-stream'
    ) {
      throw new ValidationError(
        `Audio evidence requires an audio upload (received '${normalized || 'unknown'}').`
      );
    }
  }
}

export function sanitizeFilename(
  rawFilename: string | null | undefined,
  mimeType: string
): string {
  const ext = MIME_DEFAULT_EXT[normalizeMimeType(mimeType)] ?? 'bin';
  if (!rawFilename || typeof rawFilename !== 'string') {
    return `evidence.${ext}`;
  }

  // Strip directory paths from both POSIX and Windows separators
  const base = rawFilename.split(/[\\/]/).pop() ?? '';
  // Remove control characters, quotes, and unsafe header chars
  const cleaned = base
    .replace(/[\x00-\x1f\x7f"';<>|*?]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return `evidence.${ext}`;
  }
  return cleaned;
}
