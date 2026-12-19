# Stage 1: Python analytics pipeline (uses local CSV or fetches public HF dataset if absent)
FROM python:3.12-slim AS analytics
WORKDIR /app
COPY analytics/requirements.txt ./analytics/
RUN pip install --no-cache-dir -r analytics/requirements.txt
COPY analytics/ ./analytics/
COPY web/public/data/ /out/data/
RUN python -c "import os, urllib.request; os.makedirs('data', exist_ok=True); \
    p='data/wb_reviews.csv'; \
    urllib.request.urlretrieve('https://huggingface.co/datasets/Hplss/wb-review-dataset/resolve/main/filtered.csv', p) if not os.path.exists(p) else None" \
    && python analytics/build_artifacts.py --input data/wb_reviews.csv --output /out/data \
    && python analytics/test_artifacts.py --file /out/data/wb_insights.json

# Stage 2: Next.js static export
FROM node:22-alpine AS web-builder
WORKDIR /web
COPY web/package.json web/package-lock.json* ./
RUN npm ci || npm install
COPY web/ ./
COPY --from=analytics /out/data ./public/data
RUN npm run build

# Stage 3: Caddy static server
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=web-builder /web/out /srv/web
EXPOSE 80
