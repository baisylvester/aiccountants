# Hugging Face Docker Space: the web app, the agent worker and a private Redis in one
# container; PostgreSQL is external (Neon). Demo hosting only. For real client data use
# the VM stack in cloud/, which isolates each service. space/deploy.mjs copies this file
# to the Space repository's root as its Dockerfile.
FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends redis-server tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 AGENT_HOME=/tmp/aiccountants-agent
COPY --from=build --chown=node:node /app/package.json /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/worker ./worker
COPY --from=build --chown=node:node /app/db ./db
COPY --from=build --chown=node:node /app/scripts/migrate.ts /app/scripts/worker-health.ts ./scripts/
COPY --from=build --chown=node:node /app/.next/standalone ./web
COPY --from=build --chown=node:node /app/.next/static ./web/.next/static
COPY --from=build --chown=node:node /app/public ./web/public
COPY --from=build --chown=node:node /app/space/start.sh ./start.sh
# Spaces run the container as uid 1000, which is the image's node user.
USER node
EXPOSE 7860
ENTRYPOINT ["tini", "--"]
CMD ["bash", "/app/start.sh"]
