import { Response } from 'express'
import { AuthRequest } from '../middleware/auth'
import IngredientUnit from '../models/IngredientUnit'
import { keyOf } from './shoppingController'

/**
 * Pack sizes: how each ingredient is sold ("a head of broccoli ≈ 380 g"), so
 * the shopping list can say how many to pick up. Kept by line key, so
 * "Broccoli, small florets" and "broccoli" share one.
 */

/** What's bought, without the notes: "Broccoli, small florets" → "Broccoli", "Butter beans (tin, drained)" → "Butter beans". */
export function baseName(name: string): string {
    return name
        .replace(/\([^)]*\)?/g, ' ')
        .split(',')[0]
        .trim()
        .replace(/\s+/g, ' ')
}

/** Reads `{ name, unit, grams }` — or says why it isn’t one. */
export function readUnit(
    body: unknown
): { name: string; key: string; unit: string; grams: number } | string {
    const b = (body ?? {}) as Record<string, unknown>
    const name = typeof b.name === 'string' ? baseName(b.name) : ''
    const unit = typeof b.unit === 'string' ? b.unit.trim().toLowerCase().replace(/\s+/g, ' ') : ''
    const grams = typeof b.grams === 'number' ? b.grams : Number(b.grams)
    if (!name || !keyOf(name)) return 'name is required'
    if (!unit || unit.length > 30) return 'unit is required, e.g. "head"'
    if (!Number.isFinite(grams) || grams < 1 || grams > 100000)
        return 'grams must be a weight in grams'
    return { name, key: keyOf(name), unit, grams: Math.round(grams) }
}

export async function listIngredientUnits(req: AuthRequest, res: Response) {
    const units = await IngredientUnit.find({ user: req.userId }).sort({ key: 1 })
    res.json({ message: 'OK', data: units })
}

/** PUT /api/shopping/units — sets one ingredient's size, adding it or replacing the one there. */
export async function saveIngredientUnit(req: AuthRequest, res: Response) {
    const u = readUnit(req.body)
    if (typeof u === 'string') {
        res.status(400).json({ message: u })
        return
    }
    const unit = await IngredientUnit.findOneAndUpdate(
        { user: req.userId, key: u.key },
        { $set: { name: u.name, unit: u.unit, grams: u.grams } },
        { upsert: true, new: true }
    )
    res.json({ message: 'Saved', data: unit })
}

export async function deleteIngredientUnit(req: AuthRequest, res: Response) {
    const unit = await IngredientUnit.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!unit) {
        res.status(404).json({ message: 'Size not found' })
        return
    }
    res.json({ message: 'Deleted', data: null })
}
