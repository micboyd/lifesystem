import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import {
    getShopping,
    addToShopping,
    addShoppingItem,
    updateShoppingGroup,
    deleteShoppingGroup,
    tickShopping,
    clearShopping,
    setPrep,
} from '../controllers/shoppingController'
import { listIngredientUnits, saveIngredientUnit, deleteIngredientUnit } from '../controllers/ingredientUnitController'

const router = Router()
router.use(requireAuth)

router.get('/', getShopping)
router.post('/add', addToShopping)
router.post('/items', addShoppingItem)
router.patch('/groups/:id', updateShoppingGroup)
router.delete('/groups/:id', deleteShoppingGroup)
router.post('/tick', tickShopping)
router.post('/clear', clearShopping)
router.put('/prep', setPrep)

// Pack sizes: how each ingredient is sold, for "≈ 3 heads" on the list.
router.get('/units', listIngredientUnits)
router.put('/units', saveIngredientUnit)
router.delete('/units/:id', deleteIngredientUnit)

export default router
