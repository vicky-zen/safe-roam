import { environment } from '../../environments/environment';

/**
 * API routing is selected exclusively by the generated environment module.
 */
export function apiOrigin(): string {
  return environment.apiOrigin.replace(/\/$/, '');
}

export function apiUrl(path: string): string {
  return `${apiOrigin()}${path}`;
}
