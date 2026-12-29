import { Response } from 'express'
import { MAX_FITNESS_LOCATIONS } from '@adminlife/shared'
import { AuthRequest } from '../middleware/auth'
import FitnessLocation, {
    FITNESS_LOCATION_COLORS,
    FitnessLocationColor,
} from '../models/FitnessLocation'
import FitnessPlanEntry from '../models/FitnessPlanEntry'

function readName(raw: unknown): string {
    return typeof raw === 'string' ? raw.trim().slice(0, 40) : ''
}

function readColor(raw: unknown): FitnessLocationColor | undefined {
    return FITNESS_LOCATION_COLORS.find((c) => c === raw)
}

/** GET /api/fitness-plan/locations — in the order they were added. */
export async function listLocations(req: AuthRequest, res: Response) {
    const locations = await FitnessLocation.find({ user: req.userId }).sort({ createdAt: 1 })
    res.json({ message: 'OK', data: locations })
}

/** POST /api/fitness-plan/locations — takes the first unused colour unless one is sent. */
export async function createLocation(req: AuthRequest, res: Response) {
    const name = readName(req.body.name)
    if (!name) {
        res.status(400).json({ message: 'name is required' })
        return
    }
    const held = await FitnessLocation.find({ user: req.userId })
    if (held.length >= MAX_FITNESS_LOCATIONS) {
        res.status(400).json({ message: `You can have up to ${MAX_FITNESS_LOCATIONS} locations.` })
        return
    }
    const color =
        readColor(req.body.color) ?? FITNESS_LOCATION_COLORS.find((c) => !held.some((l) => l.color === c))
    const location = await FitnessLocation.create({ user: req.userId, name, color })
    res.status(201).json({ message: 'Created', data: location })
}

/** PUT /api/fitness-plan/locations/:id — rename or recolour. */
export async function updateLocation(req: AuthRequest, res: Response) {
    const name = readName(req.body.name)
    const color = readColor(req.body.color)
    const location = await FitnessLocation.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $set: { ...(name ? { name } : {}), ...(color ? { color } : {}) } },
        { new: true }
    )
    if (!location) {
        res.status(404).json({ message: 'Location not found' })
        return
    }
    res.json({ message: 'Saved', data: location })
}

/** DELETE /api/fitness-plan/locations/:id — entries there are left without one. */
export async function deleteLocation(req: AuthRequest, res: Response) {
    const location = await FitnessLocation.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!location) {
        res.status(404).json({ message: 'Location not found' })
        return
    }
    await FitnessPlanEntry.updateMany({ user: req.userId, location: location._id }, { $set: { location: null } })
    res.json({ message: 'Deleted', data: location })
}
