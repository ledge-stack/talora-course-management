export function parseBearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = authorization
    .trim()
    .match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i);
  return match?.[1] ?? null;
}
