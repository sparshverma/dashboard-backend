import { Injectable, Logger } from "@nestjs/common";

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const SCHEMA_TTL_MS = 10 * 60 * 1000;

export const CACHE_TTL = {
  DEFAULT: DEFAULT_TTL_MS,
  SCHEMA: SCHEMA_TTL_MS,
} as const;

@Injectable()
export class AnalyticsCacheService {
  private readonly logger = new Logger(AnalyticsCacheService.name);
  private readonly store = new Map<string, CacheEntry<unknown>>();

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.data as T;
  }

  set<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS): void {
    this.store.set(key, { data: value, expiresAt: Date.now() + ttlMs });
  }

  invalidatePrefix(prefix: string): void {
    let count = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        count++;
      }
    }
    if (count > 0) {
      this.logger.debug(`Invalidated ${count} cache entries with prefix "${prefix}"`);
    }
  }

  buildKey(...parts: (string | undefined)[]): string {
    return parts.map((p) => p ?? "").join(":");
  }

  size(): number {
    return this.store.size;
  }
}
