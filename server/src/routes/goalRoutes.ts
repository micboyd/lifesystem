import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    listGoals,
    createGoal,
    updateGoal,
    deleteGoal,
    addMilestone,
    updateMilestone,
    deleteMilestone,
    reorderMilestones,
    addMeasureEntry,
    deleteMeasureEntry,
} from '../controllers/goalController'
import { deleteGoalsHttp, saveGoalsHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listGoals)
router.post('/', createGoal)
router.post('/apply', saveGoalsHttp)
router.post('/delete', deleteGoalsHttp)
router.put('/:id', updateGoal)
router.delete('/:id', deleteGoal)

router.post('/:id/milestones', addMilestone)
router.put('/:id/milestones/order', reorderMilestones)
router.put('/:id/milestones/:milestoneId', updateMilestone)
router.delete('/:id/milestones/:milestoneId', deleteMilestone)

router.post('/:id/entries', addMeasureEntry)
router.delete('/:id/entries/:date', deleteMeasureEntry)

export default router
