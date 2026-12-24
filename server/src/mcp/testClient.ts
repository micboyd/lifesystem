import { expect } from 'vitest'
import { randomBytes, createHash } from 'crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

/**
 * Connecting to the remote MCP the way Claude does (register, sign in on the
 * consent page, PKCE token swap, then MCP over HTTP), for the end-to-end tests.
 */

export const REDIRECT = 'http://localhost:6274/oauth/callback'

export interface Target {
    base: string
    email: string
    password: string
}

export const form = (o: Record<string, string>) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(o).toString(),
    redirect: 'manual' as const,
})

/** Register, authorize and exchange; returns the token response. */
export async function connect(t: Target, opts: { allowWrite: boolean }): Promise<Record<string, string>> {
    const { base, email: EMAIL, password: PASSWORD } = t
    const reg = await (await fetch(`${base}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'Test client', redirect_uris: [REDIRECT] }),
    })).json() as Record<string, string>
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const q = new URLSearchParams({
        client_id: reg.client_id,
        redirect_uri: REDIRECT,
        response_type: 'code',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'read write',
        state: 'xyz',
        resource: `${base}/mcp`,
    })
    const page = await fetch(`${base}/authorize?${q}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    const html = await page.text()
    expect(html).toContain('Test client')
    const signed = html.match(/name="request" value="([^"]+)"/)![1]

    const wrong = await fetch(`${base}/authorize`, form({ request: signed, email: EMAIL, password: 'nope', action: 'allow' }))
    expect(wrong.status).toBe(401)

    const fields: Record<string, string> = { request: signed, email: EMAIL, password: PASSWORD, action: 'allow' }
    if (opts.allowWrite) fields.allow_write = 'on'
    const ok = await fetch(`${base}/authorize`, form(fields))
    expect(ok.status).toBe(302)
    const back = new URL(ok.headers.get('location')!)
    expect(back.origin + back.pathname).toBe(REDIRECT)
    expect(back.searchParams.get('state')).toBe('xyz')

    const tokenRes = await fetch(
        `${base}/token`,
        form({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: verifier, redirect_uri: REDIRECT, client_id: reg.client_id, resource: `${base}/mcp` })
    )
    expect(tokenRes.status).toBe(200)
    expect(tokenRes.headers.get('cache-control')).toBe('no-store')
    return { ...((await tokenRes.json()) as Record<string, string>), clientId: reg.client_id }
}

export async function mcpClient(base: string, accessToken: string) {
    const client = new Client({ name: 'e2e', version: '1' })
    await client.connect(
        new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${accessToken}` } } })
    )
    return client
}

export const textOf = (r: unknown) => JSON.parse((r as { content: { text: string }[] }).content[0].text)
