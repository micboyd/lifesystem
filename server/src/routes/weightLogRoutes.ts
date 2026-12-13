import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    bulkDeleteWeightLogs,
    listWeightLogs,
    upsertWeightLog,
    deleteWeightLog,
    updateWeightLog,
} from '../controllers/weightLogController'

const router = Router()
router.use(requireAuth)

router.get('/', listWeightLogs)
router.post('/', upsertWeightLog)
router.post('/bulk-delete', bulkDeleteWeightLogs)
router.put('/:id', updateWeightLog)
router.delete('/:id', deleteWeightLog)

export default router
