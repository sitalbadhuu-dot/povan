# Byapari: website and API in one image.
FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false

# Build the website (needs every dependency)
FROM base AS build
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --include=dev
COPY . .
RUN npm run typecheck && npm run build -w web

# Only what the server needs to run
FROM base AS production-deps
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev -w server

FROM base
ENV NODE_ENV=production PORT=4000 UPLOAD_DIR=/data/uploads
COPY --from=production-deps /app/node_modules node_modules
COPY package.json ./
COPY server server
COPY shared shared
COPY --from=build /app/web/dist web/dist
# The app runs as an ordinary user and may write only to /data, where uploaded files are kept.
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "server/src/index.ts"]
