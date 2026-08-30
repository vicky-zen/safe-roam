import { Server } from 'socket.io';
import type http from 'http';
import { initializeSocketHandlers } from '../socket/events.js';
import { redisConnection, isRedisDisabled } from './redis.js';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let io: Server | null = null;

export function initSocket(server: http.Server): Server {
  io = new Server(server, {
    cors: {
      origin: [...env.ALLOWED_ORIGINS],
      methods: ['GET', 'POST'],
      credentials: true,
    },
    // Performance optimizations
    pingTimeout: 60000,
    pingInterval: 25000,
    // Compression
    httpCompression: true,
    // transports: ['websocket', 'polling'],
    transports: ['websocket'],
    // Path for socket.io
    path: '/api/socket.io',
  });

  // Initialize event handlers
  initializeSocketHandlers(io);

  logger.info({ path: '/api/socket.io' }, 'Socket.IO server initialized');

  return io;
}

/**
 * Global emit functions for use in controllers and services
 */
export function emitToUser(userId: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export function emitToSession(sessionId: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`session:${sessionId}:user`).emit(event, payload);
}

export function emitToSessionContacts(sessionId: string, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`session:${sessionId}:contacts`).emit(event, payload);
}

export function emitToAdmins(event: string, payload: unknown): void {
  if (!io) return;
  io.to('admin_room').emit(event, payload);
}

export function emitToAll(event: string, payload: unknown): void {
  if (!io) return;
  io.emit(event, payload);
}

/**
 * Get all connected socket IDs for a user
 */
export function getUserSocketIds(userId: string): string[] {
  if (!io) return [];
  const room = io.sockets.adapter.rooms.get(`user:${userId}`);
  return room ? Array.from(room) : [];
}

/**
 * Get connected socket count
 */
export function getConnectedCount(): number {
  if (!io) return 0;
  return io.engine.clientsCount;
}

/**
 * Get or set live location from cache
 */
export async function getCachedLocation(sessionId: string): Promise<unknown | null> {
  if (isRedisDisabled || !redisConnection) return null;
  return redisConnection.get(`live:${sessionId}`).then(v => v ? JSON.parse(v) : null);
}

export async function setCachedLocation(sessionId: string, location: unknown, ttlSeconds = 300): Promise<void> {
  if (isRedisDisabled || !redisConnection) return;
  await redisConnection.setex(`live:${sessionId}`, ttlSeconds, JSON.stringify(location));
}
