FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
RUN node build.mjs

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000 STROKES_DB=/data/rooms.sqlite
WORKDIR /app
RUN install -d -o node -g node /data
COPY --from=build --chmod=0444 /app/dist/server/index.js ./dist/server/index.js
COPY --from=build --chmod=0444 /app/package.json /app/local.mjs ./
COPY --from=build --chmod=0444 /app/drizzle/0000_rooms.sql ./drizzle/0000_rooms.sql
RUN chmod 0755 /app/dist /app/dist/server /app/drizzle
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)).then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "local.mjs"]
