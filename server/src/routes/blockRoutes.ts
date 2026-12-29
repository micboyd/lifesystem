import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { listBlocks } from '../controllers/blockController'
import { editBlocksHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listBlocks)
router.post('/apply', editBlocksHttp)

export default router
