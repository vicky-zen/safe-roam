# syntax=docker/dockerfile:1.7
FROM node:22-slim AS builder
WORKDIR /app
RUN printf '{"name":"saferoam-community-build","private":true,"workspaces":["packages/contracts","services/community-service"]}\n' > package.json
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/contracts/src ./packages/contracts/src
COPY services/community-service/package.json services/community-service/tsconfig.json ./services/community-service/
COPY services/community-service/src ./services/community-service/src
RUN npm install --ignore-scripts \
  && npm --workspace=packages/contracts run build \
  && npm --workspace=services/community-service run build

FROM node:22-slim AS deps
WORKDIR /app
RUN printf '{"name":"saferoam-community-runtime","private":true,"workspaces":["packages/contracts","services/community-service"]}\n' > package.json
COPY packages/contracts/package.json ./packages/contracts/
COPY services/community-service/package.json ./services/community-service/
RUN npm install --omit=dev --ignore-scripts \
  && rm -rf node_modules/@saferoam

FROM node:22-slim AS runtime
ENV NODE_ENV=production PORT=4004
RUN groupadd --gid 10001 saferoam && useradd --uid 10001 --gid 10001 --shell /sbin/nologin --no-create-home saferoam
WORKDIR /app
COPY --from=deps --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=builder --chown=10001:10001 /app/packages/contracts/dist ./node_modules/@saferoam/contracts/dist
COPY --from=builder --chown=10001:10001 /app/packages/contracts/package.json ./node_modules/@saferoam/contracts/package.json
COPY --from=builder --chown=10001:10001 /app/services/community-service/dist ./dist
COPY --from=builder --chown=10001:10001 /app/services/community-service/package.json ./package.json
USER 10001:10001
EXPOSE 4004
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4004/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
