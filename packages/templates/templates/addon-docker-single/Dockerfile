# syntax=docker/dockerfile:1
# Production image: Next.js standalone output on Node 22, running as a non-root user.

FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# forge:slot docker-setup
WORKDIR /app

FROM base AS deps
# Installs from the lockfile once it's committed; before that, dependencies resolve fresh.
# forge:slot docker-install

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# forge:slot docker-build

FROM node:22-alpine AS runner
WORKDIR /app
# Every interface of the container: publish the port to your proxy only (README, Deploying), e.g. -p 127.0.0.1:3000:3000.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
# forge:slot docker-runner
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
