import { Router } from 'express'
import {
    listEntries,
    createEntry,
    updateEntry,
    reorderSlot,
    deleteEntry,
    copyWeek,
    clearRange,
    restoreWeek,
    listNotes,
    saveNote,
    deleteNote,
} from '../controllers/fitnessPlanController'
import {
    listLocations,
    createLocation,
    updateLocation,
    deleteLocation,
} from '../controllers/fitnessLocationController'
import { requireAuth } from '../middleware/auth'
import { editFitnessPlannerHttp } from '../controllers/nutritionApplyController'

const router = Router()
router.use(requireAuth)

router.get('/', listEntries)
router.post('/', createEntry)
router.post('/copy-week', copyWeek)
router.post('/clear', clearRange)
router.post('/apply', editFitnessPlannerHttp)
router.put('/reorder', reorderSlot)
router.put('/week', restoreWeek)

// Day / week flag + label notes (kept above the /:id routes so they don't shadow).
router.get('/notes', listNotes)
router.put('/notes', saveNote)
router.delete('/notes/:id', deleteNote)

// Where the user trains, kept in the main settings.
router.get('/locations', listLocations)
router.post('/locations', createLocation)
router.put('/locations/:id', updateLocation)
router.delete('/locations/:id', deleteLocation)

router.patch('/:id', updateEntry)
router.delete('/:id', deleteEntry)

export default router
