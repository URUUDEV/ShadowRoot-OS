# ==============================================================================
# Shadowroot OS — Dedicated Worker Container (Multi-Stage, Non-Root)
# ==============================================================================
FROM node:24-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/config/package.json packages/config/tsconfig.json ./packages/config/
COPY packages/observability/package.json packages/observability/tsconfig.json ./packages/observability/
COPY packages/db/package.json packages/db/tsconfig.json ./packages/db/
COPY packages/queue/package.json packages/queue/tsconfig.json ./packages/queue/
COPY packages/storage/package.json packages/storage/tsconfig.json ./packages/storage/
COPY packages/ai-gateway/package.json packages/ai-gateway/tsconfig.json ./packages/ai-gateway/
COPY apps/worker/package.json apps/worker/tsconfig.json ./apps/worker/

RUN npm ci --ignore-scripts

COPY packages/config/src ./packages/config/src
COPY packages/observability/src ./packages/observability/src
COPY packages/db/src ./packages/db/src
COPY packages/queue/src ./packages/queue/src
COPY packages/storage/src ./packages/storage/src
COPY packages/ai-gateway/src ./packages/ai-gateway/src
COPY apps/worker/src ./apps/worker/src

RUN npm run build --workspace=@shadowroot/config \
  && npm run build --workspace=@shadowroot/observability \
  && npm run build --workspace=@shadowroot/db \
  && npm run build --workspace=@shadowroot/queue \
  && npm run build --workspace=@shadowroot/storage \
  && npm run build --workspace=@shadowroot/ai-gateway \
  && npm run build --workspace=@shadowroot/worker \
  && npm prune --omit=dev

FROM node:24-bookworm-slim AS runner

ENV NODE_ENV=production
WORKDIR /app

RUN groupadd --system --gid 10001 shadowroot \
  && useradd --system --uid 10001 --gid shadowroot --no-create-home shadowroot

COPY --from=builder --chown=10001:10001 /app/node_modules ./node_modules
COPY --from=builder --chown=10001:10001 /app/package.json ./package.json
COPY --from=builder --chown=10001:10001 /app/packages ./packages
COPY --from=builder --chown=10001:10001 /app/apps/worker ./apps/worker

USER 10001:10001

EXPOSE 8081

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8081/healthz').then((r)=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "apps/worker/dist/index.js"]
