/**
 * Fixed-window, in-memory rate limiter keyed by client IP.
 * Small enough for a single-instance app; not shared across replicas.
 */
export function createRateLimiter({ windowMs = 10 * 60 * 1000, max = 8 } = {}) {
  const hits = new Map();

  function sweep(now) {
    if (hits.size < 5000) return;
    for (const [key, entry] of hits) {
      if (now - entry.start >= windowMs) hits.delete(key);
    }
  }

  return function check(key, now = Date.now()) {
    sweep(now);
    const entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      hits.set(key, { start: now, count: 1 });
      return { allowed: true, remaining: max - 1 };
    }
    if (entry.count >= max) {
      const retryAfter = Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    }
    entry.count += 1;
    return { allowed: true, remaining: max - entry.count };
  };
}
