# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder

RUN apk add --no-cache libc6-compat python3 make g++
RUN corepack enable && corepack prepare pnpm@10.10.0 --activate

WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/ts-types/package.json ./packages/ts-types/package.json
COPY services/core-api/package.json ./services/core-api/package.json

RUN pnpm install --frozen-lockfile \
    --filter @saferoam/shared... \
    --filter @saferoam/api...

COPY . .
RUN pnpm --filter @saferoam/shared build \
    && pnpm --filter @saferoam/api build
RUN pnpm --filter @saferoam/api deploy --prod --legacy /opt/saferoam-api

FROM node:22-alpine AS runtime

LABEL org.opencontainers.image.title="SafeRoam Core API"
LABEL org.opencontainers.image.description="SafeRoam API and durable job worker runtime"

ENV NODE_ENV=production
ENV PORT=4000

WORKDIR /app

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 --ingroup nodejs saferoam

COPY --from=builder --chown=saferoam:nodejs /opt/saferoam-api ./

USER saferoam
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health/ready >/dev/null || exit 1

CMD ["node", "dist/server.js"]
