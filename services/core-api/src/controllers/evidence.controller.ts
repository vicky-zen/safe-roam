/**
 * src/controllers/evidence.controller.ts
 *
 * Fully typed evidence journal handlers.
 * TypedRequest<P, Res, Body, Query> on every handler.
 */

import Joi from 'joi';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError, requireUserId } from '../types/common/index.js';

import type {
  CreateEvidenceRequest,
  EvidenceResponse,
  CreateEvidenceResponse,
  EvidenceListQuery,
  SuccessResponse,
  EmptyParams,
  UpdateEvidenceRequest,
  ExportEvidencePdfRequest,
  ExportEvidencePdfResponse,
  EvidenceUploadResponse,
  EvidenceIdParams,
  EmptyQuery,
} from '@saferoam/shared';

import { AppDataSource }  from '../config/data-source.js';
import { EvidenceEntry }  from '../entities/EvidenceEntry.js';
import { TravelSession }  from '../entities/TravelSession.js';
import { createEvidenceSchema } from '../validators/auxiliary.validator.js';
import type { EvidenceType as EntityEvidenceType } from '../entities/EvidenceEntry.js';
import { decryptBytes, encryptBytes } from '../services/encryption.service.js';
import { deleteFile, downloadFile, uploadFile } from '../services/storage.service.js';
import { processAndSaveFile } from '../middleware/upload.middleware.js';
import { env } from '../config/env.js';
import { redisConnection } from '../config/redis.js';
import { hashOpaqueToken } from '../utils/tokens.js';

interface EvidenceUploadGrant {
  userId: string;
  key: string;
  fileSizeBytes: number;
  mimeType: string;
  expiresAt: number;
}

const developmentExportGrants = new Map<string, { key: string; expiresAt: number }>();
const developmentUploadGrants = new Map<string, EvidenceUploadGrant>();
const UPLOAD_GRANT_TTL_MS = 15 * 60_000;

async function saveUploadGrant(tokenHash: string, grant: EvidenceUploadGrant): Promise<void> {
  const serialized = JSON.stringify(grant);
  if (redisConnection) {
    const stored = await redisConnection.set(`evidence-upload:${tokenHash}`, serialized, 'PX', UPLOAD_GRANT_TTL_MS, 'NX');
    if (stored !== 'OK') throw new Error('Could not reserve the evidence upload grant.');
    return;
  }
  developmentUploadGrants.set(tokenHash, grant);
}

async function consumeUploadGrant(rawToken: string, userId: string): Promise<EvidenceUploadGrant> {
  const tokenHash = hashOpaqueToken(rawToken);
  const serialized = redisConnection
    ? await redisConnection.getdel(`evidence-upload:${tokenHash}`)
    : (() => {
        const grant = developmentUploadGrants.get(tokenHash);
        developmentUploadGrants.delete(tokenHash);
        return grant && grant.expiresAt > Date.now() ? JSON.stringify(grant) : null;
      })();
  if (!serialized) throw makeHttpError(404, 'Evidence upload grant is invalid, expired, or already used.');
  const grant = JSON.parse(serialized) as EvidenceUploadGrant;
  if (grant.userId !== userId || grant.expiresAt <= Date.now()) {
    throw makeHttpError(404, 'Evidence upload grant is invalid, expired, or already used.');
  }
  return grant;
}

function uploadMatchesEvidenceType(type: EntityEvidenceType, mimeType: string): boolean {
  return (type === 'photo' && mimeType.startsWith('image/'))
    || (type === 'audio' && mimeType.startsWith('audio/'))
    || (type === 'video' && mimeType.startsWith('video/'));
}

function decryptText(entry: EvidenceEntry): { title: string | null; content: string | null } {
  if (!entry.content) return { title: entry.title, content: null };
  if (!entry.encryptionIv || !entry.encryptionAuthTag || !entry.encryptionKeyId) {
    return { title: entry.title, content: entry.content };
  }
  const plaintext = decryptBytes({
    version: 1,
    algorithm: 'aes-256-gcm',
    keyId: entry.encryptionKeyId,
    ciphertext: entry.content,
    iv: entry.encryptionIv,
    authTag: entry.encryptionAuthTag,
  }).toString('utf8');
  try {
    return JSON.parse(plaintext) as { title: string | null; content: string | null };
  } catch {
    return { title: entry.title, content: plaintext };
  }
}

function signedDownloadPath(entry: EvidenceEntry): string | null {
  if (!entry.fileUrl) return null;
  const expires = Date.now() + 5 * 60_000;
  const signature = crypto.createHmac('sha256', env.DATA_ENCRYPTION_KEY)
    .update(`${entry.id}.${entry.userId}.${expires}`)
    .digest('hex');
  return `/api/v1/evidence/download/${entry.id}?expires=${expires}&signature=${signature}`;
}

