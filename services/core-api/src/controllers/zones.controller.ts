/**
 * src/controllers/zones.controller.ts
 *
 * Fully typed unsafe zones CRUD.
 * TypedRequest<P, Res, Body, Query> on every handler.
 */

import Joi from 'joi';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { requireUserId, parsePagination, makeHttpError } from '../types/common/index.js';
import { IsNull, MoreThan } from 'typeorm';

import type {
  CreateZoneRequest,
  ZoneResponse,
  ZoneListQuery,
  SuccessResponse,
  PaginatedResponse,
  EmptyParams,
  ZoneNearbyQuery,
  VoteZoneRequest,
  VoteZoneResponse,
  FlagZoneRequest,
  FlagZoneResponse,
  UUIDParams,
  EmptyQuery,
} from '@saferoam/shared';

import { AppDataSource } from '../config/data-source.js';
import { UnsafeZone }   from '../entities/UnsafeZone.js';
import { ZoneVote } from '../entities/ZoneVote.js';
import { ZoneFlag } from '../entities/ZoneFlag.js';
import { createZoneSchema } from '../validators/auxiliary.validator.js';
import type { ZoneCategory as EntityZoneCategory } from '../entities/UnsafeZone.js';

const repo = () => AppDataSource.getRepository(UnsafeZone);

// ── Joi Schemas for Votes, Flags, Nearby Queries ───────────────

const voteZoneSchema = Joi.object<VoteZoneRequest>({
  type: Joi.string().valid('upvote', 'downvote').required(),
}).options({ allowUnknown: false });

const flagZoneSchema = Joi.object<FlagZoneRequest>({
  reason: Joi.string().valid('false_info', 'inappropriate', 'spam', 'duplicate', 'other').required(),
  note: Joi.string().trim().max(500).optional(),
}).options({ allowUnknown: false });

const nearbyQuerySchema = Joi.object<ZoneNearbyQuery>({
  lat: Joi.string().required().pattern(/^-?\d+(\.\d+)?$/)
    .messages({ 'string.pattern.base': 'lat must be a valid decimal number string.' }),
  lng: Joi.string().required().pattern(/^-?\d+(\.\d+)?$/)
    .messages({ 'string.pattern.base': 'lng must be a valid decimal number string.' }),
  radius: Joi.string().optional().pattern(/^\d+$/)
    .messages({ 'string.pattern.base': 'radius must be a positive integer string.' }),
}).options({ allowUnknown: false });

// ── Joi middleware validators ──────────────────────────────────

export const validateVoteZone = (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
  const { error, value } = voteZoneSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value as any;
  next();
};

export const validateFlagZone = (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
  const { error, value } = flagZoneSchema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value as any;
  next();
};

export const validateNearbyQuery = (req: Parameters<typeof requireUserId>[0], _res: Response, next: NextFunction): void => {
  const { error, value } = nearbyQuerySchema.validate(req.query, { abortEarly: false });
  if (error) { next(error); return; }
  req.query = value as any;
  next();
};

// Helper for distance calculation
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth's radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// ── GET /api/zones ─────────────────────────────────────────────

export async function getZones(
  req: TypedRequest<EmptyParams, PaginatedResponse<ZoneResponse>, Record<never, never>, ZoneListQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    // req.query fields are typed via ZoneListQuery — no bracket access
    const { page, limit } = req.query;
    const { page: p, limit: l, skip } = parsePagination(page, limit, 100);

    const now = new Date();
    const [zones, total] = await repo().findAndCount({
      where: [
        { isActive: true, expiresAt: IsNull() },
        { isActive: true, expiresAt: MoreThan(now) },
      ],
      order:  { createdAt: 'DESC' },
      take:   l,
      skip,
      select: {
        id:                 true,
        lat:                true,
        lng:                true,
        radiusMeters:       true,
        title:              true,
        description:        true,
        category:           true,
        voteCount:          true,
        verificationStatus: true,
        createdAt:          true,
      },
    });

    const body: PaginatedResponse<ZoneResponse> = {
      success: true,
      status: 201,
      data:    zones as unknown as ZoneResponse[],
      meta:    { total, page: p, limit: l, pages: Math.ceil(total / l) },
    };
    res.json(body);
  } catch (err) { next(err); }
}

