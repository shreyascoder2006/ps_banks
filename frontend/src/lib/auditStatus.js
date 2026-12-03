export function auditStatusLabel(status) {
  return ({
    ok: 'Audit chain connected',
    stored: 'Audit record saved',
    not_configured: 'Audit chain not set up',
    failed: 'Audit record could not be saved',
    error: 'Audit chain unavailable',
  })[status] || 'Audit status unavailable';
}
