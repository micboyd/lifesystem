import { Router } from 'express'
import { requireAuth } from '../middleware/auth'
import { exportBodyLog, exportGoals, exportPersonalBests, exportSavingsTargets, exportWeeklyReview, exportTrainingPlans, exportCalendar, exportFinanceMonth, exportFitnessLibrary, exportFitnessPlanner, exportMealPlanner, exportMeals, exportNutritionPlans } from '../controllers/exportController'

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
router.get('/training-plans', exportTrainingPlans)
router.get('/personal-bests', exportPersonalBests)
router.get('/savings-targets', exportSavingsTargets)
router.get('/weekly-review', exportWeeklyReview)

export default router
