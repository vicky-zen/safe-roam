import { describe, it, expect } from 'vitest';
import {
  hashPassword,
  validatePasswordStrength,
  isPasswordExpired,
  verifyTotpToken,
  generateTotpSetup,
} from './security.js';

describe('Security Utils', () => {
  describe('Password Hashing', () => {
    it('should hash a password with Argon2id and verify successfully', async () => {
      const password = 'SecurePassword123!';
      const hash = await hashPassword(password);
      
      expect(hash).toContain('$argon2id');
      
      // Simulate verifying
      const argon2 = await import('argon2');
      const isValid = await argon2.verify(hash, password);
      expect(isValid).toBe(true);
    });
  });

  describe('Password Strength Validation', () => {
    it('should pass strong passwords', () => {
      expect(() => validatePasswordStrength('Strong123!')).not.toThrow();
    });

    it('should throw error for short passwords', () => {
      expect(() => validatePasswordStrength('Short1!')).toThrow(/between 8 and 72/);
    });

    it('should throw error if missing uppercase', () => {
      expect(() => validatePasswordStrength('lowercase123!')).toThrow(/uppercase/);
    });

    it('should throw error if missing lowercase', () => {
      expect(() => validatePasswordStrength('UPPERCASE123!')).toThrow(/lowercase/);
    });

    it('should throw error if missing digit', () => {
      expect(() => validatePasswordStrength('NoDigitsHere!')).toThrow(/number/);
    });

    it('should throw error if missing special char', () => {
      expect(() => validatePasswordStrength('NoSpecialChars123')).toThrow(/special character/);
    });
  });

  describe('Password Expiration', () => {
    it('should return false if password changed recently', () => {
      const now = new Date();
      const changedRecent = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000); // 10 days ago
      expect(isPasswordExpired(changedRecent, now)).toBe(false);
    });

    it('should return true if password changed > 90 days ago', () => {
      const now = new Date();
      const changedOld = new Date(now.getTime() - 95 * 24 * 60 * 60 * 1000); // 95 days ago
      expect(isPasswordExpired(changedOld, now)).toBe(true);
    });
  });

  describe('TOTP 2FA Helpers', () => {
    it('should generate TOTP setup successfully', async () => {
      const result = await generateTotpSetup('test@saferoam.com');
      
      expect(result.secret).toBeDefined();
      expect(result.qrCodeUrl).toContain('data:image/png');
    });

    it('should verify correct TOTP token', () => {
      const secret = 'NBSWY3DPEB3W64TBNQ'; // standard secret
      const { authenticator } = require('otplib');
      const token = authenticator.generate(secret);
      
      expect(verifyTotpToken(token, secret)).toBe(true);
    });
  });
});
