import { Router } from 'express'
import { listLogs, createLog, updateLog, deleteLog, bulkDeleteLogs } from '../controllers/workoutLogController'
import { requireAuth } from '../middleware/auth'
import { saveFitnessLogsHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listLogs)
router.post('/', createLog)
router.post('/bulk-delete', bulkDeleteLogs)
router.post('/apply', saveFitnessLogsHttp)
router.put('/:id', updateLog)
router.delete('/:id', deleteLog)

export default router
