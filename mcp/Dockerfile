# Remote MCP endpoint (HTTP transport) for cloud agents such as the Meta Muse app.
# Build context is the repo root: the tools reuse frontend/src/lib, so that has to be in the image.
#   docker compose --profile mcp up -d --build
FROM node:22-alpine

WORKDIR /app/mcp
COPY mcp/package.json mcp/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY mcp/src ./src
# Only the pure helpers are imported, but they reach locales/exercise-names next door.
COPY frontend/src /app/frontend/src

ENV NODE_ENV=production \
    MCP_TRANSPORT=http \
    MCP_PORT=8787 \
    MCP_PATH=/mcp \
    OPENGYM_DATA=/data

USER node
EXPOSE 8787
CMD ["node", "src/index.js"]

HEALTHCHECK --interval=5m \
            --timeout=5s \
            --retries=3 \
            CMD wget --spider -q "http://127.0.0.1:${MCP_PORT}/health" || exit 1
