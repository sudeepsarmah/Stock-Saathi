# Stock Saathi — production image
# Node 22.13+ is required for the built-in node:sqlite module (no native deps).
# No API keys are needed: defaults use the offline parser and browser speech.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_PATH=/app/data/stock-saathi.db \
    NLU_PROVIDER=rules \
    STT_PROVIDER=browser

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY *.js *.html *.css *.svg *.png *.webmanifest ./

RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1

CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
