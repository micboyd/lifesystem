import { Router } from 'express'
import { listTokens, createToken, revokeToken } from '../controllers/accessTokenController'
import { requireAuth } from '../middleware/auth'

const router = Router()

// requireAuth turns access tokens away from /api/tokens, so only a signed-in session gets here.
router.use(requireAuth)

router.get('/', listTokens)
router.post('/', createToken)
router.delete('/:id', revokeToken)

export default router
