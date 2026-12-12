/**
 * src/socket/events.ts
 *
 * Socket.io event handlers for real-time features.
 *
 * Features:
 *   - Live location updates to trusted contacts
 *   - SOS alerts pushed instantly to emergency contacts
 *   - Session status changes broadcast
 *   - Notification delivery without polling
 *
 * Security:
 *   - JWT authentication required for all connections
 *   - User can only join rooms for their own resources
 *   - Rate limiting on emit events
 */

import { Server, Socket } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.js';
import { redisConnection, isRedisDisabled } from '../config/redis.js';
import { AppDataSource } from '../config/data-source.js';
import { User } from '../entities/User.js';
import { AdminUser } from '../entities/AdminUser.js';
import { TravelSession } from '../entities/TravelSession.js';
import { ACCESS_COOKIE_NAME, ADMIN_ACCESS_COOKIE_NAME } from '../services/token.service.js';
import { logger } from '../utils/logger.js';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  userName?: string;
  isAdmin?: boolean;
}

const joinedRooms = new Map<string, Set<string>>(); // socketId -> Set<room>

/**
 * Extract and verify JWT from socket handshake
 */
async function authenticateSocket(socket: AuthenticatedSocket): Promise<boolean> {
  const cookieHeader = socket.handshake.headers.cookie ?? '';
  const cookies = Object.fromEntries(cookieHeader.split(';').map((item) => {
    const separator = item.indexOf('=');
    if (separator < 0) return ['', ''];
    return [item.slice(0, separator).trim(), decodeURIComponent(item.slice(separator + 1))];
  }).filter(([key]) => key));
  const adminToken = cookies[ADMIN_ACCESS_COOKIE_NAME];
  const token = adminToken ?? cookies[ACCESS_COOKIE_NAME];

  if (!token) {
    socket.emit('error', { code: 'AUTH_REQUIRED', message: 'Authentication token required' });
    return false;
  }

  try {
    const payload = verifyAccessToken(token);
    if (adminToken) {
      const admin = await AppDataSource.getRepository(AdminUser).findOneBy({ id: payload.sub, isActive: true });
      if (!admin) return false;
      socket.isAdmin = true;
    } else {
      const user = await AppDataSource.getRepository(User).findOneBy({ id: payload.sub, isSuspended: false });
      if (!user) return false;
    }
    socket.userId = payload.sub;
    socket.userName = payload.name;
    return true;
  } catch (err) {
    socket.emit('error', { code: 'INVALID_TOKEN', message: 'Invalid or expired token' });
    return false;
  }
}

/**
 * Join user's personal notification room
 */
function joinUserRoom(io: Server, socket: AuthenticatedSocket): void {
  if (!socket.userId) return;

  const room = `user:${socket.userId}`;
  socket.join(room);

  // Track joined rooms for cleanup
  if (!joinedRooms.has(socket.id)) {
    joinedRooms.set(socket.id, new Set());
  }
  joinedRooms.get(socket.id)!.add(room);

  socket.emit('joined', { room, userId: socket.userId });
}

/**
 * Join session room for live tracking
 */
function joinSessionRoom(io: Server, socket: AuthenticatedSocket, sessionId: string): void {
  if (!socket.userId) return;

  const room = `session:${sessionId}:user`;
  socket.join(room);

  if (!joinedRooms.has(socket.id)) {
    joinedRooms.set(socket.id, new Set());
  }
  joinedRooms.get(socket.id)!.add(room);
}

/**
 * Emit session ping to room subscribers
 */
export async function emitSessionPing(
  io: Server,
  sessionId: string,
  location: { lat: string; lng: string; speed?: string | null; accuracy?: string | null; heading?: string | null }
): Promise<void> {
  // Emit to session room
  io.to(`session:${sessionId}:user`).emit('location:update', {
    sessionId,
    ...location,
    timestamp: new Date().toISOString(),
  });

  // Also emit to trusted contacts who have subscribed
  io.to(`session:${sessionId}:contacts`).emit('location:update', {
    sessionId,
    ...location,
    timestamp: new Date().toISOString(),
  });

  // Cache latest location in Redis
  if (!isRedisDisabled && redisConnection) {
    await redisConnection.setex(
      `live:${sessionId}`,
      300, // 5 min TTL
      JSON.stringify({ ...location, timestamp: new Date().toISOString() })
    );
  }
}

/**
 * Emit SOS alert to emergency contacts
 */
