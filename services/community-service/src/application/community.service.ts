import crypto from 'node:crypto';
import {
  buildCursorPage,
  KAFKA_TOPICS,
  NotFoundError,
  ValidationError,
  type CursorPage,
  type OutboxStore,
} from '@saferoam/contracts';
import {
  ALLOWED_ZONE_CATEGORIES,
  type CommunityRepository,
  type ListZonesOptions,
  type PublicZoneProjection,
} from '../domain/models.js';

export class CommunityApplicationService {
  constructor(
    private readonly repo: CommunityRepository,
    private readonly outbox: OutboxStore
  ) {}

  public async listZones(options?: ListZonesOptions): Promise<CursorPage<PublicZoneProjection>> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50) || 50, 1), 100);
    const rows = await this.repo.listZones({ ...options, limit });
    return buildCursorPage(rows, limit, (z) => ({ ts: z.createdAt, id: z.id }));
  }

  public async reportZone(
    userId: string,
    input: {
      lat?: number;
      lng?: number;
      radiusMeters?: number;
      title?: string | null;
      description?: string | null;
      category?: string;
    },
    traceparent?: string
  ): Promise<PublicZoneProjection> {
    if (typeof input.lat !== 'number' || typeof input.lng !== 'number') {
      throw new ValidationError('Valid numeric lat and lng coordinates are required.');
    }
    const category = ALLOWED_ZONE_CATEGORIES.has(String(input.category)) ? String(input.category) : 'other';
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const zone: PublicZoneProjection = {
      id,
      lat: String(input.lat),
      lng: String(input.lng),
      radiusMeters: Math.min(Math.max(Number(input.radiusMeters) || 100, 25), 2000),
      title: input.title ? String(input.title).slice(0, 100) : null,
      description: input.description ? String(input.description).slice(0, 1000) : null,
      category,
      voteCount: 0,
      verificationStatus: 'pending',
      createdAt: now,
    };

    await this.repo.createZone(zone, userId);
    await this.outbox.enqueue(
      'community-service',
      KAFKA_TOPICS.AUDIT_EVENTS,
      'zone.reported',
      'unsafe_zone',
      id,
      {
        actorId: userId,
        actorRole: 'user',
        action: 'zone.report',
        resourceType: 'unsafe_zone',
        resourceId: id,
        outcome: 'success',
      },
      `zone:report:${id}`,
      traceparent
    );
    return zone;
  }

  public async voteZone(userId: string, zoneId: string) {
    const result = await this.repo.recordVote(zoneId, userId);
    if (!result) throw new NotFoundError('Zone report not found.');
    return result;
  }

  public async flagZone(userId: string, zoneId: string, traceparent?: string) {
    const zone = await this.repo.findZoneById(zoneId);
    if (!zone) throw new NotFoundError('Zone report not found.');
    await this.outbox.enqueue(
      'community-service',
      KAFKA_TOPICS.COMMUNITY_ZONE_FLAGGED,
      'zone.flagged',
      'unsafe_zone',
      zone.id,
      { zoneId: zone.id, flaggedByUserId: userId },
      `zone:flag:${zone.id}:${userId}`,
      traceparent
    );
    return { flagged: true };
  }
}
