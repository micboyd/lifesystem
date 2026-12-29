import { Types } from 'mongoose'
import FitnessLocation from '../models/FitnessLocation'
import FitnessPlanEntry from '../models/FitnessPlanEntry'

type Id = Types.ObjectId | string

/**
 * The location a request names, checked to be the user's: an id, or null to
 * clear. Undefined when it didn't say, or named something unknown.
 */
export async function readLocation(userId: Id, raw: unknown): Promise<Types.ObjectId | null | undefined> {
    if (raw === null) return null
    if (typeof raw !== 'string' || !Types.ObjectId.isValid(raw)) return undefined
    return (await FitnessLocation.exists({ _id: raw, user: userId })) ? new Types.ObjectId(raw) : undefined
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/**
 * Where each library item is usually done, for entries placed without a
 * location (a plan, an import): the same day's entry if there was one, else the
 * latest on that weekday, else the latest at all. Read it before clearing the
 * entries being replaced, or their locations are lost with them.
 */
export async function usualLocations(
    userId: Id,
    items: Iterable<unknown>
): Promise<(date: string, item: unknown) => Types.ObjectId | null> {
    const ids = [...new Set([...items].filter(Boolean).map(String))]
    const past = ids.length
        ? await FitnessPlanEntry.find({
              user: userId,
              location: { $ne: null },
              $or: [{ workout: { $in: ids } }, { session: { $in: ids } }],
          })
              .sort({ date: -1 })
              .select('date workout session location')
              .lean()
        : []
    const byItem = new Map<string, typeof past>()
    for (const e of past) {
        const key = String(e.workout ?? e.session)
        const held = byItem.get(key)
        if (held) held.push(e)
        else byItem.set(key, [e])
    }
    return (date, item) => {
        const held = byItem.get(String(item)) ?? []
        const best =
            held.find((e) => e.date === date) ?? held.find((e) => weekday(e.date) === weekday(date)) ?? held[0]
        return best?.location ?? null
    }
}
