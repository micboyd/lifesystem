import { ApiError, type ApiClient, type ApiClientFactory, type FinanceApplyResult, type FinanceMonth } from '@adminlife/shared'

/**
 * The ApiClient for the stdio build: the AdminLife REST API over HTTPS with
 * a personal access token. Every request says it comes from the MCP server
 * and which tool made it, which the audit log records.
 */
export interface HttpApiOptions {
    /** The API host, e.g. https://<app>.herokuapp.com (a trailing /api is fine). */
    baseUrl: string
    token: string
    version: string
    fetch?: typeof fetch
}

export function normaliseBaseUrl(raw: string): string {
    return raw.trim().replace(/\/+$/, '').replace(/\/api$/, '')
}

export function httpApi(opts: HttpApiOptions): ApiClientFactory {
    const base = normaliseBaseUrl(opts.baseUrl)
    const doFetch = opts.fetch ?? fetch

    return (tool: string): ApiClient => {
        async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
            const res = await doFetch(`${base}/api${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${opts.token}`,
                    'X-AdminLife-Client': `mcp/${opts.version}`,
                    'X-AdminLife-Tool': tool,
                    Accept: 'application/json',
                    ...(body !== undefined && { 'Content-Type': 'application/json' }),
                },
                ...(body !== undefined && { body: JSON.stringify(body) }),
            })
            const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
            return { status: res.status, json }
        }
        const fail = (status: number, json: Record<string, unknown>) =>
            new ApiError(status, typeof json.message === 'string' ? json.message : `AdminLife answered ${status}.`)

        return {
            async getFinanceMonth(month) {
                const { status, json } = await call('GET', `/export/finance-month?month=${encodeURIComponent(month)}`)
                if (status !== 200) throw fail(status, json)
                return json.data as FinanceMonth
            },
            async applyFinancePlan(plan, { dryRun }) {
                const { status, json } = await call('POST', `/finances/import${dryRun ? '?dryRun=1' : ''}`, plan)
                // A plan with errors comes back as a 400 that still carries the full result.
                if ((status === 200 || status === 400) && json.result) return json.result as FinanceApplyResult
                throw fail(status, json)
            },
        }
    }
}
