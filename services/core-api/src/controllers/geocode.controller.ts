/**
 * src/controllers/geocode.controller.ts
 *
 * Controllers for proxying Nominatim search/reverse geocoding and OSRM routing requests.
 * Uses native fetch to avoid extra HTTP client dependencies.
 */

import Joi from 'joi';
import type { Response, NextFunction } from 'express';
import type { TypedRequest } from '../types/common/index.js';
import { makeHttpError } from '../types/common/index.js';
import { logger } from '../utils/logger.js';

interface SearchQuery {
  q: string;
  countrycodes?: string;
  limit?: string;
  [key: string]: string | string[] | undefined;
}

interface ReverseQuery {
  lat: string;
  lng: string;
  [key: string]: string | string[] | undefined;
}

interface RouteQuery {
  coordinates: string;
  [key: string]: string | string[] | undefined;
}

// ── Joi Schemas & Validators ───────────────────────────────────

const searchQuerySchema = Joi.object<SearchQuery>({
  q: Joi.string().trim().min(1).required()
    .messages({ 'any.required': 'q parameter is required for search.' }),
  countrycodes: Joi.string().lowercase().pattern(/^[a-z]{2}(,[a-z]{2})*$/).optional(),
  limit: Joi.string().pattern(/^[1-5]$/).optional(),
}).options({ allowUnknown: false });

const reverseQuerySchema = Joi.object<ReverseQuery>({
  lat: Joi.string().required().pattern(/^-?\d+(\.\d+)?$/)
    .custom((value, helpers) => Math.abs(Number(value)) <= 90 ? value : helpers.error('number.range'))
    .messages({
      'string.pattern.base': 'lat must be a valid decimal number string.',
      'number.range': 'lat must be between -90 and 90.',
    }),
  lng: Joi.string().required().pattern(/^-?\d+(\.\d+)?$/)
    .custom((value, helpers) => Math.abs(Number(value)) <= 180 ? value : helpers.error('number.range'))
    .messages({
      'string.pattern.base': 'lng must be a valid decimal number string.',
      'number.range': 'lng must be between -180 and 180.',
    }),
}).options({ allowUnknown: false });

const routeQuerySchema = Joi.object<RouteQuery>({
  coordinates: Joi.string().required().pattern(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?(;-?\d+(\.\d+)?,-?\d+(\.\d+)?)+$/)
    .messages({ 'string.pattern.base': 'coordinates must be semicolon separated coordinates, e.g. lng1,lat1;lng2,lat2' }),
}).options({ allowUnknown: false });

export const validateSearchQuery = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = searchQuerySchema.validate(req.query, { abortEarly: false });
  if (error) { next(error); return; }
  req.query = value;
  next();
};

export const validateReverseQuery = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = reverseQuerySchema.validate(req.query, { abortEarly: false });
  if (error) { next(error); return; }
  req.query = value;
  next();
};

export const validateRouteQuery = (req: any, _res: Response, next: NextFunction): void => {
  const { error, value } = routeQuerySchema.validate(req.query, { abortEarly: false });
  if (error) { next(error); return; }
  req.query = value;
  next();
};

// ── Proxy Handlers ─────────────────────────────────────────────

// User-Agent is strict on Nominatim (blocked without it)
const NOMINATIM_UA = 'SafeRoam/1.0.0 (safety@saferoam.com)';

export async function searchAddress(
  req: TypedRequest<any, any, any, SearchQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { q, ...extra } = req.query;

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', q);
    url.searchParams.set('format', 'json');
    url.searchParams.set('addressdetails', '1');

    // Forward any extra parameters
    for (const [key, val] of Object.entries(extra)) {
      if (val !== undefined) {
        url.searchParams.set(key, String(val));
      }
    }

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': NOMINATIM_UA,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      next(makeHttpError(response.status, `Nominatim search service returned error: ${response.statusText}`));
      return;
    }

    const data = await response.json();
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

export async function reverseGeocode(
  req: TypedRequest<any, any, any, ReverseQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { lat, lng, ...extra } = req.query;

    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', lat);
    url.searchParams.set('lon', lng);
    url.searchParams.set('format', 'json');
    url.searchParams.set('addressdetails', '1');

    for (const [key, val] of Object.entries(extra)) {
      if (val !== undefined) {
        url.searchParams.set(key, String(val));
      }
    }

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': NOMINATIM_UA,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      next(makeHttpError(response.status, `Nominatim reverse service returned error: ${response.statusText}`));
      return;
    }

    const data = await response.json();
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

export async function getRoute(
  req: TypedRequest<any, any, any, RouteQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { coordinates, ...extra } = req.query;

    // Default OSRM endpoint for car driving routing
    const baseUrl = `http://router.project-osrm.org/route/v1/driving/${coordinates}`;
    const url = new URL(baseUrl);

    // Apply defaults and allow overrides
    url.searchParams.set('overview', 'full');
    url.searchParams.set('geometries', 'polyline');
    url.searchParams.set('steps', 'true');

    for (const [key, val] of Object.entries(extra)) {
      if (val !== undefined) {
        url.searchParams.set(key, String(val));
      }
    }

    const response = await fetch(url.toString(), {
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      next(makeHttpError(response.status, `OSRM routing service returned error: ${response.statusText}`));
      return;
    }

    const data = await response.json();
    res.json({ success: true,
      status: 200, data });
  } catch (err) { next(err); }
}

export async function getNearbyServices(
  req: TypedRequest<any, any, any, ReverseQuery>,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);

    try {
      const overpassQuery = `[out:json][timeout:5];nwr["amenity"~"^(police|hospital|pharmacy|fire_station)$"](around:5000,${lat},${lng});out center 10;`;
      const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: 'data=' + encodeURIComponent(overpassQuery),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });

      if (response.ok) {
        const result = await response.json() as any;
        const elements = result.elements || [];
        const mapped = elements
          .map((el: any) => ({
            id: `${el.type ?? 'node'}:${String(el.id)}`,
            name: el.tags?.name || `${String(el.tags?.amenity ?? 'emergency').replace('_', ' ')} service`,
            type: el.tags?.amenity || 'emergency',
            lat: el.lat ?? el.center?.lat,
            lng: el.lon ?? el.center?.lon,
            phone: el.tags?.phone || el.tags?.['contact:phone'] || null,
            address: el.tags?.['addr:full'] || el.tags?.['addr:street'] || null,
          }))
          .filter((service: any) => Number.isFinite(service.lat) && Number.isFinite(service.lng));

        if (mapped.length > 0) {
          res.json({ success: true, status: 200, data: mapped });
          return;
        }
      } else {
        logger.warn({ providerStatus: response.status }, 'Nearby-services provider returned a non-success response');
      }
    } catch (overpassErr) {
      logger.warn({ err: overpassErr }, 'Nearby-services provider request failed');
    }

    // Never invent emergency facilities when the provider is unavailable or has no result.
    res.json({
      success: true,
      status: 200,
      data: [],
      message: 'No verified nearby emergency services are currently available.',
    });
  } catch (err) { next(err); }
}

