FROM node:22-alpine AS builder
WORKDIR /app
COPY backend/package*.json ./backend/
COPY web/package*.json ./web/
RUN cd backend && npm ci && cd ../web && npm ci
COPY backend ./backend
COPY db ./db
COPY docs/openapi.yaml ./docs/openapi.yaml
COPY web ./web
RUN cd backend && npm run build && cd ../web && npm run build

FROM node:22-alpine
WORKDIR /app/web
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=builder /app/web ./
COPY --from=builder /app/backend ../backend
COPY --from=builder /app/db ../db
COPY --from=builder /app/docs ../docs
USER appuser
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["npx", "next", "start", "-p", "3000"]