function evidenceProjection(entry: EvidenceEntry): EvidenceResponse {
  const text = decryptText(entry);
  return {
    id: entry.id,
    type: entry.type,
    sessionId: entry.sessionId,
    title: text.title,
    content: text.content,
    fileUrl: signedDownloadPath(entry),
    fileSizeBytes: entry.fileSizeBytes,
    mimeType: entry.mimeType,
    encryptionKeyId: entry.encryptionKeyId,
    encryptionIv: null,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
  };
}


// ── Joi Schemas & Validators ───────────────────────────────────

const updateEvidenceSchema = Joi.object<UpdateEvidenceRequest>({
  title: Joi.string().trim().max(200).optional(),
  content: Joi.string().max(10000).optional(),
}).min(1).options({ allowUnknown: false });

const exportPdfSchema = Joi.object<ExportEvidencePdfRequest>({
  entryIds: Joi.array().items(Joi.string().uuid()).min(1).required()
    .messages({ 'array.min': 'At least one evidence entry ID must be provided.' }),
  includeLocation: Joi.boolean().optional(),
  includeJourney: Joi.boolean().optional(),
  orientation: Joi.string().valid('portrait', 'landscape').default('portrait'),
  paperSize: Joi.string().valid('A4', 'letter').default('A4'),
}).options({ allowUnknown: false });

export const validateUpdateEvidence = (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
  const { error, value } = updateEvidenceSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value as any;
  next();
};

export const validateExportPdf = (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
  const { error, value } = exportPdfSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value as any;
  next();
};

// ── GET /api/evidence ──────────────────────────────────────────

export async function getEvidence(
  req: TypedRequest<EmptyParams, SuccessResponse<EvidenceResponse[]>, Record<never, never>, EvidenceListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    // req.query.sessionId is typed via EvidenceListQuery — no bracket access
    const { sessionId } = req.query;

    const whereClause = sessionId ? { userId, sessionId } : { userId };

    const entries = await AppDataSource
      .getRepository(EvidenceEntry)
      .find({
        where: whereClause,
        order: { createdAt: 'DESC' },
      });

    res.json({ success: true,
      status: 200, data: entries.map(evidenceProjection) } satisfies SuccessResponse<EvidenceResponse[]>);
  } catch (err) { next(err); }
}

// ── POST /api/evidence ─────────────────────────────────────────

export async function createEvidence(
  req: TypedRequest<EmptyParams, SuccessResponse<CreateEvidenceResponse>, CreateEvidenceRequest, Record<never, never>>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = createEvidenceSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);

    // Destructure from typed body — no bracket access
    const {
      type,
      sessionId,
      content,
      title,
      uploadToken,
    } = value as CreateEvidenceRequest;

    // If sessionId provided, verify user owns that session
    if (sessionId) {
      const session = await AppDataSource
        .getRepository(TravelSession)
        .findOne({ where: { id: sessionId, userId }, select: { id: true } });

      if (!session) {
        next(makeHttpError(404, 'Session not found or does not belong to you.'));
        return;
      }
    }

    let uploadGrant: EvidenceUploadGrant | null = null;
    if (type !== 'text') {
      uploadGrant = await consumeUploadGrant(uploadToken!, userId);
      if (!uploadMatchesEvidenceType(type as EntityEvidenceType, uploadGrant.mimeType)) {
        await deleteFile(uploadGrant.key);
        next(makeHttpError(400, `Uploaded ${uploadGrant.mimeType} content cannot be attached as ${type} evidence.`));
        return;
      }
    }

    const encrypted = content != null || title != null
      ? encryptBytes(Buffer.from(JSON.stringify({ title: title ?? null, content: content ?? null }), 'utf8'))
      : null;
    const r     = AppDataSource.getRepository(EvidenceEntry);
    const entry = r.create({
      userId,
      sessionId:       sessionId       ?? null,
      type:            type            as EntityEvidenceType,
      title:           null,
      content:         encrypted?.ciphertext ?? null,
      fileUrl:         uploadGrant?.key ?? null,
      fileSizeBytes:   uploadGrant ? String(uploadGrant.fileSizeBytes) : null,
      mimeType:        uploadGrant?.mimeType ?? null,
      encryptionIv:    encrypted?.iv ?? null,
      encryptionAuthTag: encrypted?.authTag ?? null,
      encryptionKeyId: encrypted?.keyId ?? null,
    });
    const saved = await r.save(entry);

    const body: SuccessResponse<CreateEvidenceResponse> = {
      success: true,
      status: 201,
      data: {
        id:        saved.id,
        type:      saved.type,
        sessionId: saved.sessionId,
        createdAt: saved.createdAt.toISOString(),
      },
    };
    res.status(201).json(body);
  } catch (err) { next(err); }
}

