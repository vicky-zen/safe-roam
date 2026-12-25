import { decodeCursor, type SqlExecutor } from '@saferoam/contracts';
import {
  VERIFICATION_VOTE_THRESHOLD,
  type CommunityRepository,
  type ListZonesOptions,
  type PublicZoneProjection,
  type ZoneVerificationStatus,
} from '../domain/models.js';

interface ZoneRow {
  id: string;
  lat: string;
  lng: string;
  radius_meters: number;
  title: string | null;
  description: string | null;
  category: string;
  vote_count: number;
  verification_status: ZoneVerificationStatus;
  created_at: string;
}

function mapZoneRow(r: ZoneRow): PublicZoneProjection {
  return {
    id: r.id,
    lat: r.lat,
    lng: r.lng,
    radiusMeters: r.radius_meters,
    title: r.title,
    description: r.description,
    category: r.category,
    voteCount: r.vote_count,
    verificationStatus: r.verification_status,
    createdAt: r.created_at,
  };
}

export class PostgresCommunityRepository implements CommunityRepository {
  constructor(private readonly db: SqlExecutor) {}

  public async listZones(options?: ListZonesOptions): Promise<PublicZoneProjection[]> {
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50) || 50, 1), 100);
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (options?.status) {
      params.push(options.status);
      clauses.push(`z.verification_status = $${params.length}`);
    }
    if (options?.reporterUserId) {
      params.push(options.reporterUserId);
      clauses.push(
        `EXISTS (SELECT 1 FROM zone_reporter_audit r WHERE r.zone_id = z.id AND r.reporter_user_id = $${params.length})`
      );
    }
    if (options?.cursor) {
      const cur = decodeCursor(options.cursor);
      params.push(cur.ts, cur.id);
      clauses.push(`(z.created_at, z.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
    }
    params.push(limit + 1);
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<ZoneRow>(
      `SELECT z.* FROM unsafe_zones z ${whereSql} ORDER BY z.created_at DESC, z.id DESC LIMIT $${params.length}`,
      params
    );
    return res.rows.map(mapZoneRow);
  }

  public async countZones(options?: {
    readonly status?: ZoneVerificationStatus;
    readonly reporterUserId?: string;
  }): Promise<number> {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (options?.status) {
      params.push(options.status);
      clauses.push(`z.verification_status = $${params.length}`);
    }
    if (options?.reporterUserId) {
      params.push(options.reporterUserId);
      clauses.push(
        `EXISTS (SELECT 1 FROM zone_reporter_audit r WHERE r.zone_id = z.id AND r.reporter_user_id = $${params.length})`
      );
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const res = await this.db.query<{ total: string | number }>(
      `SELECT COUNT(*)::int AS total FROM unsafe_zones z ${whereSql}`,
      params
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  public async setZoneVerificationStatus(
    zoneId: string,
    status: ZoneVerificationStatus
  ): Promise<PublicZoneProjection | null> {
    const res = await this.db.query<ZoneRow>(
      `UPDATE unsafe_zones SET verification_status = $2 WHERE id = $1 RETURNING *`,
      [zoneId, status]
    );
    return res.rows[0] ? mapZoneRow(res.rows[0]) : null;
  }

  public async deleteZone(zoneId: string): Promise<boolean> {
    return this.db.withTransaction(async (tx) => {
      await tx.query(`DELETE FROM zone_votes WHERE zone_id = $1`, [zoneId]);
      await tx.query(`DELETE FROM zone_reporter_audit WHERE zone_id = $1`, [zoneId]);
      const res = await tx.query(`DELETE FROM unsafe_zones WHERE id = $1`, [zoneId]);
      return res.rowCount > 0;
    });
  }

  public async findZoneById(zoneId: string): Promise<PublicZoneProjection | null> {
    const res = await this.db.query<ZoneRow>(`SELECT * FROM unsafe_zones WHERE id = $1 LIMIT 1`, [zoneId]);
    return res.rows[0] ? mapZoneRow(res.rows[0]) : null;
  }

  public async createZone(zone: PublicZoneProjection, reporterUserId: string): Promise<PublicZoneProjection> {
    await this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO unsafe_zones (id, lat, lng, radius_meters, title, description, category, vote_count, verification_status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          zone.id,
          zone.lat,
          zone.lng,
          zone.radiusMeters,
          zone.title,
          zone.description,
          zone.category,
          zone.voteCount,
          zone.verificationStatus,
          zone.createdAt,
        ]
      );
      await tx.query(
        `INSERT INTO zone_reporter_audit (zone_id, reporter_user_id, reported_at) VALUES ($1, $2, $3)`,
        [zone.id, reporterUserId, zone.createdAt]
      );
    });
    return zone;
  }

  public async recordVote(
    zoneId: string,
    voterUserId: string
  ): Promise<{ zone: PublicZoneProjection; alreadyVoted: boolean } | null> {
    return this.db.withTransaction(async (tx) => {
      const existing = await tx.query<ZoneRow>(`SELECT * FROM unsafe_zones WHERE id = $1 LIMIT 1`, [zoneId]);
      if (!existing.rows[0]) return null;

      const inserted = await tx.query(
        `INSERT INTO zone_votes (zone_id, voter_user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [zoneId, voterUserId]
      );
      if (inserted.rowCount === 0) {
        return { zone: mapZoneRow(existing.rows[0]), alreadyVoted: true };
      }

      const updated = await tx.query<ZoneRow>(
        `UPDATE unsafe_zones
         SET vote_count = vote_count + 1,
             verification_status = CASE WHEN vote_count + 1 >= $2 THEN 'verified' ELSE verification_status END
         WHERE id = $1
         RETURNING *`,
        [zoneId, VERIFICATION_VOTE_THRESHOLD]
      );
      return { zone: mapZoneRow(updated.rows[0]!), alreadyVoted: false };
    });
  }
}

