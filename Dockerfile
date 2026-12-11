FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

FROM dependencies AS worker
COPY --chown=node:node server ./server
COPY --chown=node:node worker ./worker
COPY --chown=node:node scripts/migrate.ts ./scripts/migrate.ts
COPY --chown=node:node scripts/worker-health.ts ./scripts/worker-health.ts
COPY --chown=node:node scripts/reencrypt-tokens.ts ./scripts/reencrypt-tokens.ts
COPY --chown=node:node db ./db
COPY tsconfig.json ./
RUN npm prune --omit=dev --no-audit --no-fund
ENV NODE_ENV=production AGENT_HOME=/tmp/aiccountants-agent
USER node
CMD ["npm", "run", "worker"]
