# One build, four images: api, worker, web and migrate. Build with
# `docker build --target <name> -f deploy/Dockerfile .`
FROM node:22-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build && CI=true pnpm prune --prod

FROM node:22-slim AS runtime
# Post pictures draw Bangla text with sharp, which needs a Bengali font on the machine.
RUN apt-get update && apt-get install -y --no-install-recommends fonts-noto-core fontconfig curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# The U2-Net file (Apache 2.0) that cuts a product out of its photo for post pictures.
RUN mkdir -p /opt/models \
 && curl -fsSL -o /opt/models/u2netp.onnx https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx \
 && echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  /opt/models/u2netp.onnx" | sha256sum -c -
ENV BACKGROUND_REMOVER_MODEL_PATH=/opt/models/u2netp.onnx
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