// ── GET /api/evidence/:id ──────────────────────────────────────

export async function getEvidenceDetails(
  req: TypedRequest<EvidenceIdParams, SuccessResponse<EvidenceResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;
    const entry = await AppDataSource.getRepository(EvidenceEntry).findOne({ where: { id, userId } });
    if (!entry) {
      next(makeHttpError(404, 'Evidence entry not found or does not belong to you.'));
      return;
    }
    res.json({ success: true,
      status: 200, data: evidenceProjection(entry) } satisfies SuccessResponse<EvidenceResponse>);
  } catch (err) { next(err); }
}

// ── PUT /api/evidence/:id ──────────────────────────────────────

export async function updateEvidenceText(
  req: TypedRequest<EvidenceIdParams, SuccessResponse<EvidenceResponse>, UpdateEvidenceRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;
    const { title, content } = req.body;

    const repo = AppDataSource.getRepository(EvidenceEntry);
    const entry = await repo.findOne({ where: { id, userId } });
    if (!entry) {
      next(makeHttpError(404, 'Evidence entry not found or does not belong to you.'));
      return;
    }

    if (entry.type !== 'text') {
      next(makeHttpError(400, 'Only text entries support content editing.'));
      return;
    }

    const current = decryptText(entry);
    const encrypted = encryptBytes(Buffer.from(JSON.stringify({
      title: title !== undefined ? title : current.title,
      content: content !== undefined ? content : current.content,
    }), 'utf8'));
    entry.title = null;
    entry.content = encrypted.ciphertext;
    entry.encryptionIv = encrypted.iv;
    entry.encryptionAuthTag = encrypted.authTag;
    entry.encryptionKeyId = encrypted.keyId;

    const saved = await repo.save(entry);
    res.json({ success: true,
      status: 200, data: evidenceProjection(saved) } satisfies SuccessResponse<EvidenceResponse>);
  } catch (err) { next(err); }
}

// ── DELETE /api/evidence/:id ───────────────────────────────────

export async function deleteEvidence(
  req: TypedRequest<EvidenceIdParams, SuccessResponse, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id } = req.params;

    const repo = AppDataSource.getRepository(EvidenceEntry);
    const entry = await repo.findOne({ where: { id, userId } });
    if (!entry) {
      next(makeHttpError(404, 'Evidence entry not found or does not belong to you.'));
      return;
    }

    await repo.softRemove(entry);
    res.json({ success: true,
      status: 200, message: 'Evidence entry deleted successfully.' });
  } catch (err) { next(err); }
}

// ── POST /api/evidence/upload ──────────────────────────────────

