import { Router } from 'express'
import { listMeals, createMeal, updateMeal, deleteMeal, deleteAllMeals, bulkDeleteMeals, importMeals, lastImport, undoImport } from '../controllers/mealController'
import { requireAuth } from '../middleware/auth'
import { deleteMealsHttp, saveMealsHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listMeals)
router.post('/', createMeal)
router.post('/save', saveMealsHttp)
router.post('/delete', deleteMealsHttp)
router.post('/import', importMeals)
router.get('/import/last', lastImport)
router.delete('/import/last', undoImport)
router.post('/bulk-delete', bulkDeleteMeals)
router.delete('/', deleteAllMeals)
router.put('/:id', updateMeal)
router.delete('/:id', deleteMeal)

export default router
