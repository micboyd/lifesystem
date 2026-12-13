import { Router } from 'express'
import { listLogs, createLog, updateLog, deleteLog, bulkDeleteLogs } from '../controllers/conditioningLogController'
import { requireAuth } from '../middleware/auth'

const router = Router()
router.use(requireAuth)

router.get('/', listLogs)
router.post('/', createLog)
router.post('/bulk-delete', bulkDeleteLogs)
router.put('/:id', updateLog)
router.delete('/:id', deleteLog)

export default router
