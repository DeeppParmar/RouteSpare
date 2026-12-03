export const metrics = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  gpsEventsIngested: 0,
  gpsEventsDeduplicated: 0,
  gpsEventsRejected: 0,
  delayedAlertsRaised: 0,
  jobsCompleted: 0,
  jobsDeadLettered: 0,
};

export function renderPrometheusMetrics(): string {
  return [
    '# HELP routesphere_http_requests_total Total HTTP requests handled',
    '# TYPE routesphere_http_requests_total counter',
    `routesphere_http_requests_total ${metrics.httpRequestsTotal}`,
    `routesphere_http_errors_total ${metrics.httpErrorsTotal}`,
    `routesphere_gps_events_ingested_total ${metrics.gpsEventsIngested}`,
    `routesphere_gps_events_deduplicated_total ${metrics.gpsEventsDeduplicated}`,
    `routesphere_gps_events_rejected_total ${metrics.gpsEventsRejected}`,
    `routesphere_delayed_alerts_total ${metrics.delayedAlertsRaised}`,
    `routesphere_jobs_completed_total ${metrics.jobsCompleted}`,
    `routesphere_jobs_dead_lettered_total ${metrics.jobsDeadLettered}`,
  ].join('\n');
}
