# syntax=docker/dockerfile:1.7
FROM node:22-slim AS builder
WORKDIR /app
RUN printf '{"name":"saferoam-evidence-build","private":true,"workspaces":["packages/contracts","services/evidence-service"]}\n' > package.json
COPY packages/contracts/package.json packages/contracts/tsconfig.json ./packages/contracts/
COPY packages/contracts/src ./packages/contracts/src
COPY services/evidence-service/package.json services/evidence-service/tsconfig.json ./services/evidence-service/
COPY services/evidence-service/src ./services/evidence-service/src
RUN npm install --ignore-scripts \
  && npm --workspace=packages/contracts run build \
  && npm --workspace=services/evidence-service run build

FROM node:22-slim AS deps
WORKDIR /app
RUN printf '{"name":"saferoam-evidence-runtime","private":true,"workspaces":["packages/contracts","services/evidence-service"]}\n' > package.json
COPY packages/contracts/package.json ./packages/contracts/
COPY services/evidence-service/package.json ./services/evidence-service/
RUN npm install --omit=dev --ignore-scripts \
  && rm -rf node_modules/@saferoam

FROM node:22-slim AS runtime
ENV NODE_ENV=production PORT=4005
RUN groupadd --gid 10001 saferoam && useradd --uid 10001 --gid 10001 --shell /sbin/nologin --no-create-home saferoam
WORKDIR /app
COPY --from=deps --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=builder --chown=10001:10001 /app/packages/contracts/dist ./node_modules/@saferoam/contracts/dist
COPY --from=builder --chown=10001:10001 /app/packages/contracts/package.json ./node_modules/@saferoam/contracts/package.json
COPY --from=builder --chown=10001:10001 /app/services/evidence-service/dist ./dist
COPY --from=builder --chown=10001:10001 /app/services/evidence-service/package.json ./package.json
USER 10001:10001
EXPOSE 4005
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4005/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
