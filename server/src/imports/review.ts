import { byTier, judging, type WeeklyReviewView } from '@adminlife/shared'
import WorkoutLog from '../models/WorkoutLog'
import ConditioningLog from '../models/ConditioningLog'
import MealPlanEntry from '../models/MealPlanEntry'
import NutritionPhase from '../models/NutritionPhase'
import WeightLog from '../models/WeightLog'
import DailyEnergy from '../models/DailyEnergy'
import TrainingPlan from '../models/TrainingPlan'
import User from '../models/User'
import { storedHistory } from '../garmin/history'
import { spendBetween } from '../controllers/starlingController'
import { readCalendar } from './calendar'
import { readGoals } from './goals'
import { plannerForDayTypes, ukToday } from './nutrition'

/**
 * get_weekly_review: the app's Weekly review page, worked out on the server
 * from the same shared judging (consistency, weeklyReview, nutritionTargets,
 * nutritionTrend, planPace, alcohol, goals), plus the goals, the next 14 days
 * and drinking. Read-only.
 */

const j = judging
type Entry = judging.judgingTypes.FitnessPlanEntry
const addDays = j.dates.addDays
const json = <X>(v: unknown) => JSON.parse(JSON.stringify(v)) as X
const sleepView = (s: judging.weeklyReview.SleepWeek | null) =>
    s ? { average_min: Math.round(s.averageMin), average: j.weeklyReview.sleepLabel(s.averageMin), nights: s.nights, short_nights: s.shortNights } : null
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const weekday = (d: string) => WEEKDAYS[(new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7]
const prevMonth = (m: string) => j.dates.shiftYearMonth(m, -1)

export async function readWeeklyReview(userId: string, q: { today?: string } = {}): Promise<WeeklyReviewView> {
    const today = q.today ?? ukToday()
    const week = j.weeklyReview.reviewWindow(today)
    const before = { start: addDays(week.start, -7), end: addDays(week.start, -1) }
    const from = before.start
    const aheadEnd = addDays(today, 13)
    const thisMonth = today.slice(0, 7)
    const lastMonth = prevMonth(thisMonth)
    const missing: string[] = []
    const monthEnd = addDays(`${j.dates.shiftYearMonth(thisMonth, 1)}-01`, -1)

    const [training, workoutLogs, conditioningLogs, meals, phases, weightLogs, energy, user, goals, calendar, plans, watch, spend] = await Promise.all([
        // Whole weeks: a Plan that balances its week needs every day of it.
        plannerForDayTypes(userId, j.nutritionTargets.mondayOfIso(from), addDays(j.nutritionTargets.mondayOfIso(aheadEnd), 6)),
        WorkoutLog.find({ user: userId, date: { $gte: addDays(from, -1), $lte: today } }).lean(),
        ConditioningLog.find({ user: userId, date: { $gte: addDays(from, -1), $lte: today } }).lean(),
        MealPlanEntry.find({ user: userId, date: { $gte: from, $lte: today } }).lean(),
        NutritionPhase.find({ user: userId }).sort({ startDate: 1 }).lean(),
        // A weigh-in is due after one in the 30 days before.
        WeightLog.find({ user: userId, date: { $gte: addDays(from, -Math.max(j.consistency.WEIGH_IN_HABIT_DAYS, 120)) } }).sort({ date: 1 }).lean(),
        DailyEnergy.find({ user: userId, date: { $gte: from, $lte: today } }).lean(),
        User.findById(userId).select('settings').lean(),
        readGoals(userId, { status: 'active', today }),
        readCalendar(userId, { start: `${lastMonth}-01`, end: aheadEnd > monthEnd ? aheadEnd : monthEnd }).catch(() => (missing.push('calendar'), null)),
        TrainingPlan.find({ user: userId }).select('name phases').lean(),
        storedHistory(userId).catch(() => (missing.push('sleep'), [])),
        spendBetween(userId, before.start, week.end).catch(() => (missing.push('spending'), null)),
    ])

    const settings = (user as { settings?: { macroGoals?: unknown; bodyGoals?: { weeklyRate?: number } } } | null)?.settings
    const plainPhases = json<judging.judgingTypes.NutritionPhase[]>(phases)
    const fitness = json<Entry[]>(training)
    const weights = json<judging.judgingTypes.WeightLog[]>(weightLogs)
    const records = j.consistency.dayRecords({
        from,
        today,
        training: fitness,
        workoutLogs: json(workoutLogs),
        conditioningLogs: json(conditioningLogs),
        meals: json(meals),
        targetsOn: (date) => {
            const t = j.nutritionTargets.effectiveTargetsFor(date, plainPhases, (settings?.macroGoals as never) ?? null, fitness)
            return { goals: t.goals, kind: t.phase?.kind ?? null }
        },
        weightLogs: weights,
        energy: json(energy),
    })
    const scoresBetween = (a: string, b: string) => j.consistency.summarise(records.filter((d) => d.date >= a && d.date <= b), today)
    const scores = scoresBetween(week.start, week.end)
    const prior = scoresBetween(before.start, before.end)

    const watchDays = (watch as judging.weeklyReview.WatchDay[]) ?? []
    const sleep = j.weeklyReview.sleepBetween(watchDays, week.start, week.end)
    const spendView = spend ? { week: j.weeklyReview.everydaySpendBetween(json(spend), week.start, week.end), before: j.weeklyReview.everydaySpendBetween(json(spend), before.start, before.end) } : null
    if (!spend && !missing.includes('spending')) missing.push('spending')
    const isWeighInDue = records[records.length - 1]?.weighIn !== 'done'
    const focus = j.weeklyReview.pickFocus({ scores, isWeighInDue, sleep, spend: spendView })

    // Body: the trend against the running Plan's own line, as the page reads it.
    const actual = j.nutritionTrend.usableRate(j.nutritionTrend.weightTrend(weights, today))
    const phase = j.nutritionCore.phaseFor(today, plainPhases)
    const intended =
        j.planPace.planPace(phase, j.weightTrend.trendSeries(weights), [])?.weight?.line.ratePerWeek ??
        phase?.weeklyRate ??
        phase?.goal?.targetWeeklyRateKg ??
        settings?.bodyGoals?.weeklyRate ??
        null
    const latest = weights.filter((w) => w.date <= today).at(-1)

    // The next 14 days.
    const events = calendar?.events ?? []
    const days = new Map<string, WeeklyReviewView['next_14_days'][number]>()
    const dayOf = (date: string) => {
        let d = days.get(date)
        if (!d) days.set(date, (d = { date, weekday: weekday(date), training: [], events: [], goals: [], plans: [] }))
        return d
    }
    const inAhead = (d: string) => d >= today && d <= aheadEnd
    for (const e of fitness.filter((x) => inAhead(x.date)).sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order)) {
        const item = e.workout ?? e.session
        if (item) dayOf(e.date).training.push({ name: item.name, part: e.part, kind: e.kind, ...(e.skipped ? { skipped: true as const } : {}) })
    }
    for (const e of events) {
        for (let d = e.startDate; d <= e.endDate && d <= aheadEnd; d = addDays(d, 1)) {
            if (!inAhead(d)) continue
            dayOf(d).events.push({ title: e.title, ...(e.time ? { time: e.time } : {}), all_day: e.allDay, ...(e.alcohol ? { drinking: true as const } : {}) })
        }
    }
    const tiered = [...goals.goals].sort(byTier)
    for (const g of tiered) {
        if (g.due && inAhead(g.due)) dayOf(g.due).goals.push(`${g.name}: ${g.on_date ? 'race day' : 'due'}`)
        for (const c of g.checkpoints) if (inAhead(c.due) && c.state !== 'met') dayOf(c.due).goals.push(`${g.name}: checkpoint ${c.label}${c.target ? ` (${c.target})` : ''}`)
    }
    for (const p of plainPhases) {
        if (inAhead(p.startDate)) dayOf(p.startDate).plans.push(`Nutrition Plan “${p.name}” starts`)
        if (inAhead(p.endDate)) dayOf(p.endDate).plans.push(`Nutrition Plan “${p.name}” ends`)
    }
    for (const tp of plans) {
        for (const ph of (tp.phases ?? []) as { name: string; start?: string; end?: string }[]) {
            if (ph.start && inAhead(ph.start)) dayOf(ph.start).plans.push(`${tp.name}: ${ph.name} phase starts`)
            if (ph.end && inAhead(ph.end)) dayOf(ph.end).plans.push(`${tp.name}: ${ph.name} phase ends`)
        }
    }

    const drinking = (month: string) => {
        const list = j.alcohol.alcoholEventsInMonth(events, month)
        return { month, days: j.alcohol.drinkingDays(list), events: list.map((e) => ({ date: e.startDate, title: e.title })) }
    }

    const r = scores
    return {
        today,
        week: { start: week.start, end: week.end, ends_today: week.endsToday },
        overall: r.overall,
        training: {
            score: r.training.score,
            score_week_before: prior.training.score,
            sessions: r.training.sessions,
            strength: r.training.strength,
            conditioning: r.training.conditioning,
            skipped: r.training.skipped,
            missed: r.training.missed,
            extra: r.training.extra,
        },
        nutrition: {
            score: r.nutrition.score,
            score_week_before: prior.nutrition.score,
            ...(j.nutritionCore.phaseFor(week.end, plainPhases) ? { plan: j.nutritionCore.phaseFor(week.end, plainPhases)!.name } : {}),
            calories: r.nutrition.calories,
            protein: r.nutrition.protein,
            meals: r.nutrition.meals,
            ...(r.nutrition.average
                ? { average: { calories: r.nutrition.average.calories, target: r.nutrition.average.target, protein: r.nutrition.average.protein, protein_target: r.nutrition.average.proteinTarget } }
                : {}),
            ...(r.nutrition.balance ? { balance: r.nutrition.balance } : {}),
        },
        body: {
            score: r.body.score,
            weigh_ins: r.body.weighIns,
            weigh_in_due: isWeighInDue,
            ...(latest
                ? { latest: { date: latest.date, weight_kg: latest.weight, ...(latest.bodyFat !== undefined ? { body_fat_pct: latest.bodyFat } : {}), ...(latest.bodyFatMethod ? { body_fat_method: latest.bodyFatMethod } : {}) } }
                : {}),
            rate: { actual_kg_per_week: actual, intended_kg_per_week: intended, status: j.weightTrend.rateStatus(actual, intended ?? undefined) },
        },
        goals: tiered.map((g) => {
            const next = g.checkpoints.find((c) => c.state === 'next') ?? g.checkpoints.find((c) => c.state === 'upcoming')
            return {
                id: g.id,
                name: g.name,
                tier: g.tier,
                track: g.track,
                verdict: g.verdict,
                reason: g.reason,
                due: g.due,
                ...(next ? { next_checkpoint: { label: next.label, due: next.due, target: next.target } } : {}),
            }
        }),
        next_14_days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
        alcohol: { this_month: drinking(thisMonth), last_month: drinking(lastMonth) },
        sleep: { week: sleepView(sleep), week_before: sleepView(j.weeklyReview.sleepBetween(watchDays, before.start, before.end)) },
        spending: spendView ? { week: Math.round(spendView.week * 100) / 100, week_before: Math.round(spendView.before * 100) / 100 } : null,
        focus: focus ? { title: focus.title, reason: focus.reason } : null,
        ...(missing.length ? { missing } : {}),
    }
}
