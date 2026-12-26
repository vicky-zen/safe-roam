import { describe, expect, it } from 'vitest';
import { apiOrigin, apiUrl } from './api-origin';
import { environment } from '../../environments/environment';

describe('api-origin', () => {
  it('strips trailing slash from environment.apiOrigin and builds full URL', () => {
    const expectedBase = environment.apiOrigin.replace(/\/$/, '');
    expect(apiOrigin()).toBe(expectedBase);
    expect(apiUrl('/api/v1/admin/health')).toBe(`${expectedBase}/api/v1/admin/health`);
  });
});
