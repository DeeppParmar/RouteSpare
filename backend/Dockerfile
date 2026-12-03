FROM node:22-alpine AS builder
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm ci
COPY backend ./backend
COPY db ./db
COPY docs/openapi.yaml ./docs/openapi.yaml
RUN cd backend && npm run build

FROM node:22-alpine
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/backend/package*.json ./backend/
COPY --from=builder /app/backend/node_modules ./backend/node_modules
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/db ./db
COPY --from=builder /app/docs/openapi.yaml ./docs/openapi.yaml
WORKDIR /app/backend
USER appuser
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=4s --retries=3 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["node", "dist/server.js"]
