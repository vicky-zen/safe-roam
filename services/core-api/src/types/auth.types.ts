/**
 * src/types/auth.types.ts
 *
 * Shared, strictly-typed domain types for the auth subsystem.
 * Imported by controller, middleware, and JWT utilities.
 */

// ── JWT payload ────────────────────────────────────────────────
/**
 * The shape of every SafeRoam access-token payload (RS256).
 *
 * `is_duress` is a first-class server-only JWT claim. Browser JavaScript
 * cannot read the HttpOnly cookie; the server dispatches the covert alert.
 */
export interface AccessTokenPayload {
  /** JWT subject — the user's UUID */
  sub: string;
  /** User's email (for quick access without a DB lookup) */
  email: string;
  /** Name (for personalised FCM notifications) */
  name: string;
  /** TRUE when the user logged in with their duress password */
  is_duress: boolean;
}
