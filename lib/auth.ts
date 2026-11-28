import { createHash, timingSafeEqual } from "node:crypto";

/** ADMIN_PIN env var; defaults to "1234" only outside production. */
export function adminPin(): string | null {
  return process.env.ADMIN_PIN || (process.env.NODE_ENV !== "production" ? "1234" : null);
}

export function checkPin(candidate: unknown): boolean {
  const pin = adminPin();
  if (!pin || typeof candidate !== "string") return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(pin).digest();
  return timingSafeEqual(a, b);
}
