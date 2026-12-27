FROM node:24.19.0-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
FROM deps AS build
COPY tsconfig.json vite.config.ts index.html ./
COPY public public
COPY src src
COPY server server
COPY scripts/build-map.ts scripts/
COPY gpx/map gpx/map
RUN npm run build:map && npm run build:web
FROM rust:1-slim-bookworm AS tracks
WORKDIR /app/gpx
COPY gpx/Cargo.* ./
COPY gpx/src src
COPY --from=build /app/gpx/map/generated.html map/generated.html
RUN cargo build --locked --release
FROM deps AS production
RUN npm prune --omit=dev --no-audit --no-fund
FROM node:24.19.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY --from=production /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY --from=build /app/gpx/map/generated.html gpx/map/generated.html
COPY --from=tracks /app/gpx/target/release/travel-gpx gpx/target/release/travel-gpx
COPY package.json ./
COPY server server
CMD ["node","server/main.ts"]
