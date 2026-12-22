import { Router } from 'express'
import { exportLibrary, previewImport, runImport } from '../controllers/fitnessLibraryController'
import { requireAuth } from '../middleware/auth'
import { deleteFitnessItemsHttp, saveFitnessLibraryHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/export', exportLibrary)
router.post('/import/preview', previewImport)
router.post('/import', runImport)
router.post('/save', saveFitnessLibraryHttp)
router.post('/delete', deleteFitnessItemsHttp)

export default router
