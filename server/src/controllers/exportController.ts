import { Response } from 'express'
import { MONTH_RE } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import { readFinanceMonth } from '../imports/finance'

/**
 * Read endpoints made for Claude and scripts (docs/mcp-plan.md §3.3): compact
 * projections, no Mongo ids, in shapes close to the matching import.
 */

/** GET /api/export/finance-month?month=YYYY-MM */
export async function exportFinanceMonth(req: AuthRequest, res: Response) {
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : ''
    if (!MONTH_RE.test(month)) {
        res.status(400).json({ message: 'month must be YYYY-MM' })
        return
    }
    res.json({ message: 'OK', data: await readFinanceMonth(req.userId!, month) })
}
