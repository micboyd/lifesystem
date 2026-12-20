import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    bulkDeleteFitnessGoals,
    bulkStartDateFitnessGoals,
    createFitnessGoal,
    deleteFitnessGoal,
    listFitnessGoals,
    updateFitnessGoal,
} from '../controllers/fitnessGoalController'

const router = Router()
router.use(requireAuth)

router.get('/', listFitnessGoals)
router.post('/', createFitnessGoal)
router.post('/bulk-delete', bulkDeleteFitnessGoals)
router.post('/bulk-start-date', bulkStartDateFitnessGoals)
router.put('/:id', updateFitnessGoal)
router.delete('/:id', deleteFitnessGoal)

export default router