export class InMemoryCommunityRepository implements CommunityRepository {
  private readonly zones: PublicZoneProjection[] = [];
  private readonly reporterAudit = new Map<string, { reporterUserId: string; reportedAt: string }>();
  private readonly votes = new Set<string>();

  public async listZones(options?: ListZonesOptions): Promise<PublicZoneProjection[]> {
    const filtered = this.zones.filter((z) => {
      if (options?.status && z.verificationStatus !== options.status) return false;
      if (options?.reporterUserId) {
        const audit = this.reporterAudit.get(z.id);
        if (!audit || audit.reporterUserId !== options.reporterUserId) return false;
      }
      return true;
    });
    const sorted = filtered.sort((a, b) => {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return diff !== 0 ? diff : b.id.localeCompare(a.id);
    });
    if (!options?.cursor && options?.limit === undefined) {
      return sorted;
    }
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50) || 50, 1), 100);
    const cur = options?.cursor ? decodeCursor(options.cursor) : null;
    const curEpoch = cur ? Date.parse(cur.ts) : null;
    const sliced = cur
      ? sorted.filter((z) => {
          const ts = Date.parse(z.createdAt);
          if (ts < curEpoch!) return true;
          if (ts > curEpoch!) return false;
          return z.id.localeCompare(cur.id) < 0;
        })
      : sorted;
    return sliced.slice(0, limit + 1);
  }

  public async countZones(options?: {
    readonly status?: ZoneVerificationStatus;
    readonly reporterUserId?: string;
  }): Promise<number> {
    let total = 0;
    for (const z of this.zones) {
      if (options?.status && z.verificationStatus !== options.status) continue;
      if (options?.reporterUserId) {
        const audit = this.reporterAudit.get(z.id);
        if (!audit || audit.reporterUserId !== options.reporterUserId) continue;
      }
      total += 1;
    }
    return total;
  }

  public async setZoneVerificationStatus(
    zoneId: string,
    status: ZoneVerificationStatus
  ): Promise<PublicZoneProjection | null> {
    const zone = this.zones.find((z) => z.id === zoneId);
    if (!zone) return null;
    zone.verificationStatus = status;
    return { ...zone };
  }

  public async deleteZone(zoneId: string): Promise<boolean> {
    const idx = this.zones.findIndex((z) => z.id === zoneId);
    if (idx === -1) return false;
    this.zones.splice(idx, 1);
    this.reporterAudit.delete(zoneId);
    for (const key of [...this.votes]) {
      if (key.startsWith(`${zoneId}:`)) {
        this.votes.delete(key);
      }
    }
    return true;
  }

  public async findZoneById(zoneId: string): Promise<PublicZoneProjection | null> {
    return this.zones.find((z) => z.id === zoneId) ?? null;
  }

  public async createZone(zone: PublicZoneProjection, reporterUserId: string): Promise<PublicZoneProjection> {
    this.zones.unshift(zone);
    this.reporterAudit.set(zone.id, { reporterUserId, reportedAt: zone.createdAt });
    return zone;
  }

  public async recordVote(
    zoneId: string,
    voterUserId: string
  ): Promise<{ zone: PublicZoneProjection; alreadyVoted: boolean } | null> {
    const zone = this.zones.find((z) => z.id === zoneId);
    if (!zone) return null;
    const voteKey = `${zoneId}:${voterUserId}`;
    if (this.votes.has(voteKey)) {
      return { zone, alreadyVoted: true };
    }
    this.votes.add(voteKey);
    zone.voteCount += 1;
    if (zone.voteCount >= VERIFICATION_VOTE_THRESHOLD) {
      zone.verificationStatus = 'verified';
    }
    return { zone, alreadyVoted: false };
  }
}
