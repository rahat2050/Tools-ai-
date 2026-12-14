# Tools AI — self-hosted inference service
# Build:  docker build -t tools-ai .
# Run:    docker run -p 3000:3000 tools-ai
# Env:    PORT (default 3000), THREADS (default min(4, CPUs))

FROM node:22-alpine

WORKDIR /app

# Copy everything (zero npm dependencies — the service is self-contained)
COPY . .

# Non-root user for security
RUN addgroup -S toolsai && adduser -S toolsai -G toolsai && \
    chown -R toolsai:toolsai /app
USER toolsai

ENV PORT=3000
ENV THREADS=4
ENV NODE_ENV=production

EXPOSE 3000

# Health check: the /api/health endpoint reports engine + service status
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:${PORT}/api/health | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' || exit 1

CMD ["node", "server.js"]
