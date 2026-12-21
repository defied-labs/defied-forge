# syntax=docker/dockerfile:1
# Production image of apps/web: Next.js standalone output on Node 22, running as a non-root user.

FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# forge:slot docker-setup
WORKDIR /app

FROM base AS build
# The whole workspace: the package manager links apps/* together, turbo builds them in order.
COPY . .
# Installs from the lockfile once it's committed; before that, dependencies resolve fresh.
# forge:slot docker-install
# forge:slot docker-build
# forge:slot docker-api

# The web app's image: last, so a plain `docker build .` produces it.
FROM node:22-alpine AS runner
WORKDIR /app
# Every interface of the container: publish the port to your proxy only (README, Deploying), e.g. -p 127.0.0.1:3000:3000.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
# Standalone output traced from the monorepo root keeps the apps/web path.
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
# forge:slot docker-runner
USER nextjs
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
