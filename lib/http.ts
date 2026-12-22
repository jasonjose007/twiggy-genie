export class InputError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class ValidationError extends Error {
  readonly status = 400;
}

export class HttpError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function readJsonObject(
  request: Request,
  maximumBytes = 8192,
): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw new InputError("Request body is too large", 413);
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maximumBytes) {
    throw new InputError("Request body is too large", 413);
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw new InputError("Request body must be valid JSON");
    throw error;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InputError("Request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

export function assertAllowedKeys(
  value: Record<string, unknown>,
  allowed: string[],
): void {
  const unsupported = Object.keys(value).find(key => !allowed.includes(key));
  if (unsupported) throw new InputError(`Unsupported field: ${unsupported}`);
}

export function requestErrorResponse(error: unknown): Response | undefined {
  if (error instanceof InputError || error instanceof ValidationError || error instanceof HttpError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  return undefined;
}

export function noStoreHeaders(headers: HeadersInit = {}): Headers {
  const result = new Headers(headers);
  result.set("Cache-Control", "no-store");
  return result;
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const requestUrl = new URL(request.url);
    const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0].trim()
      ?? requestUrl.protocol.slice(0, -1);
    const host = request.headers.get("host") ?? requestUrl.host;
    return new URL(origin).origin === `${protocol}://${host}`.toLowerCase();
  } catch {
    return false;
  }
}
