import { Router } from 'express'
import { listTokens, createToken, revokeToken, listConnections, revokeConnection } from '../controllers/accessTokenController'
import { requireAuth } from '../middleware/auth'

const router = Router()

// requireAuth turns access tokens away from /api/tokens, so only a signed-in session gets here.
router.use(requireAuth)

router.get('/connections', listConnections)
router.delete('/connections/:id', revokeConnection)
router.get('/', listTokens)
router.post('/', createToken)
router.delete('/:id', revokeToken)

export default router
