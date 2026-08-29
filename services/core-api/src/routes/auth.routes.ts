// Auth route definitions with rate limit protection

import { Router, type IRouter } from 'express';
import { strictLimiter }   from '../middleware/rateLimiter.js';
import { authMiddleware }  from '../middleware/auth.middleware.js';
import {
  register,
  login,
  refresh,
  logout,
  logoutAll,
  health,
  sendOtp,
  verifyOtp,
  resendOtp,
  forgotPassword,
  resetPassword,
  csrfToken,
} from '../controllers/auth.controller.js';
import {
  updateDuressPassword,
  removeDuressPassword,
} from '../controllers/users.controller.js';

const router: IRouter = Router();

// Public endpoints
router.post('/register',        strictLimiter, register);
router.post('/login',           strictLimiter, login);
router.post('/refresh',         refresh);
router.post('/logout',          logout);
router.get('/csrf',             csrfToken);

// OTP endpoints (public)
router.post('/send-otp',        strictLimiter, sendOtp);
router.post('/verify-otp',      strictLimiter, verifyOtp);
router.post('/resend-otp',      strictLimiter, resendOtp);

// Password recovery (public)
router.post('/forgot-password', strictLimiter, forgotPassword);
router.post('/reset-password',  strictLimiter, resetPassword);

// Protected endpoints (requires RS256 access cookie)
router.get('/health',            authMiddleware, health);
router.post('/logout-all',      authMiddleware, logoutAll);
router.put('/duress-password',   authMiddleware, updateDuressPassword);
router.delete('/duress-password', authMiddleware, removeDuressPassword);

export default router;
