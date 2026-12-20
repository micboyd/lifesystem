import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { exportFinanceMonth } from '../controllers/exportController'

const router = Router()
router.use(requireAuth)

router.get('/finance-month', exportFinanceMonth)

export default router
