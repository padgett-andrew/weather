# syntax=docker/dockerfile:1

FROM node:24-alpine AS deps
WORKDIR /app
RUN apk add --no-cache git
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts

FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 -G nodejs weather

COPY --from=builder --chown=weather:nodejs /app/package.json ./package.json
COPY --from=builder --chown=weather:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=weather:nodejs /app/dist ./dist
COPY --from=builder --chown=weather:nodejs /app/src ./src
COPY --from=builder --chown=weather:nodejs /app/tsconfig.json ./tsconfig.json

USER weather
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npx", "tsx", "src/server/node.ts"]
