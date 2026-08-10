/**
 * src/types/express.d.ts
 *
 * Augments the Express Request type to carry the authenticated User
 * entity after the `authenticate` middleware resolves the JWT.
 *
 * Usage in any controller:
 *   const user = req.user!;  // safe after authenticate middleware
 */

import type { User } from '../entities/User.js';
import type { AdminUser } from '../entities/AdminUser.js';

declare global {
  namespace Express {
    interface Request {
      user?: Pick<User, 'id' | 'email' | 'name' | 'isSuspended'>;
      admin?: Pick<AdminUser, 'id' | 'email' | 'name' | 'role' | 'isActive'>;
    }
  }
}
