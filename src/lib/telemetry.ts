interface TelemetryContext {
  area: string;
  action?: string;
  extra?: Record<string, unknown>;
}

const SENTRY_DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();

/**
 * Lightweight production error & anomaly reporter.
 * Sends critical errors to Sentry envelope ingestion when VITE_SENTRY_DSN is configured,
 * while logging safely without leaking secrets or PII in browser console.
 */
export function reportError(error: unknown, context: TelemetryContext): void {
  const message = error instanceof Error ? error.message : String(error);

  if (import.meta.env.DEV) {
    console.warn(`[BesideMall:${context.area}]`, message);
  }

  if (!SENTRY_DSN || typeof fetch === 'undefined') {
    return;
  }

  try {
    const parsed = new URL(SENTRY_DSN);
    const projectId = parsed.pathname.replace(/\//g, '');
    const publicKey = parsed.username;
    const envelopeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`;

    const header = JSON.stringify({ dsn: SENTRY_DSN, sent_at: new Date().toISOString() });
    const itemHeader = JSON.stringify({ type: 'event' });
    const eventPayload = JSON.stringify({
      event_id: crypto.randomUUID?.().replace(/-/g, '') ?? `${Date.now()}`,
      timestamp: Date.now() / 1000,
      platform: 'javascript',
      level: 'error',
      logger: `besidemall.${context.area}`,
      message: { formatted: message },
      tags: { area: context.area, action: context.action ?? 'unknown' },
      extra: context.extra ?? {},
    });

    void fetch(`${envelopeUrl}?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7`, {
      method: 'POST',
      body: `${header}\n${itemHeader}\n${eventPayload}`,
      keepalive: true,
    });
  } catch {
    // Telemetry must never break commerce flows
  }
}
