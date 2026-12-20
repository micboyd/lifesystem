import type { FinanceApplyResult } from '../finance/changes'
import type { FinanceMonth } from '../finance/month'

/**
 * What the MCP tools need from AdminLife. The tools depend only on this, so
 * one set of tools serves two builds:
 *
 * - the remote server (/mcp on the API) implements it in-process, calling the
 *   same apply/read functions the REST routes use, as the signed-in user;
 * - the stdio build (mcp/) implements it over HTTPS with a personal token.
 *
 * Each client is made for one tool call, so it can record which tool ran.
 */
export interface ApiClient {
    getFinanceMonth(month: string): Promise<FinanceMonth>
    applyFinancePlan(plan: unknown, opts: { dryRun: boolean }): Promise<FinanceApplyResult>
}

/** Makes the client for one call of the named tool. */
export type ApiClientFactory = (toolName: string) => ApiClient

/** A refusal the caller should see as is (bad input, missing scope, rate limit). */
export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        readonly details?: unknown
    ) {
        super(message)
        this.name = 'ApiError'
    }
}
