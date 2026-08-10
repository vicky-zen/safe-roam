/**
 * src/controllers/evidence.controller.ts
 *
 * Fully typed evidence journal handlers.
 * TypedRequest<P, Res, Body, Query> on every handler.
 */

import Joi from 'joi';
import path from 'path';
import fs from 'fs';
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
        select: {
          id:              true,
          type:            true,
          sessionId:       true,
          fileUrl:         true,
          fileSizeBytes:   true,
          mimeType:        true,
          encryptionKeyId: true,
          encryptionIv:    true,
          content:         true,
          createdAt:       true,
        },
      });

    res.json({ success: true,
      status: 200, data: entries } satisfies SuccessResponse<EvidenceEntry[]>);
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
      fileUrl,
      fileSizeBytes,
      mimeType,
      encryptionIv,
      encryptionKeyId,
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

    const r     = AppDataSource.getRepository(EvidenceEntry);
    const entry = r.create({
      userId,
      sessionId:       sessionId       ?? null,
      type:            type            as EntityEvidenceType,
      content:         content         ?? null,
      fileUrl:         fileUrl         ?? null,
      fileSizeBytes:   fileSizeBytes   != null ? String(fileSizeBytes) : null,
      mimeType:        mimeType        ?? null,
      encryptionIv:    encryptionIv    ?? null,
      encryptionKeyId: encryptionKeyId ?? null,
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
      status: 200, data: entry as unknown as EvidenceResponse } satisfies SuccessResponse<EvidenceResponse>);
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

    if (title !== undefined) entry.title = title;
    if (content !== undefined) entry.content = content;

    const saved = await repo.save(entry);
    res.json({ success: true,
      status: 200, data: saved as unknown as EvidenceResponse } satisfies SuccessResponse<EvidenceResponse>);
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
    requireUserId(req);
    const file = req.file;
    if (!file) {
      next(makeHttpError(400, 'No file uploaded.'));
      return;
    }

    const fileUrl = `${req.protocol}://${req.get('host')}/uploads/${file.filename}`;

    const body: SuccessResponse<EvidenceUploadResponse> = {
      success: true,
      status: 200,
      data: {
        fileUrl,
        fileSizeBytes: file.size,
        mimeType: file.mimetype,
      },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ── POST /api/evidence/export-pdf ──────────────────────────────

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

    const exportsDir = path.resolve(__dirname, '../../public/exports');
    if (!fs.existsSync(exportsDir)) {
      fs.mkdirSync(exportsDir, { recursive: true });
    }

    const filename = `evidence-export-${crypto.randomUUID()}.pdf`;
    const filePath = path.join(exportsDir, filename);

    const doc = new PDFDocument({
      size: paperSize ?? 'A4',
      layout: orientation ?? 'portrait',
      margin: 40,
    });

    const writeStream = fs.createWriteStream(filePath);
    doc.pipe(writeStream);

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

      if (entry.title) {
        doc.fillColor('#242826')
          .font('Helvetica-Bold')
          .fontSize(10)
          .text(`Title: ${entry.title}`, 55, yPosition + 55);
      }

      if (entry.type === 'text') {
        doc.fillColor('#B03A3A')
          .font('Helvetica-Oblique')
          .fontSize(10)
          .text('[AES-256-GCM Encrypted Journal Content]', 55, yPosition + (entry.title ? 75 : 55));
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

    await new Promise<void>((resolve, reject) => {
      writeStream.on('finish', () => resolve());
      writeStream.on('error', (err) => reject(err));
    });

    const downloadUrl = `${req.protocol}://${req.get('host')}/exports/${filename}`;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    res.json({
      success: true,
      status: 200,
      data: { downloadUrl, expiresAt },
    });
  } catch (err) { next(err); }
}
