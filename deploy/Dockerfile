# One build, four images: api, worker, web and migrate. Build with
# `docker build --target <name> -f deploy/Dockerfile .`
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
# Next writes the API proxy destination into its routes manifest at build time.
ENV WEB_API_URL=http://api:4000
RUN pnpm install --frozen-lockfile && pnpm build
# Install into an empty workspace tree so the image keeps only production packages and links.
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && CI=true pnpm install --prod --frozen-lockfile

FROM node:22-alpine AS runtime
# Post pictures draw Bangla text with sharp, which needs a Bengali font on the machine.
RUN apk upgrade --no-cache \
 && apk add --no-cache fontconfig font-noto font-noto-bengali \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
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
ENV WEB_API_URL=http://api:4000
WORKDIR /app/apps/web
CMD ["node_modules/.bin/next", "start", "--port", "3000"]

FROM runtime AS migrate
WORKDIR /app/packages/db
CMD ["node", "dist/migrate.js"]
