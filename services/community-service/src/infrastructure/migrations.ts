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
];
