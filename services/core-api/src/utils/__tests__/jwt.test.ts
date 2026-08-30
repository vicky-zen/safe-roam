/**
 * src/utils/__tests__/jwt.test.ts
 *
 * Unit tests for JWT utilities.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as jwt from 'jsonwebtoken';
import { generateKeyPairSync } from 'crypto';

describe('JWT Utils', () => {
  // Mock environment
  const invalidFixturePrivateKey = `-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEApJrxCq4vJTLK7lLO4w8Q3k6s8xqT3c8aVbWwUPL5dQ2Y3N
YfKqP3mT7x2p8b9LhV2Y5W8X7kT1w3R9qU6mX4Y8Z2vL5P6dC3A1bE9fG8H2iJ
4kL6nO8pQ9rS2tU3vW4xY5zA6bC7dE8fG9hI0jJ1kK2lL3mM4nN5oO6pP7qQ8r
R9sT0uU1vV2wW3xX4yY5zZ6aA7bB8cC9dD0eE1fF2gG3hH4iI5jJ6kK7lL8mM9n
N0oO1pP2qQ3rR4sS5tT6uU7vV8wW9xX0yY1zZ2A3aB4bC5cD6dE7eF8fG9gH0h
H1iI2jI3jJ4kK5lL6mM7nN8nO0oP1pP2qQ3rR4sS5tT6uU7vV8wW9xX0yY1zZ2A
3aB4bC5cD6dE7eF8fG9gH0hH1iI2jI3jJ4kK5lL6mM7nN0nO1oO2pP3qQ4rR5sS
6tT7uU8vV9wW0xX1yY2zZ3aA4bB5cC6dD7eE8fF9gG0hH1iI2jI3jJ4kK5lL6mM
7nN0nO1oO2pP3qQ4rR5sS6tT7uU8vV9wW0xX1yY2zZ3A4aB5bC6cD7dE8eF9fG
G0hH1iI2jI3jJ4kK5lL6mM7nN0nO1oO2pP3qQ4rR5sS6tT7uU8vV9wW0xX1yY2z
wIDAQAB
-----END RSA PRIVATE KEY-----`;

const invalidFixturePublicKey = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApJrxCq4vJTLK7lLO4w
8Q3k6s8xqT3c8aVbWwUPL5dQ2Y3NYfKqP3mT7x2p8b9LhV2Y5W8X7kT1w3R9qU
6mX4Y8Z2vL5P6dC3A1bE9fG8H2iJ4kL6nO8pQ9rS2tU3vW4xY5zA6bC7dE8fG9h
I0jJ1kK2lL3mM4nN5oO6pP7qQ8rR9sT0uU1vV2wW3xX4yY5zZ6aA7bB8cC9dD0e
E1fF2gG3hH4iI5jJ6kK7lL8mM9nN0oO1pP2qQ3rR4sS5tT6uU7vV8wW9xX0yY1z
Z2A3aB4bC5cD6dE7eF8fG9gH0hH1iI2jI3jJ4kK5lL6mM7nN0nO1oO2pP3qQ4rR5
sS6tT7uU8vV9wW0xX1yY2zZ2aA3bB4cC5dD6eE7fF8gG9hH0iI1jJ2kK3lL4mM5
nN6oO7pP8qQ9rR0sS1tT2uU3vV4wW5xX6yY7zZ8aA9bB0cC1dD2eE3fF4gG5hH6
iI7jJ8kK9lL0mM1nN2oO3pP4qQ5rR6sS7tT8uU9vV0wW1xX2yY3zZ4aA5bB6cC7
dD8eE9fF0gG1hH2iI3jJ4kK5lL6mM7nN8nO0oP1pP2qQ3rR4sS5tT6uU7vV8wW
9xX0yY1zZ2A3aB4bC5cD6dE7eF8fG9gH0hH1iI2jI3jJ4kK5lL6mM7nN0nO1oO2
pP3qQ4rR5sS6tT7uU8vV9wW0xX1yY2zZ3A4aB5bC6cD7dE8eF9fGG0hH1iI2jI3
jJ4kK5lL6mM7nN0nO1oO2pP3qQ4rR5sS6tT7uU8vV9wW0xX1yY2zZ3A4aB5bC6c
D7dE8eF9fGG0hH1iI2jI3jJ4kK5lL6mM7nN0nO1oO2pP3qQ4rR5sS6tT7uU8vV9
wIDAQAB
-----END PUBLIC KEY-----`;

  void invalidFixturePrivateKey;
  void invalidFixturePublicKey;
  const generatedKeyPair = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const mockPrivateKey = generatedKeyPair.privateKey;
  const mockPublicKey = generatedKeyPair.publicKey;

  // Test payload
  const testPayload = {
    sub: 'user-uuid-12345',
    email: 'test@example.com',
    name: 'Test User',
    is_duress: false,
  };

  describe('Token Signing', () => {
    it('should sign a valid access token with RS256', () => {
      const token = jwt.sign(
        testPayload,
        mockPrivateKey,
        {
          algorithm: 'RS256',
          expiresIn: 900, // 15 min
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        }
      );

      expect(typeof token).toBe('string');
      expect(token.split('.').length).toBe(3); // JWT format: header.payload.signature
    });

    it('should set correct expiration', () => {
      const expiresIn = 900;
      const token = jwt.sign(
        testPayload,
        mockPrivateKey,
        {
          algorithm: 'RS256',
          expiresIn,
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        }
      );

      const decoded = jwt.decode(token) as any;
      const now = Math.floor(Date.now() / 1000);

      expect(decoded.exp).toBeGreaterThan(now);
      expect(decoded.exp - now).toBeCloseTo(expiresIn, 0);
    });

    it('should include custom claims', () => {
      const token = jwt.sign(
        testPayload,
        mockPrivateKey,
        {
          algorithm: 'RS256',
          expiresIn: 900,
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        }
      );

      const decoded = jwt.decode(token) as any;
      expect(decoded.sub).toBe(testPayload.sub);
      expect(decoded.email).toBe(testPayload.email);
      expect(decoded.name).toBe(testPayload.name);
      expect(decoded.is_duress).toBe(false);
      expect(decoded.iss).toBe('saferoam-api');
      expect(decoded.aud).toBe('saferoam-client');
    });
  });

  describe('Token Verification', () => {
    it('should verify a valid token', () => {
      const token = jwt.sign(testPayload, mockPrivateKey, {
        algorithm: 'RS256',
        expiresIn: 900,
        issuer: 'saferoam-api',
        audience: 'saferoam-client',
      });

      const decoded = jwt.verify(token, mockPublicKey, {
        algorithms: ['RS256'],
        issuer: 'saferoam-api',
        audience: 'saferoam-client',
      });

      expect((decoded as any).sub).toBe(testPayload.sub);
    });

    it('should reject expired tokens', () => {
      const token = jwt.sign(testPayload, mockPrivateKey, {
        algorithm: 'RS256',
        expiresIn: -10, // Already expired
        issuer: 'saferoam-api',
        audience: 'saferoam-client',
      });

      expect(() => {
        jwt.verify(token, mockPublicKey, {
          algorithms: ['RS256'],
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        });
      }).toThrow(jwt.TokenExpiredError);
    });

    it('should reject tokens with wrong issuer', () => {
      const token = jwt.sign(testPayload, mockPrivateKey, {
        algorithm: 'RS256',
        expiresIn: 900,
        issuer: 'wrong-issuer',
        audience: 'saferoam-client',
      });

      expect(() => {
        jwt.verify(token, mockPublicKey, {
          algorithms: ['RS256'],
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        });
      }).toThrow(jwt.JsonWebTokenError);
    });

    it('should reject tokens with wrong audience', () => {
      const token = jwt.sign(testPayload, mockPrivateKey, {
        algorithm: 'RS256',
        expiresIn: 900,
        issuer: 'saferoam-api',
        audience: 'wrong-audience',
      });

      expect(() => {
        jwt.verify(token, mockPublicKey, {
          algorithms: ['RS256'],
          issuer: 'saferoam-api',
          audience: 'saferoam-client',
        });
      }).toThrow(jwt.JsonWebTokenError);
    });

    it('should reject tokens signed with different algorithm', () => {
      const token = jwt.sign(testPayload, 'attacker-controlled-symmetric-secret', {
        algorithm: 'HS256', // Wrong algorithm
        expiresIn: 900,
      });

      expect(() => {
        jwt.verify(token, mockPublicKey, {
          algorithms: ['RS256'],
        });
      }).toThrow(jwt.JsonWebTokenError);
    });
  });
});

describe('JWT Security Properties', () => {
  const generatedKeyPair = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const mockPrivateKey = generatedKeyPair.privateKey;
  const mockPublicKey = generatedKeyPair.publicKey;

  it('should prevent algorithm confusion attacks', () => {
    // Attacker tries to use HS256 with the public key
    const maliciousPayload = {
      sub: 'attacker',
      admin: true,
    };

    const maliciousToken = jwt.sign(maliciousPayload, mockPublicKey, {
      algorithm: 'HS256',
      expiresIn: 900,
    });

    // Verification should fail because we explicitly allow only RS256
    expect(() => {
      jwt.verify(maliciousToken, mockPublicKey, {
        algorithms: ['RS256'],
      });
    }).toThrow();
  });

  it('should support token revocation tracking with jti', () => {
    // Tokens should include jti for revocation tracking
    const jti = 'unique-token-id-' + Date.now();
    const token = jwt.sign(
      {
        sub: 'user-123',
        jti,
      },
      mockPrivateKey,
      {
        algorithm: 'RS256',
        expiresIn: 900,
      }
    );

    const decoded = jwt.decode(token) as any;
    expect(decoded.jti).toBe(jti);
  });
});
