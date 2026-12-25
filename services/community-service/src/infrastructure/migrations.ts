import { OUTBOX_TABLE_MIGRATION_SQL, type SqlMigration } from '@saferoam/contracts';

export const COMMUNITY_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: '001_init_community_schema',
    name: 'Initialize unsafe_zones, zone_reporter_audit, zone_votes, and outbox_events tables',
    upSql: `
CREATE TABLE IF NOT EXISTS unsafe_zones (
  id UUID PRIMARY KEY,
  lat TEXT NOT NULL,
  lng TEXT NOT NULL,
  radius_meters INTEGER NOT NULL DEFAULT 100,
  title TEXT,
  description TEXT,
  category TEXT NOT NULL,
  vote_count INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS zone_reporter_audit (
  zone_id UUID PRIMARY KEY REFERENCES unsafe_zones(id) ON DELETE CASCADE,
  reporter_user_id UUID NOT NULL,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS zone_votes (
  zone_id UUID NOT NULL REFERENCES unsafe_zones(id) ON DELETE CASCADE,
  voter_user_id UUID NOT NULL,
  voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (zone_id, voter_user_id)
);

${OUTBOX_TABLE_MIGRATION_SQL}
`,
  },
  {
    version: '002_add_zone_and_pagination_indexes',
    name: 'Add unsafe_zones (lat, lng) index from audit section 11.2 and keyset pagination indexes',
    upSql: `
-- Audit section 11.2: coordinate lookup index on unsafe_zones.
CREATE INDEX IF NOT EXISTS idx_unsafe_zones_coordinates
  ON unsafe_zones (lat, lng);

-- Keyset pagination indexes ordered by (created_at DESC, id DESC).
CREATE INDEX IF NOT EXISTS idx_unsafe_zones_created_id
  ON unsafe_zones (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_unsafe_zones_verification_created_id
  ON unsafe_zones (verification_status, created_at DESC, id DESC);
`,
  },
];
