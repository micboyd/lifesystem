import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    bulkDeleteBirthdays,
    listBirthdays,
    createBirthday,
    updateBirthday,
    deleteBirthday,
} from '../controllers/birthdayController'

const router = Router()
router.use(requireAuth)

router.get('/', listBirthdays)
router.post('/', createBirthday)
router.post('/bulk-delete', bulkDeleteBirthdays)
router.put('/:id', updateBirthday)
router.delete('/:id', deleteBirthday)

export default router
