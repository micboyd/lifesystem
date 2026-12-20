import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { exportFinanceMonth, exportMealPlanner, exportMeals, exportNutritionPlans } from '../controllers/exportController'

const router = Router()
router.use(requireAuth)

router.get('/finance-month', exportFinanceMonth)
router.get('/meals', exportMeals)
router.get('/nutrition-plans', exportNutritionPlans)
router.get('/meal-planner', exportMealPlanner)

export default router
