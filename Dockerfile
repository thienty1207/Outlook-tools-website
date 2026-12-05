FROM oven/bun:1.4.5-alpine AS dependencies

WORKDIR /app

COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/db/package.json packages/db/package.json

RUN bun install --frozen-lockfile

FROM dependencies AS build

COPY . .
RUN bun run build

FROM oven/bun:1.4.5-alpine AS production-dependencies

WORKDIR /app

COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/db/package.json packages/db/package.json

RUN bun install --production --frozen-lockfile

FROM oven/bun:1.4.5-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    APP_ENV=production \
    TZ=UTC \
    HOST=0.0.0.0 \
    PORT=3000

COPY --from=build --chown=1000:1000 /app/package.json ./package.json
COPY --from=production-dependencies --chown=1000:1000 /app/node_modules ./node_modules
COPY --from=production-dependencies --chown=1000:1000 /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=production-dependencies --chown=1000:1000 /app/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=production-dependencies --chown=1000:1000 /app/packages/domain/node_modules ./packages/domain/node_modules
COPY --from=production-dependencies --chown=1000:1000 /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=build --chown=1000:1000 /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=1000:1000 /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=1000:1000 /app/apps/api/src ./apps/api/src
COPY --from=build --chown=1000:1000 /app/apps/web/package.json ./apps/web/package.json
COPY --from=build --chown=1000:1000 /app/apps/web/dist ./apps/web/dist
COPY --from=build --chown=1000:1000 /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build --chown=1000:1000 /app/packages/contracts/src ./packages/contracts/src
COPY --from=build --chown=1000:1000 /app/packages/domain/package.json ./packages/domain/package.json
COPY --from=build --chown=1000:1000 /app/packages/domain/src ./packages/domain/src
COPY --from=build --chown=1000:1000 /app/packages/db/package.json ./packages/db/package.json
COPY --from=build --chown=1000:1000 /app/packages/db/src ./packages/db/src
COPY --from=build --chown=1000:1000 /app/packages/db/migrations ./packages/db/migrations
COPY --chown=1000:1000 ops/docker-entrypoint.sh /usr/local/bin/brt-entrypoint

RUN chmod 0555 /usr/local/bin/brt-entrypoint

USER bun
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/brt-entrypoint"]
CMD ["serve"]
