import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import { contextFromRequest } from '../lib/audit'
import { applyFinance } from '../imports/finance'

/**
 * POST /api/finances/import — apply a finance plan document.
 * `?dryRun=1` returns the summary without writing anything (the preview).
 * The document is checked in full first; if anything is wrong nothing is written.
 *
 * Same path as the MCP tool (imports/finance.applyFinance). `data` is the
 * planner's summary the paste panel reads; `result` is the apply contract
 * (field-level changes, counts, audit id).
 */
export async function importFinancePlan(req: AuthRequest, res: Response) {
    const dryRun = req.query.dryRun === '1'
    const { result, plan } = await applyFinance(contextFromRequest(req), req.body, { dryRun })

    if (!result.ok) {
        res.status(400).json({ message: `Import failed. ${plan.errors.join(' ')}`, errors: plan.errors, result })
        return
    }
    if (result.auditId) req.auditId = result.auditId
    res.json({ message: dryRun ? 'Preview' : 'Imported', data: plan.summary, result })
}
