const PRODUCTION_API_ORIGIN = 'https://api.saferoam.app';

/**
 * Use the Angular development proxy on localhost and the dedicated API
 * subdomain everywhere else. Both production hosts share the saferoam.app
 * site, so SameSite=Strict cookies remain valid while CORS still enforces the
 * exact admin origin.
 */
export function apiOrigin(): string {
  if (typeof window === 'undefined') return PRODUCTION_API_ORIGIN;
  return ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? ''
    : PRODUCTION_API_ORIGIN;
}

export function apiUrl(path: string): string {
  return `${apiOrigin()}${path}`;
}
