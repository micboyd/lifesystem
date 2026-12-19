/**
 * Token-bucket rate limiting, in memory.
 *
 * Each key (a token and the kind of request) holds a bucket of `capacity`
 * credits that refills continuously at `capacity / windowMs`. A request
 * takes one credit; an empty bucket answers with how long until the next.
 *
 * In memory is right for one Heroku dyno. Scaled out, each dyno would
 * enforce its own limit, and this moves to a shared store.
 */

export interface RateLimitResult {
    ok: boolean
    /** Whole seconds until a credit is free again (0 when ok). */
    retryAfterSec: number
    remaining: number
}

interface Bucket {
    credits: number
    at: number
}

export class RateLimiter {
    private buckets = new Map<string, Bucket>()
    private readonly perMs: number

    constructor(
        readonly capacity: number,
        readonly windowMs: number,
        private readonly now: () => number = Date.now
    ) {
        this.perMs = capacity / windowMs
    }

    private bucket(key: string): Bucket {
        const t = this.now()
        const b = this.buckets.get(key)
        if (!b) return { credits: this.capacity, at: t }
        return { credits: Math.min(this.capacity, b.credits + (t - b.at) * this.perMs), at: t }
    }

    /** Spend a credit for `key`, if there is one. */
    take(key: string): RateLimitResult {
        const b = this.bucket(key)
        if (b.credits >= 1) {
            b.credits -= 1
            this.buckets.set(key, b)
            this.prune()
            return { ok: true, retryAfterSec: 0, remaining: Math.floor(b.credits) }
        }
        this.buckets.set(key, b)
        return { ok: false, retryAfterSec: Math.ceil((1 - b.credits) / this.perMs / 1000), remaining: 0 }
    }

    /** Whether `key` has a credit left, without spending it. */
    check(key: string): RateLimitResult {
        const b = this.bucket(key)
        return b.credits >= 1
            ? { ok: true, retryAfterSec: 0, remaining: Math.floor(b.credits) }
            : { ok: false, retryAfterSec: Math.ceil((1 - b.credits) / this.perMs / 1000), remaining: 0 }
    }

    /** Drop buckets that have refilled completely: they hold nothing a new one wouldn't. */
    private prune() {
        if (this.buckets.size < 1000) return
        const t = this.now()
        for (const [k, b] of this.buckets) {
            if (b.credits + (t - b.at) * this.perMs >= this.capacity) this.buckets.delete(k)
        }
    }

    /** How many keys are being tracked (for tests). */
    get size(): number {
        return this.buckets.size
    }
}

/** Limits for token-authenticated requests. Browser sessions aren't limited. */
export const tokenReadLimiter = new RateLimiter(120, 60_000)
export const tokenWriteLimiter = new RateLimiter(20, 60_000)
/** Failed token lookups per client IP — stops guessing. */
export const tokenFailureLimiter = new RateLimiter(10, 60_000)
