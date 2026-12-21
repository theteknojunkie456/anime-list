# Self-hosted Anivexa-API backend for WatchList's web build (metadata + episode lists only).
# Pinned to a reviewed commit: a provider scraper that changes under you is a moving target.
# To upgrade: change ANIVEXA_REF, rebuild, run the checks in docs/ANIVEXA.md.
FROM node:20-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ARG ANIVEXA_REF=49c8fa3213a0752a4c64122a83ddb4b9794fa33b
WORKDIR /app
RUN git clone https://github.com/walterwhite-69/Anivexa-API . \
    && git checkout "${ANIVEXA_REF}" \
    && npm ci --omit=dev \
    && rm -rf .git \
    && mkdir -p core/.cache \
    && chown -R node:node /app
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
USER node
CMD ["node", "server.js"]
