# Parchi — reproducible multi-stage production image (Next.js standalone).
# No API keys are needed at build or run time; without them the app runs in keyless demo mode.

# ---- deps: exact install from the committed lockfile ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- build ----
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_STANDALONE=true NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- runtime: only the standalone server + static assets, non-root ----
FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
RUN groupadd --system parchi && useradd --system --gid parchi --no-create-home parchi
COPY --from=build --chown=parchi:parchi /app/.next/standalone ./
COPY --from=build --chown=parchi:parchi /app/.next/static ./.next/static
COPY --from=build --chown=parchi:parchi /app/public ./public
USER parchi
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health/voice').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# server.js honours PORT and HOSTNAME (0.0.0.0); Cloud Run injects PORT.
CMD ["node", "server.js"]
