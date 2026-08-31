SELECT 'CREATE DATABASE saferoam_anomaly'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'saferoam_anomaly')\gexec
