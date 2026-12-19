import { describe, expect, it } from 'vitest'
import { RateLimiter } from './rateLimit'

function clock(start = 0) {
    let t = start
    return { now: () => t, advance: (ms: number) => (t += ms) }
}

describe('RateLimiter', () => {
    it('allows up to capacity, then refuses with a retry time', () => {
        const c = clock()
        const rl = new RateLimiter(3, 60_000, c.now)
        expect(rl.take('a').ok).toBe(true)
        expect(rl.take('a').ok).toBe(true)
        expect(rl.take('a')).toEqual({ ok: true, retryAfterSec: 0, remaining: 0 })
        const refused = rl.take('a')
        expect(refused.ok).toBe(false)
        expect(refused.retryAfterSec).toBe(20) // one credit every 20 s
    })

    it('refills over time', () => {
        const c = clock()
        const rl = new RateLimiter(2, 60_000, c.now)
        rl.take('a')
        rl.take('a')
        expect(rl.take('a').ok).toBe(false)
        c.advance(30_000)
        expect(rl.take('a').ok).toBe(true)
        expect(rl.take('a').ok).toBe(false)
        c.advance(10 * 60_000)
        expect(rl.check('a').remaining).toBe(2) // never above capacity
    })

    it('keeps keys apart', () => {
        const rl = new RateLimiter(1, 60_000, clock().now)
        expect(rl.take('a').ok).toBe(true)
        expect(rl.take('a').ok).toBe(false)
        expect(rl.take('b').ok).toBe(true)
    })

    it('check does not spend', () => {
        const rl = new RateLimiter(1, 60_000, clock().now)
        expect(rl.check('a').ok).toBe(true)
        expect(rl.check('a').ok).toBe(true)
        expect(rl.take('a').ok).toBe(true)
        expect(rl.check('a').ok).toBe(false)
    })

    it('forgets idle keys once there are many', () => {
        const c = clock()
        const rl = new RateLimiter(5, 60_000, c.now)
        for (let i = 0; i < 1000; i++) rl.take(`k${i}`)
        c.advance(60_000)
        rl.take('fresh')
        expect(rl.size).toBe(1)
    })
})
