import { isDevMode } from '@angular/core';

const PRODUCTION_API_ORIGIN = 'https://api.saferoam.app';

/**
 * Development builds always use the Angular proxy, including when the dev
 * server is opened through a LAN hostname or IP address. Production builds
 * use the dedicated same-site API origin.
 */
export function apiOrigin(): string {
  return isDevMode() ? '' : PRODUCTION_API_ORIGIN;
}

export function apiUrl(path: string): string {
  return `${apiOrigin()}${path}`;
}
