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
 * `is_duress` is a first-class JWT claim — React reads it on
 * mount and silently renders the identical UI while firing a
 * background FCM data-only alert (Architecture Mandate §4.3).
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

// ── Database row types ─────────────────────────────────────────

/** Row returned by the users table for auth purposes */
export interface UserAuthRow {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  password_hash: string;
  duress_hash: string | null;
  is_suspended: boolean;
  suspension_reason: string | null;
}

// ── Request body types ─────────────────────────────────────────

export interface RegisterBody {
  name: string;
  email: string;
  phone?: string;
  password: string;
  /** Optional duress password. When provided it is hashed and stored
   *  as duress_hash.  The user can log in with this later to silently
   *  trigger the escalation chain while appearing "normal". */
  duressPassword?: string;
}

export interface LoginBody {
  email: string;
  password: string;
}

// ── Token pair returned to the client ─────────────────────────

export interface AuthTokenPair {
  /** Short-lived RS256 JWT — React stores this in memory ONLY */
  accessToken: string;
  /** Opaque random token — set as httpOnly SameSite=Strict cookie */
  refreshToken: string;
  expiresIn: number; // seconds
}