// ── POST /api/zones ────────────────────────────────────────────

export async function reportZone(
  req: TypedRequest<EmptyParams, SuccessResponse<ZoneResponse>, CreateZoneRequest, Record<never, never>>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { error, value } = createZoneSchema.validate(req.body, { abortEarly: false });
    if (error) { next(error); return; }

    const userId = requireUserId(req);

    // Destructure from typed body — no bracket access
    const {
      lat,
      lng,
      radiusMeters = 100,
      title,
      description,
      category = 'other',
      isAnonymous = true,
      incidentTime,
      photoUrl,
    } = value as CreateZoneRequest;

    const r    = repo();
    const zone = r.create({
      reportedById:       userId,
      lat:                String(lat),
      lng:                String(lng),
      radiusMeters,
      title:              title       ?? null,
      description:        description ?? null,
      category:           category    as EntityZoneCategory,
      isAnonymous:        isAnonymous,
      incidentTime:       incidentTime ? new Date(incidentTime) : null,
      photoUrl:           photoUrl    ?? null,
      verificationStatus: 'pending',
      isActive:           true,
    });
    const saved = await r.save(zone);

    const zoneDto: ZoneResponse = {
      id:                 saved.id,
      lat:                saved.lat,
      lng:                saved.lng,
      radiusMeters:       saved.radiusMeters,
      title:              saved.title,
      description:        saved.description,
      category:           saved.category as any,
      voteCount:          saved.voteCount,
      negativeVoteCount:  saved.negativeVoteCount,
      verificationStatus: saved.verificationStatus as any,
      isAnonymous:        saved.isAnonymous,
      incidentTime:       saved.incidentTime?.toISOString() ?? null,
      photoUrl:           saved.photoUrl,
      flagCount:          saved.flagCount,
      createdAt:          saved.createdAt.toISOString(),
    };

    res.status(201).json({ success: true, status: 201, data: zoneDto });
  } catch (err) { next(err); }
}

// ── GET /api/zones/:id ──────────────────────────────────────────

export async function getZoneDetails(
  req: TypedRequest<UUIDParams, SuccessResponse<ZoneResponse>, Record<never, never>, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;
    const zone = await repo().findOne({ where: { id } });
    if (!zone) {
      next(makeHttpError(404, 'Zone not found.'));
      return;
    }
    res.json({ success: true,
      status: 200, data: zone as unknown as ZoneResponse } satisfies SuccessResponse<ZoneResponse>);
  } catch (err) { next(err); }
}

// ── POST /api/zones/:id/vote ─────────────────────────────────────

export async function voteZone(
  req: TypedRequest<UUIDParams, SuccessResponse<VoteZoneResponse>, VoteZoneRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id: zoneId } = req.params;
    const { type } = req.body;

    const isUpvote = type === 'upvote';

    const result = await AppDataSource.transaction(async (manager) => {
      const zone = await manager.findOne(UnsafeZone, { where: { id: zoneId } });
      if (!zone) {
        throw makeHttpError(404, 'Zone not found.');
      }

      // Check if user has already voted
      let vote = await manager.findOne(ZoneVote, { where: { userId, zoneId } });

      if (vote) {
        if (vote.isUpvote === isUpvote) {
          // Same vote, do nothing, just return current zone values
          return {
            zoneId,
            voteCount: zone.voteCount,
            negativeVoteCount: zone.negativeVoteCount,
            userVote: type,
          };
        }

        // Changed vote
        vote.isUpvote = isUpvote;
        await manager.save(ZoneVote, vote);

        if (isUpvote) {
          zone.voteCount += 1;
          zone.negativeVoteCount = Math.max(0, zone.negativeVoteCount - 1);
        } else {
          zone.voteCount = Math.max(0, zone.voteCount - 1);
          zone.negativeVoteCount += 1;
        }
      } else {
        // New vote
        vote = manager.create(ZoneVote, {
          userId,
          zoneId,
          isUpvote,
        });
        await manager.save(ZoneVote, vote);

        if (isUpvote) {
          zone.voteCount += 1;
        } else {
          zone.negativeVoteCount += 1;
        }
      }

      await manager.save(UnsafeZone, zone);

      return {
        zoneId,
        voteCount: zone.voteCount,
        negativeVoteCount: zone.negativeVoteCount,
        userVote: type,
      };
    });

    res.json({ success: true,
      status: 200, data: result } satisfies SuccessResponse<VoteZoneResponse>);
  } catch (err) { next(err); }
}

