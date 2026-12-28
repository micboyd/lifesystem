import type { ClientSession, Types } from 'mongoose'
import ConditioningLog from '../models/ConditioningLog'
import ConditioningSession from '../models/ConditioningSession'

/**
 * Conditioning sessions are gone from the library: let their logs go. The logs
 * keep their name and type snapshot, and take the category their session had,
 * so they still count in that category's records.
 */
export async function unlinkSessionLogs(
    userId: string | Types.ObjectId | undefined,
    ids: (string | Types.ObjectId)[],
    session?: ClientSession
): Promise<void> {
    const o = session ? { session } : {}
    const gone = await ConditioningSession.find({ user: userId, _id: { $in: ids }, group: { $ne: null } }, null, {
        withDeleted: true,
        ...o,
    })
        .select('group')
        .lean()
    for (const s of gone) await ConditioningLog.updateMany({ user: userId, session: s._id }, { $set: { group: s.group } }, o)
    await ConditioningLog.updateMany({ user: userId, session: { $in: ids } }, { $set: { session: null } }, o)
}
