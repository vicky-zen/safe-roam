// Health routes - GET /api/health/*

import { Router, type IRouter } from 'express';
import { getHealth, liveness, readiness, shallowHealth, detailedHealth } from '../controllers/health.controller.js';

const router: IRouter = Router();

// Main health check
router.get('/',                    getHealth);

// Kubernetes probes
router.get('/shallow',            shallowHealth);  // Fast check, no deps
router.get('/live',               liveness);       // Liveness probe
router.get('/ready',              readiness);       // Readiness probe

// Detailed diagnostics
router.get('/detailed',            detailedHealth); // Full system info

export default router;