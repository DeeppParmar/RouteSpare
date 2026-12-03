export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL?.trim() || '',
  redisUrl: process.env.REDIS_URL?.trim() || '',
  pyServiceUrl: process.env.PY_SERVICE_URL?.trim() || '',
  jwtSecret: process.env.JWT_SECRET || 'routesphere-dev-jwt-secret-change-in-prod-32c',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'routesphere-dev-refresh-secret-change-in-prod',
  webhookSecret: process.env.WEBHOOK_SECRET || 'routesphere-dev-webhook-secret-32c',
  isVercel: process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV),
  mapsMode: process.env.MAPS_PROVIDER_MODE || 'sandbox',
  notificationMode: process.env.NOTIFICATION_PROVIDER_MODE || 'sandbox',
  carrierLabelMode: process.env.CARRIER_LABEL_MODE || 'sandbox',
};
