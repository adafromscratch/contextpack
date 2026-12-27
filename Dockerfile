FROM node:22-slim AS base
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV CONTEXTPACK_DB=/data/contextpack.db
ENV CONTEXTPACK_EXPORT_DIR=/data/exports

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/bin ./bin
COPY --from=builder /app/lib ./lib

RUN mkdir -p /data/exports && chown -R node:node /data /app
USER node

VOLUME ["/data"]
EXPOSE 3000
CMD ["npm", "run", "start"]
