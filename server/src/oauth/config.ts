import type { Request } from 'express'

/**
 * Where this server is reachable from outside, for OAuth metadata and the
 * resource URL tokens are bound to. Set PUBLIC_BASE_URL in production (the
 * Heroku API host) and when testing through a tunnel; otherwise it is taken
 * from the request (Heroku's proxy headers are trusted).
 */
export function publicBaseUrl(req: Pick<Request, 'protocol' | 'get'>): string {
    const env = process.env.PUBLIC_BASE_URL?.trim()
    if (env) return env.replace(/\/+$/, '')
    return `${req.protocol}://${req.get('host')}`
}

export const mcpUrlFor = (base: string) => `${base}/mcp`

/** Signs the consent form. Null (OAuth off) when unset or too short to be a real secret. */
export function oauthSecret(): string | null {
    const s = process.env.OAUTH_SECRET
    return s && s.length >= 32 ? s : null
}
