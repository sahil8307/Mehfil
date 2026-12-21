const IS_LAMBDA = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

// When deployed behind an AWS Lambda Function URL, Lambda injects the configured CORS
// response headers automatically — emitting them again would duplicate Access-Control-Allow-Origin.
export const CORS_HEADERS: Record<string, string> = IS_LAMBDA
  ? { 'Content-Type': 'application/json' }
  : {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'content-type',
    };

export interface LambdaLikeEvent {
  body?: string | Record<string, unknown> | null;
  isBase64Encoded?: boolean;
  requestContext?: { http?: { method?: string } };
  httpMethod?: string;
  [key: string]: unknown;
}

export function getHttpMethod(event: LambdaLikeEvent): string {
  return (event.requestContext?.http?.method ?? event.httpMethod ?? 'POST').toUpperCase();
}

export function jsonResponse(statusCode: number, payload: unknown) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(payload),
  };
}

export function optionsResponse() {
  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: JSON.stringify({ ok: true }),
  };
}

/**
 * Parses incoming payload safely across:
 *   1. Lambda Function URL / API Gateway HTTP v2 (`event.body` JSON string, optional base64)
 *   2. SAM Local / REST API v1 (`event.body` string or object)
 *   3. AWS Step Functions direct Lambda invocation (raw event object with no `body`)
 */
export function parseEventBody<T>(event: LambdaLikeEvent): T {
  if (event.body !== undefined && event.body !== null) {
    if (typeof event.body === 'string') {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body;
      return (raw.trim() ? JSON.parse(raw) : {}) as T;
    }
    return event.body as T;
  }
  return event as unknown as T;
}
