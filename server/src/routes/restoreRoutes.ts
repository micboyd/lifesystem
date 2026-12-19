import { Router } from 'express'
import { restoreDeleted } from '../controllers/restoreController'
import { requireAuth } from '../middleware/auth'

const router = Router()
router.use(requireAuth)

router.post('/', restoreDeleted)

export default router
