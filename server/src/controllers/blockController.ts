import { Response } from 'express'
import { isRealDate } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import { readBlocks } from '../imports/blocks'

/** GET /api/blocks?start=&end= : blocks touching the range; either end can be left out. */
export async function listBlocks(req: AuthRequest, res: Response) {
    const { start, end } = req.query
    if ((start !== undefined && !isRealDate(start)) || (end !== undefined && !isRealDate(end))) {
        res.status(400).json({ message: 'start and end must be real dates (YYYY-MM-DD)' })
        return
    }
    if (start && end && end < start) {
        res.status(400).json({ message: 'end is before start' })
        return
    }
    res.json({ message: 'OK', data: await readBlocks(req.userId!, { start, end }) })
}
