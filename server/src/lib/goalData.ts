import { judging } from '@adminlife/shared'
import WorkoutLog from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import ConditioningSession from '../models/ConditioningSession'
import GarminActivity from '../models/GarminActivity'
import WeightLog from '../models/WeightLog'
import { storedHistory } from '../garmin/history'

type GoalData = judging.fitnessGoals.GoalData
type GoalRun = judging.fitnessGoals.GoalRun

/** A run the watch recorded, light: totals plus the time and distance series. */
export interface StoredRun extends GoalRun {
    activityId: string
    name: string
    /** The conditioning log this run was linked to, if any. */
    log: string | null
    avgHr: number | null
    /** Seconds in heart rate zones 1–5; empty without heart rate. */
    zoneS: number[]
}

/**
 * Every run kept in the app (not ones unlinked by hand), from `from` on.
 * GET /api/garmin/activities and the goal tools read the same list.
 */
export async function storedRuns(userId: string, from?: string | null): Promise<StoredRun[]> {
    const runs = await GarminActivity.find({ user: userId, dismissed: false, ...(from ? { date: { $gte: from } } : {}) })
        .select('activityId date summary chart.t chart.d zones log')
        .sort({ date: 1 })
        .lean()
    return runs.map((r) => ({
        activityId: r.activityId,
        date: r.date,
        name: r.summary?.name ?? '',
        typeKey: r.summary?.typeKey ?? '',
        distanceM: r.summary?.distanceM ?? null,
        durationS: r.summary?.durationS ?? null,
        movingS: r.summary?.movingS ?? null,
        t: r.chart?.t ?? [],
        d: r.chart?.d ?? [],
        log: r.log ? String(r.log) : null,
        avgHr: r.summary?.avgHr ?? null,
        zoneS: r.zones?.length ? [1, 2, 3, 4, 5].map((n) => r.zones.find((z) => z.zone === n)?.seconds ?? 0) : [],
    }))
}

/**
 * What fitness goals read, loaded once: the same records the Goals page loads
 * for itself, so the page and the MCP judge from the same data. `from` is the
 * earliest goal's start.
 */
export async function loadGoalData(userId: string, opts: { from?: string; restingHr?: boolean } = {}): Promise<GoalData> {
    const [workouts, conditioning, sessions, runs, history, body] = await Promise.all([
        WorkoutLog.find({ user: userId }).sort({ date: 1 }).lean(),
        ConditioningLog.find({ user: userId }).sort({ date: 1 }).lean(),
        ConditioningSession.find({ user: userId }).select('group').lean(),
        storedRuns(userId, opts.from),
        opts.restingHr ? storedHistory(userId) : Promise.resolve([]),
        WeightLog.find({ user: userId }).select('date weight bodyFat bodyFatMethod').sort({ date: 1 }).lean(),
    ])
    return {
        workouts: workouts as unknown as GoalData['workouts'],
        conditioning: conditioning as unknown as GoalData['conditioning'],
        sessionGroup: Object.fromEntries(sessions.map((s) => [String(s._id), s.group ? String(s.group) : null])),
        runs,
        restingHr: (history as { date: string; restingHr?: number }[])
            .filter((d) => typeof d.restingHr === 'number' && d.restingHr > 0)
            .map((d) => ({ date: d.date, bpm: d.restingHr! })),
        body: body.map((b) => ({ date: b.date, weight: b.weight, bodyFat: b.bodyFat, bodyFatMethod: b.bodyFatMethod })),
    }
}
