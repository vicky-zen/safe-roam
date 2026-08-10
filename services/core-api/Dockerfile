FROM node:22-alpine AS builder

# Required for some native modules
RUN apk add --no-cache libc6-compat python3 make g++

# Enable corepack and install pnpm
RUN corepack enable && corepack prepare pnpm@9 --activate

WORKDIR /app

# Copy the entire monorepo
COPY . .

# Install dependencies for the entire workspace
RUN pnpm install --frozen-lockfile

# Build the API (this will also build shared if it has a build script, though usually shared is just TS)
RUN pnpm --filter @saferoam/api run build

# Extract the API package and its production dependencies (including local workspace dependencies)
RUN pnpm deploy --filter @saferoam/api --prod /prod/api

# ── Stage 2: Runtime ──────────────────────────────────────────
FROM node:22-alpine AS runner

LABEL maintainer="SafeRoam Platform Team"
LABEL service="saferoam-api"

WORKDIR /app

# Create a non-root user for security
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs saferoam

# Copy the pruned deployment folder from builder
COPY --from=builder --chown=saferoam:nodejs /prod/api .

# Environment configuration
ENV NODE_ENV=production
ENV PORT=4000

# Expose the API port
EXPOSE 4000

USER saferoam

# Run the API
CMD ["node", "dist/api/src/server.js"]