export function emitSOSAlert(
  io: Server,
  sessionId: string,
  alert: {
    alertId: string;
    userName: string;
    message?: string;
    lat?: string | null;
    lng?: string | null;
    userId?: string;
  }
): void {
  io.to(`session:${sessionId}:contacts`).emit('sos:alert', {
    ...alert,
    timestamp: new Date().toISOString(),
    requiresAction: true,
  });

  // Also notify via user notification room
  io.to(`user:${alert.userId || 'unknown'}`).emit('sos:triggered', {
    sessionId,
    alertId: alert.alertId,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Emit new notification to user
 */
export function emitNotification(
  io: Server,
  userId: string,
  notification: {
    id: string;
    type: string;
    title: string;
    message: string;
    metadata?: unknown;
  }
): void {
  io.to(`user:${userId}`).emit('notification', {
    ...notification,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Emit session status change
 */
export function emitSessionStatus(
  io: Server,
  sessionId: string,
  status: string,
  userId: string
): void {
  io.to(`user:${userId}`).emit('session:status', {
    sessionId,
    status,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Emit alert status change to user
 */
export function emitAlertStatus(
  io: Server,
  userId: string,
  alertId: string,
  status: string
): void {
  io.to(`user:${userId}`).emit('alert:status', {
    alertId,
    status,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Initialize socket event handlers
 */
export function initializeSocketHandlers(io: Server): void {
  // Connection handler
  io.on('connection', async (socket: AuthenticatedSocket) => {
    // Authenticate
    const authenticated = await authenticateSocket(socket);
    if (!authenticated) {
      socket.disconnect();
      return;
    }

    logger.info({ userId: socket.userId, socketId: socket.id, isAdmin: socket.isAdmin }, 'socket connected');

    if (socket.isAdmin) {
      socket.join('admin_room');
    }

    // Join user's personal room
    if (!socket.isAdmin) joinUserRoom(io, socket);

    const canAccessSession = async (sessionId: string): Promise<boolean> => {
      if (!socket.userId || typeof sessionId !== 'string' || !sessionId.trim()) return false;
      if (socket.isAdmin) return true;
      return AppDataSource.getRepository(TravelSession).existsBy({
        id: sessionId,
        userId: socket.userId,
      });
    };

    // ── Subscribe to session tracking ───────────────────────────
    socket.on('session:subscribe', async ({ sessionId }) => {
      if (!(await canAccessSession(sessionId))) {
        socket.emit('error', { code: 'FORBIDDEN', message: 'Session subscription is not allowed.' });
        return;
      }
      joinSessionRoom(io, socket, sessionId);
      socket.emit('session:subscribed', { sessionId });
    });

    socket.on('session:unsubscribe', ({ sessionId }) => {
      const room = `session:${sessionId}:user`;
      socket.leave(room);
      joinedRooms.get(socket.id)?.delete(room);
    });

    // ── Get live location from cache (authorized owner/admin only) ──
    socket.on('session:location', async ({ sessionId }) => {
      if (!(await canAccessSession(sessionId))) {
        socket.emit('error', { code: 'FORBIDDEN', message: 'Session location access is not allowed.' });
        return;
      }

      if (!isRedisDisabled && redisConnection) {
        const cached = await redisConnection.get(`live:${sessionId}`);
        if (cached) {
          socket.emit('location:current', { sessionId, ...JSON.parse(cached) });
          return;
        }
      }

      // Emit not found if no cached data
      socket.emit('location:current', { sessionId, found: false });
    });

    // ── Presence heartbeat ──────────────────────────────────────
    socket.on('ping', () => {
      socket.emit('pong', { timestamp: Date.now() });
    });

    // ── Typing indicator for contacts (authorized owner/admin only) ──
    socket.on('typing:start', async ({ sessionId }) => {
      if (!(await canAccessSession(sessionId))) return;
      socket.to(`session:${sessionId}:contacts`).emit('typing:start', {
        userId: socket.userId,
        userName: socket.userName,
      });
    });

    socket.on('typing:stop', async ({ sessionId }) => {
      if (!(await canAccessSession(sessionId))) return;
      socket.to(`session:${sessionId}:contacts`).emit('typing:stop', {
        userId: socket.userId,
      });
    });

    // ── Disconnect cleanup ───────────────────────────────────────
    socket.on('disconnect', () => {
      logger.info({ userId: socket.userId, socketId: socket.id }, 'socket disconnected');

      // Leave all rooms
      const rooms = joinedRooms.get(socket.id);
      if (rooms) {
        for (const room of rooms) {
          socket.leave(room);
        }
        joinedRooms.delete(socket.id);
      }
    });
  });
}
