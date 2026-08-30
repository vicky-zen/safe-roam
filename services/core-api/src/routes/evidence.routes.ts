/**
 * src/routes/evidence.routes.ts
 *
 *   GET  /api/evidence              — list all evidence for user
 *   GET  /api/evidence?sessionId=x  — list evidence for a session
 *   POST /api/evidence              — store new evidence entry
 *
 * All routes require JWT authentication.
 */

import { Router, type IRouter } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { uploadMiddleware } from '../middleware/upload.middleware.js';
import {
  getEvidence,
  createEvidence,
  getEvidenceDetails,
  updateEvidenceText,
  deleteEvidence,
  uploadEvidenceFile,
  exportEvidencePdf,
  validateUpdateEvidence,
  validateExportPdf,
  downloadEvidence,
  downloadEvidenceExport,
} from '../controllers/evidence.controller.js';

const router: IRouter = Router();

router.get('/download/:id', downloadEvidence);
router.get('/download-export/:token', downloadEvidenceExport);

router.use(authMiddleware);

router.get('/',            getEvidence);
router.post('/',           createEvidence);
router.post('/upload',     uploadMiddleware.single('file'), uploadEvidenceFile);
router.post('/export-pdf', validateExportPdf, exportEvidencePdf);
router.get('/:id',         getEvidenceDetails);
router.put('/:id',         validateUpdateEvidence, updateEvidenceText);
router.delete('/:id',      deleteEvidence);

export default router;
