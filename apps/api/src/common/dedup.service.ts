import { Injectable, Logger } from "@nestjs/common";
import Redis from "ioredis";

@Injectable()
export class DedupService {
  private readonly logger = new Logger(DedupService.name);
  private redis: Redis | null = null;
  private readonly memoryCache = new Map<string, number>();

  constructor() {
    const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
    try {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
        lazyConnect: true,
      });

      this.redis.on("error", (err) => {
        this.logger.warn(`Redis connection error: ${err.message}. Falling back to memory cache.`);
        this.redis = null;
      });

      this.redis.connect().catch((err) => {
        this.logger.warn(`Failed to connect to Redis: ${err.message}. Falling back to memory cache.`);
        this.redis = null;
      });
    } catch (err) {
      this.logger.warn(`Failed to initialize Redis client: ${err instanceof Error ? err.message : String(err)}. Using memory cache.`);
    }
  }

  async isDuplicate(hashKey: string, ttlSeconds = 300): Promise<boolean> {
    if (this.redis) {
      try {
        const result = await this.redis.set(hashKey, "1", "EX", ttlSeconds, "NX");
        return result === null; 
      } catch (err) {
        this.logger.warn(`Redis operation failed: ${err instanceof Error ? err.message : String(err)}. Falling back to memory.`);
      }
    }

    const now = Date.now();
    const expiry = this.memoryCache.get(hashKey);
    if (expiry && expiry > now) {
      return true; 
    }

    this.memoryCache.set(hashKey, now + ttlSeconds * 1000);
    return false; 
  }
}
