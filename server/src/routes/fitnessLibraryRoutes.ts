import { Router } from 'express'
import { exportLibrary, previewImport, runImport } from '../controllers/fitnessLibraryController'
import { requireAuth } from '../middleware/auth'

const router = Router()
router.use(requireAuth)

router.get('/export', exportLibrary)
router.post('/import/preview', previewImport)
router.post('/import', runImport)

export default router
