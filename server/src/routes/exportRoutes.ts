import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { exportBodyLog, exportGoals, exportCalendar, exportFinanceMonth, exportFitnessLibrary, exportFitnessPlanner, exportMealPlanner, exportMeals, exportNutritionPlans } from '../controllers/exportController'

const router = Router()
router.use(requireAuth)

router.get('/finance-month', exportFinanceMonth)
router.get('/meals', exportMeals)
router.get('/nutrition-plans', exportNutritionPlans)
router.get('/meal-planner', exportMealPlanner)
router.get('/fitness-library', exportFitnessLibrary)
router.get('/fitness-planner', exportFitnessPlanner)
router.get('/calendar', exportCalendar)
router.get('/body-log', exportBodyLog)
router.get('/goals', exportGoals)

export default router