// ── POST /api/zones/:id/flag ─────────────────────────────────────

export async function flagZone(
  req: TypedRequest<UUIDParams, SuccessResponse<FlagZoneResponse>, FlagZoneRequest, EmptyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = requireUserId(req);
    const { id: zoneId } = req.params;
    const { reason, note } = req.body;

    const result = await AppDataSource.transaction(async (manager) => {
      const zone = await manager.findOne(UnsafeZone, { where: { id: zoneId } });
      if (!zone) {
        throw makeHttpError(404, 'Zone not found.');
      }

      // Check if user already flagged
      const existing = await manager.findOne(ZoneFlag, { where: { userId, zoneId } });
      if (existing) {
        throw makeHttpError(409, 'You have already flagged this zone for moderation.');
      }

      // Combine reason and note for the text reason column
      const reasonText = note ? `${reason}: ${note}` : reason;

      const flag = manager.create(ZoneFlag, {
        userId,
        zoneId,
        reason: reasonText,
      });
      await manager.save(ZoneFlag, flag);

      zone.flagCount += 1;
      await manager.save(UnsafeZone, zone);

      return {
        flagged: true,
        flaggedAt: flag.createdAt.toISOString(),
      };
    });

    res.json({ success: true,
      status: 200, data: result } satisfies SuccessResponse<FlagZoneResponse>);
  } catch (err) { next(err); }
}

// ── GET /api/zones/nearby ────────────────────────────────────────

export async function getNearbyZones(
  req: TypedRequest<EmptyParams, SuccessResponse<ZoneResponse[]>, Record<never, never>, ZoneNearbyQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const latStr = req.query.lat;
    const lngStr = req.query.lng;
    const radiusStr = req.query.radius;

    const lat = parseFloat(latStr);
    const lng = parseFloat(lngStr);
    const radius = radiusStr ? parseFloat(radiusStr) : 500; // default 500m

    if (isNaN(lat) || isNaN(lng)) {
      next(makeHttpError(400, 'Invalid coordinate parameters.'));
      return;
    }

    const now = new Date();

    // Bounding Box approximation for fast query indexing
    const deltaLat = radius / 111000;
    const deltaLng = radius / (111000 * Math.cos((lat * Math.PI) / 180));

    const minLat = lat - deltaLat;
    const maxLat = lat + deltaLat;
    const minLng = lng - deltaLng;
    const maxLng = lng + deltaLng;

    // Fetch zones in bounding box first
    const zones = await repo().createQueryBuilder('zone')
      .where('zone.isActive = :isActive', { isActive: true })
      .andWhere('(zone.expiresAt IS NULL OR zone.expiresAt > :now)', { now })
      .andWhere('zone.lat >= :minLat AND zone.lat <= :maxLat', { minLat, maxLat })
      .andWhere('zone.lng >= :minLng AND zone.lng <= :maxLng', { minLng, maxLng })
      .getMany();

    // Filter precise distance and map/sort
    const nearby = zones
      .map((zone) => {
        const distance = getDistance(lat, lng, parseFloat(zone.lat), parseFloat(zone.lng));
        return { zone, distance };
      })
      .filter((item) => item.distance <= radius)
      .sort((a, b) => a.distance - b.distance)
      .map((item) => item.zone as unknown as ZoneResponse);

    res.json({ success: true,
      status: 200, data: nearby } satisfies SuccessResponse<ZoneResponse[]>);
  } catch (err) { next(err); }
}
