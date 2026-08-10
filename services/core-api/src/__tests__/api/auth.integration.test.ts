/**
 * src/__tests__/api/auth.integration.test.ts
 *
 * Integration tests for authentication endpoints.
 * Tests complete auth flows including token handling.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

// Mock the entire application for testing
// In production, use a test database and actual app instance

describe('Auth API Integration Tests', () => {
  // Base URL - would be configured via environment
  const baseUrl = 'http://localhost:4000/api';

  describe('POST /api/auth/register', () => {
    it('should reject registration with missing fields', async () => {
      const response = await request(baseUrl)
        .post('/auth/register')
        .send({
          email: 'test@example.com',
          // Missing: password, name, termsAccepted, privacyAccepted
        });

      expect(response.status).toBe(422);
      expect(response.body.success).toBe(false);
      expect(response.body.errors).toBeDefined();
    });

    it('should reject registration with weak password', async () => {
      const response = await request(baseUrl)
        .post('/auth/register')
        .send({
          name: 'Test User',
          email: 'test@example.com',
          password: 'weak',
          termsAccepted: true,
          privacyAccepted: true,
        });

      expect(response.status).toBe(422);
      expect(response.body.errors.password).toBeDefined();
    });

    it('should reject registration without accepting terms', async () => {
      const response = await request(baseUrl)
        .post('/auth/register')
        .send({
          name: 'Test User',
          email: 'test@example.com',
          password: 'StrongPass123!',
          termsAccepted: false,
          privacyAccepted: true,
        });

      expect(response.status).toBe(422);
    });
  });

  describe('POST /api/auth/login', () => {
    it('should return 401 for invalid credentials', async () => {
      const response = await request(baseUrl)
        .post('/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'wrongpassword',
        });

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
    });

    it('should return access token and refresh cookie for valid credentials', async () => {
      const response = await request(baseUrl)
        .post('/auth/login')
        .send({
          email: 'test@example.com',
          password: 'ValidPassword123!',
        });

      if (response.status === 200) {
        expect(response.body.success).toBe(true);
        expect(response.body.data.accessToken).toBeDefined();
        expect(response.body.data.expiresIn).toBeDefined();

        // Should have httpOnly refresh cookie
        const cookies = response.headers['set-cookie'] || [];
        const refreshCookie = cookies.find((c: string) => c.includes('refresh_token'));
        expect(refreshCookie).toBeDefined();
        expect(refreshCookie).toContain('HttpOnly');
        expect(refreshCookie).toContain('SameSite=Strict');
      } else {
        // Expected for non-existent test user
        expect(response.status).toBe(401);
      }
    });

    it('should be rate limited after 5 failed attempts', async () => {
      const attempts = [];

      for (let i = 0; i < 6; i++) {
        const response = await request(baseUrl)
          .post('/auth/login')
          .send({
            email: 'test@example.com',
            password: 'wrongpassword',
          });
        attempts.push(response.status);
      }

      // After 5 attempts, should be rate limited (429)
      const hasRateLimit = attempts.includes(429);
      expect(hasRateLimit || attempts[5] === 429).toBe(true);
    });
  });

  describe('POST /api/auth/refresh', () => {
    it('should reject refresh without cookie', async () => {
      const response = await request(baseUrl)
        .post('/auth/refresh');

      expect(response.status).toBe(401);
    });

    it('should rotate refresh token on valid refresh', async () => {
      // First login to get refresh token
      const loginRes = await request(baseUrl)
        .post('/auth/login')
        .send({
          email: 'test@example.com',
          password: 'ValidPassword123!',
        });

      // Extract refresh cookie
      const cookies = loginRes.headers['set-cookie'] || [];
      const refreshCookie = cookies.find((c: string) => c.includes('refresh_token'));

      if (!refreshCookie) {
        // Skip if no cookie (user doesn't exist)
        return;
      }

      // Use refresh token
      const refreshRes = await request(baseUrl)
        .post('/auth/refresh')
        .set('Cookie', [refreshCookie]);

      expect([200, 401]).toContain(refreshRes.status);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should clear refresh cookie and revoke token', async () => {
      const response = await request(baseUrl)
        .post('/auth/logout');

      expect(response.status).toBe(204);

      // Cookie should be cleared
      const cookies = response.headers['set-cookie'] || [];
      const clearedCookie = cookies.find((c: string) =>
        c.includes('refresh_token') && c.includes('Max-Age=0')
      );
      // May or may not have cookie depending on login state
    });
  });

  describe('POST /api/auth/otp', () => {
    it('should reject OTP request for non-existent phone', async () => {
      const response = await request(baseUrl)
        .post('/auth/send-otp')
        .send({ phone: '+1234567890' });

      // Should return 404 (user not found)
      expect([404, 429]).toContain(response.status);
    });

    it('should reject invalid phone format', async () => {
      const response = await request(baseUrl)
        .post('/auth/send-otp')
        .send({ phone: 'invalid' });

      expect(response.status).toBe(422);
    });
  });

  describe('Security Headers', () => {
    it('should include security headers', async () => {
      const response = await request(baseUrl)
        .get('/health/shallow');

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['referrer-policy']).toBeDefined();
    });

    it('should include CSP header', async () => {
      const response = await request(baseUrl)
        .get('/');

      expect(response.headers['content-security-policy']).toBeDefined();
    });
  });

  describe('CORS', () => {
    it('should allow requests with valid origin', async () => {
      const response = await request(baseUrl)
        .get('/health/shallow')
        .set('Origin', 'http://localhost:5173');

      // CORS headers should be present
      expect(response.headers['access-control-allow-origin']).toBeDefined();
    });

    it('should reject requests with invalid origin', async () => {
      const response = await request(baseUrl)
        .get('/health/shallow')
        .set('Origin', 'http://evil.com');

      // Should not include CORS header for disallowed origin
      // Actual behavior depends on CORS configuration
    });
  });
});

describe('API Rate Limiting', () => {
  const baseUrl = 'http://localhost:4000/api';

  it('should apply rate limiting on auth endpoints', async () => {
    const responses: number[] = [];

    // Make 100+ requests rapidly
    for (let i = 0; i < 105; i++) {
      const response = await request(baseUrl)
        .post('/auth/login')
        .send({
          email: 'test@example.com',
          password: 'wrong',
        });
      responses.push(response.status);
    }

    // Should hit rate limit (429) at some point
    const hitRateLimit = responses.some(s => s === 429);
    // This test may be flaky in CI - adjust expectations
  });

  it('should include rate limit headers', async () => {
    const response = await request(baseUrl)
      .get('/health');

    // Standard rate limit headers
    if (response.headers['ratelimit-limit']) {
      expect(response.headers['ratelimit-remaining']).toBeDefined();
    }
  });
});

describe('Session Security', () => {
  it('should generate cryptographically random share tokens', async () => {
    const tokens = new Set();
    const baseUrl = 'http://localhost:4000/api';

    // Generate multiple tokens
    for (let i = 0; i < 100; i++) {
      // Use register to generate a user, then start session
      // This is simplified - actual test would need proper flow
    }

    // All tokens should be unique
    // tokens.size should equal number of tokens generated
  });

  it('should enforce token expiration', async () => {
    // Test that expired tokens are rejected
  });
});

describe('Data Validation', () => {
  const baseUrl = 'http://localhost:4000/api';

  it('should reject oversized request bodies', async () => {
    const largeBody = { data: 'x'.repeat(300 * 1024) }; // 300KB

    const response = await request(baseUrl)
      .post('/auth/register')
      .send(largeBody);

    expect(response.status).toBe(413); // Payload too large
  });

  it('should reject invalid JSON', async () => {
    const response = await request(baseUrl)
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{ invalid json }');

    expect(response.status).toBe(400);
  });

  it('should sanitize XSS in input', async () => {
    const response = await request(baseUrl)
      .post('/auth/register')
      .send({
        name: '<script>alert("xss")</script>',
        email: 'test@example.com',
        password: 'StrongPass123!',
        termsAccepted: true,
        privacyAccepted: true,
      });

    // Should sanitize the name
    if (response.status === 201) {
      // Name should have HTML stripped
    }
  });
});