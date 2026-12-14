FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@9.7.0
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 API_URL=http://api:4000
RUN pnpm install --frozen-lockfile && pnpm --filter @geonova/utils build && pnpm --filter @geonova/api db:generate && pnpm --filter @geonova/api build && pnpm --filter @geonova/web build
RUN chown -R node:node /app/apps/web/.next && mkdir -p /app/keys && chown node:node /app/keys
USER node
CMD ["pnpm","--filter","@geonova/web","start"]
