import { Router } from 'express'
import {
    listEvents,
    createEvent,
    updateEvent,
    updateEventOccurrence,
    deleteEvent,
} from '../controllers/eventController'
import { requireAuth } from '../middleware/auth'
import { editCalendarEventsHttp } from '../controllers/nutritionApplyController'

const router = Router()

// Every event route is scoped to the signed-in user.
router.use(requireAuth)

router.get('/', listEvents)
router.post('/apply', editCalendarEventsHttp)
router.post('/', createEvent)
router.put('/:id/occurrence', updateEventOccurrence)
router.put('/:id', updateEvent)
router.delete('/:id', deleteEvent)

export default router
