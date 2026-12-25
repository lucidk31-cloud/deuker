/**
 * Resolves the internal FastAPI base URL injected by Vercel Services binding
 * (`PYTHON_SERVICE_URL` in vercel.json). Never falls back to localhost in production.
 */
export function resolvePythonServiceUrl(pathname: string): URL | null {
  const raw = process.env.PYTHON_SERVICE_URL?.trim();
  if (!raw) return null;

  let base: URL;
  try {
    base = new URL(raw);
  } catch {
    return null;
  }

  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    return null;
  }

  // Ensure base URL has a trailing slash so relative path resolution preserves any prefix.
  if (!base.pathname.endsWith('/')) {
    base.pathname = `${base.pathname}/`;
  }

  const normalizedPath = pathname.replace(/^\/+/, '');
  return new URL(normalizedPath, base);
}

export function isAbortTimeoutError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'TimeoutError' || err.name === 'AbortError')
  );
}
