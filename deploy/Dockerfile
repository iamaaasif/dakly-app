# One build, four images: api, worker, web and migrate. Build with
# `docker build --target <name> -f deploy/Dockerfile .`
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && CI=true pnpm prune --prod

FROM node:22-slim AS runtime
# Post pictures draw Bangla text with sharp, which needs a Bengali font on the machine.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-core fontconfig \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node

FROM runtime AS api
WORKDIR /app/apps/api
CMD ["node", "dist/main.js"]

FROM runtime AS worker
WORKDIR /app/apps/worker
CMD ["node", "dist/main.js"]

FROM runtime AS web
WORKDIR /app/apps/web
CMD ["node_modules/.bin/next", "start", "--port", "3000"]

FROM runtime AS migrate
WORKDIR /app/packages/db
CMD ["node", "dist/migrate.js"]
