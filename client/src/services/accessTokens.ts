import api from './api'
import type { AccessToken, ApiResponse, TokenScope } from '../types'

export async function listAccessTokens(): Promise<AccessToken[]> {
    const res = await api.get<ApiResponse<AccessToken[]>>('/tokens')
    return res.data.data
}

/** Create a token. The returned `token` is the only time it can be read. */
export async function createAccessToken(input: {
    name: string
    scopes: TokenScope[]
    expiresInDays: number | null
}): Promise<AccessToken & { token: string }> {
    const res = await api.post<ApiResponse<AccessToken & { token: string }>>('/tokens', input)
    return res.data.data
}

export async function revokeAccessToken(id: string): Promise<void> {
    await api.delete(`/tokens/${id}`)
}

/** The server's message from a failed request, or a fallback. */
export function tokenError(err: unknown, fallback: string): string {
    const msg = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message
    return typeof msg === 'string' && msg ? msg : fallback
}

/** An app connected through OAuth, e.g. Claude's AdminLife connector. */
export interface ConnectedApp {
    _id: string
    name: string
    scopes: TokenScope[]
    connectedAt: string
    lastUsedAt: string | null
}

export async function listConnectedApps(): Promise<ConnectedApp[]> {
    const res = await api.get<ApiResponse<ConnectedApp[]>>('/tokens/connections')
    return res.data.data
}

export async function disconnectApp(id: string): Promise<void> {
    await api.delete(`/tokens/connections/${id}`)
}
