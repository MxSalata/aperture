# Base images are pinned by digest (multi-architecture indexes); bump them deliberately.
# ---- build stage: compile the SPA -------------------------------------------
FROM node:22-alpine@sha256:83d923b3c7447fd998cbada9d918d67f64efc7375a104f4ce681f0e8cd496400 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Without the type check of `npm run build`, which CI does: it covers the tests, and they read evidence in docs/ that
# stays out of this image's context (.dockerignore).
RUN npx vite build

# ---- runtime: nginx serves the SPA and proxies /api/admin to IRIS ------------
# nginx 1.31
FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
COPY docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV IRIS_UPSTREAM=http://iris:52773 \
    IRIS_API_PREFIX=/api/admin \
    IRIS_ALLOWED_ORIGINS=""
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
