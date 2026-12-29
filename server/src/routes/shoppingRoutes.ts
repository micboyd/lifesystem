import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { getShopping, addShoppingItem, deleteShoppingItem, tickShopping } from '../controllers/shoppingController'
import { listIngredientUnits, saveIngredientUnit, deleteIngredientUnit } from '../controllers/ingredientUnitController'

const router = Router()
router.use(requireAuth)

router.get('/', getShopping)
router.post('/tick', tickShopping)
router.post('/items', addShoppingItem)
router.delete('/items/:id', deleteShoppingItem)

// Pack sizes: how each ingredient is sold, for "≈ 3 heads" on the list.
router.get('/units', listIngredientUnits)
router.put('/units', saveIngredientUnit)
router.delete('/units/:id', deleteIngredientUnit)

export default router
