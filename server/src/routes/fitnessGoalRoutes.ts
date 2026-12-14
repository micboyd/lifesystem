import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    createFitnessGoal,
    deleteFitnessGoal,
    listFitnessGoals,
    updateFitnessGoal,
} from '../controllers/fitnessGoalController'

const router = Router()
router.use(requireAuth)

router.get('/', listFitnessGoals)
router.post('/', createFitnessGoal)
router.put('/:id', updateFitnessGoal)
router.delete('/:id', deleteFitnessGoal)

export default router