export async function uploadEvidenceFile(
  req: any,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const file = req.file;
    if (!file) {
      next(makeHttpError(400, 'No file uploaded.'));
      return;
    }

    const validated = await processAndSaveFile(file);
    const stored = await uploadFile(validated.buffer, file.originalname, file.mimetype);
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + UPLOAD_GRANT_TTL_MS;
    await saveUploadGrant(hashOpaqueToken(rawToken), {
      userId,
      key: stored.key,
      fileSizeBytes: file.size,
      mimeType: file.mimetype,
      expiresAt,
    });

    const body: SuccessResponse<EvidenceUploadResponse> = {
      success: true,
      status: 200,
      data: {
        uploadToken: rawToken,
        expiresAt: new Date(expiresAt).toISOString(),
        fileSizeBytes: file.size,
        mimeType: file.mimetype,
      },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ── POST /api/evidence/export-pdf ──────────────────────────────

export async function downloadEvidence(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params as { id: string };
    const expires = Number(req.query.expires);
    const signature = String(req.query.signature ?? '');
    if (!Number.isSafeInteger(expires) || expires <= Date.now() || expires > Date.now() + 5 * 60_000) {
      next(makeHttpError(401, 'The evidence download link has expired.'));
      return;
    }
    const entry = await AppDataSource.getRepository(EvidenceEntry).findOneBy({ id });
    if (!entry?.fileUrl) { next(makeHttpError(404, 'Evidence file not found.')); return; }
    const expected = crypto.createHmac('sha256', env.DATA_ENCRYPTION_KEY)
      .update(`${entry.id}.${entry.userId}.${expires}`)
      .digest('hex');
    if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      next(makeHttpError(401, 'The evidence download signature is invalid.'));
      return;
    }
    const plaintext = await downloadFile(entry.fileUrl);
    res.setHeader('Content-Type', entry.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="saferoam-evidence-${entry.id}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(plaintext);
  } catch (err) { next(err); }
}

export async function downloadEvidenceExport(req: any, res: Response, next: NextFunction): Promise<void> {
  try {
    const tokenHash = hashOpaqueToken(String(req.params.token ?? ''));
    const redisKey = `evidence-export:${tokenHash}`;
    const serialized = redisConnection
      ? await redisConnection.getdel(redisKey)
      : (() => {
          const grant = developmentExportGrants.get(tokenHash);
          developmentExportGrants.delete(tokenHash);
          return grant && grant.expiresAt > Date.now() ? JSON.stringify(grant) : null;
        })();
    if (!serialized) { next(makeHttpError(404, 'The evidence export link is invalid or expired.')); return; }
    const grant = JSON.parse(serialized) as { key: string };
    const plaintext = await downloadFile(grant.key);
    await deleteFile(grant.key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="saferoam-evidence-export.pdf"');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(plaintext);
  } catch (err) { next(err); }
}

export async function exportEvidencePdf(
  req: TypedRequest<EmptyParams, SuccessResponse<ExportEvidencePdfResponse>, ExportEvidencePdfRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { entryIds, paperSize, orientation } = req.body;

    const repo = AppDataSource.getRepository(EvidenceEntry);
    const entries = await repo.createQueryBuilder('entry')
      .where('entry.userId = :userId AND entry.id IN (:...entryIds)', { userId, entryIds })
      .orderBy('entry.createdAt', 'DESC')
      .getMany();

    if (entries.length !== entryIds.length) {
      next(makeHttpError(404, 'One or more evidence entries not found.'));
      return;
    }

    const doc = new PDFDocument({
      size: paperSize ?? 'A4',
      layout: orientation ?? 'portrait',
      margin: 40,
    });

    const chunks: Buffer[] = [];
    const completed = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    const width = doc.page.width;
    const height = doc.page.height;
    doc.rect(0, 0, width, height).fill('#FCFBF8');

    doc.rect(0, 0, width, 80).fill('#5E8A69');

    doc.fillColor('#FCFBF8')
      .font('Helvetica-Bold')
      .fontSize(22)
      .text('SafeRoam Evidence Record', 40, 25);

    doc.fillColor('#FCFBF8')
      .font('Helvetica')
      .fontSize(10)
      .text(`Exported on: ${new Date().toUTCString()}`, 40, 52, { align: 'left' });

    let yPosition = 100;
    doc.fillColor('#242826');

    for (const entry of entries) {
      const cardHeight = entry.type === 'text' ? 120 : 100;
      if (yPosition > height - cardHeight - 50) {
        doc.addPage();
        doc.rect(0, 0, width, height).fill('#FCFBF8');
        yPosition = 40;
      }

      doc.rect(40, yPosition, width - 80, cardHeight)
        .fill('#F5F2EC')
        .stroke('#EEE9E0');

      doc.fillColor('#5E8A69')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(`Type: ${entry.type.toUpperCase()}`, 55, yPosition + 15);

      doc.fillColor('#9C978D')
        .font('Helvetica')
        .fontSize(10)
        .text(`Created At: ${entry.createdAt.toUTCString()}`, 55, yPosition + 35);

      const decryptedText = decryptText(entry);
      if (decryptedText.title) {
        doc.fillColor('#242826')
          .font('Helvetica-Bold')
          .fontSize(10)
          .text(`Title: ${decryptedText.title}`, 55, yPosition + 55);
      }

      if (entry.type === 'text') {
        doc.fillColor('#242826')
          .font('Helvetica')
          .fontSize(10)
          .text(decryptedText.content ?? '', 55, yPosition + (decryptedText.title ? 75 : 55), { width: width - 110, height: 35, ellipsis: true });
      } else {
        doc.fillColor('#242826')
          .font('Helvetica')
          .fontSize(9)
          .text(`File Link: ${entry.fileUrl}`, 55, yPosition + 55);
        doc.text(`Mime: ${entry.mimeType} | Size: ${entry.fileSizeBytes} bytes`, 55, yPosition + 70);
      }

      yPosition += cardHeight + 15;
    }

    doc.end();
    const pdf = await completed;
    const stored = await uploadFile(pdf, 'saferoam-evidence-export.pdf', 'application/pdf');
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAtMs = Date.now() + 5 * 60_000;
    const grant = JSON.stringify({ key: stored.key, expiresAt: expiresAtMs });
    if (redisConnection) await redisConnection.set(`evidence-export:${tokenHash}`, grant, 'PX', 5 * 60_000, 'NX');
    else developmentExportGrants.set(tokenHash, { key: stored.key, expiresAt: expiresAtMs });
    const downloadUrl = `${req.protocol}://${req.get('host')}/api/v1/evidence/download-export/${rawToken}`;
    const expiresAt = new Date(expiresAtMs).toISOString();

    res.json({
      success: true,
      status: 200,
      data: { downloadUrl, expiresAt },
    });
  } catch (err) { next(err); }
}
