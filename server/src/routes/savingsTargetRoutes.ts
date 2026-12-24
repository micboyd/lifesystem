import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    listSavingsTargets, createSavingsTarget, updateSavingsTarget, deleteSavingsTarget,
} from '../controllers/savingsTargetController'
import { saveSavingsTargetHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listSavingsTargets)
router.post('/', createSavingsTarget)
router.post('/save', saveSavingsTargetHttp)
router.put('/:id', updateSavingsTarget)
router.delete('/:id', deleteSavingsTarget)

export default router
