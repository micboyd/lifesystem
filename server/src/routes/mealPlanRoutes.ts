import { Router } from 'express'
import { listEntries, createEntry, updateEntry, deleteEntry, reorderSlot, copyWeek, clearRange, createAwayNote } from '../controllers/mealPlanController'
import { requireAuth } from '../middleware/auth'
import { clearPlannerHttp, planMealsHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listEntries)
router.post('/', createEntry)
router.post('/apply', planMealsHttp)
router.post('/clear-range', clearPlannerHttp)
router.post('/reorder', reorderSlot)
router.post('/away', createAwayNote)
router.post('/copy-week', copyWeek)
router.post('/clear', clearRange)
router.patch('/:id', updateEntry)
router.delete('/:id', deleteEntry)

export default router
