FROM node:22-bookworm-slim AS base
WORKDIR /site
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY apps/web/package*.json ./apps/web/
COPY apps/api/package*.json apps/api/.npmrc ./apps/api/
RUN npm ci --prefix apps/web && npm ci --prefix apps/api
COPY apps ./apps
COPY package.json ./
RUN npm run build

FROM base AS api
RUN apt-get update && apt-get install -y --no-install-recommends python3 python-is-python3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY scripts ./scripts
USER node
WORKDIR /site/apps/api
CMD ["node_modules/node/bin/node","node_modules/next/dist/bin/next","start","-H","0.0.0.0"]

FROM nginx:alpine AS web
COPY --from=base /site/apps/web/dist/ /usr/share/nginx/html/
COPY deploy/site.conf /etc/nginx/conf.d/default.conf
