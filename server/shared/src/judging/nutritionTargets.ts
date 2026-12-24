import { currentPhaseTargets, normGoals, targetsFor, type ResolvedTargets } from './nutrition'
import { isHardSession } from './overload'
import { DEFAULT_MACRO_POLICY } from './nutritionConfig'
import type { FitnessPlanEntry, MacroGoals, MacroPolicy, MacroRole, NutritionPhase } from './types'

/**
 * What to eat on a particular day.
 *
 * `nutrition.ts` answers "which targets govern this date" — the phase's, as they
 * stood then, or the standing goals. This adds the two things that turn that
 * into a day's actual prescription: the split of a calorie figure into macros
 * when the figure changes, and the optional shift for how hard the day trains.
 *
 * Both are here rather than in a component because Today, the planner and the
 * dashboard all have to arrive at the same number. Three views quietly
 * disagreeing about what today's target is would be worse than having no
 * target at all.
 */

/** Calories per gram, for reconciling a macro split against a calorie figure. */
export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const

/**
 * Split a calorie target into macros, holding protein and fat and letting
 * carbohydrate take the difference.
 *
 * This is the whole macro policy of a hard-training cut in one function. Protein
 * is what keeps the loss coming off fat rather than muscle, and dropping it to
 * make a calorie cut arithmetically tidy defeats the point of the cut. Fat has a
 * floor below which hormones and satiety suffer. Carbohydrate is the one that
 * can move without costing you tissue — it costs you session quality, which is
 * the price of the deficit and is meant to be felt.
 *
 * Returns whole grams. The rounding means the macros reconcile to within a few
 * kcal of the target rather than exactly; `caloriesOf` reports where they land.
 */
export function macrosForCalories(
    calories: number,
    proteinG: number,
    fatG: number
): Required<MacroGoals> {
    const protein = Math.max(0, Math.round(proteinG))
    const fat = Math.max(0, Math.round(fatG))
    const fromProteinAndFat = protein * KCAL_PER_G.protein + fat * KCAL_PER_G.fat
    // A calorie target beneath its own protein and fat floors can't be split;
    // carbs go to zero rather than negative, and the caller sees the overshoot
    // in `caloriesOf` rather than being handed impossible macros.
    const carbs = Math.max(0, Math.round((calories - fromProteinAndFat) / KCAL_PER_G.carbs))
    return { calories: Math.round(calories), protein, carbs, fat }
}

/** What a macro set actually adds up to — the check that a split reconciles. */
export function caloriesOf(goals: MacroGoals): number {
    return (
        (goals.protein ?? 0) * KCAL_PER_G.protein +
        (goals.carbs ?? 0) * KCAL_PER_G.carbs +
        (goals.fat ?? 0) * KCAL_PER_G.fat
    )
}

/**
 * Re-split an existing target to a new calorie figure under a macro policy.
 *
 * The macro half of accepting an adjustment: the calorie number is the decision,
 * this is its consequence. Which macro absorbs it is a preference, not a law —
 * a hard-training cut usually wants protein and fat held with carbohydrate
 * taking the difference, and someone eating low-carb wants precisely the
 * opposite — so the policy decides and this only applies it.
 *
 * Exactly one macro can be the remainder. If a policy names none, or names
 * several, carbohydrate takes the role: it is the one whose calories are least
 * structurally spoken for, and refusing to produce a split would be worse than
 * making a defensible choice.
 *
 * A protein floor overrides whatever protein the old target carried, so a phase
 * that set one can never have it eroded by a run of adjustments.
 */
export function retargetCalories(
    current: MacroGoals,
    calories: number,
    proteinFloorG?: number,
    policy: Required<MacroPolicy> = DEFAULT_MACRO_POLICY
): Required<MacroGoals> {
    const scale = (current.calories ?? 0) > 0 ? calories / current.calories! : 1

    /** What one macro becomes, given its role. */
    const held = (grams: number, role: MacroRole, floor = 0): number => {
        if (role === 'adjustable') return Math.max(floor, grams * scale)
        // 'fixed' and 'minimum' both hold the figure here; 'minimum' differs only
        // in that the floor below can raise it.
        return Math.max(floor, grams)
    }

    const remainderMacro = pickRemainder(policy)

    const protein = held(current.protein ?? 0, policy.protein, proteinFloorG ?? 0)
    const fat = held(current.fat ?? 0, policy.fat)
    const carbs = held(current.carbs ?? 0, policy.carbs)

    if (remainderMacro === 'carbs') return macrosForCalories(calories, protein, fat)

    if (remainderMacro === 'fat') {
        const fromOthers = protein * KCAL_PER_G.protein + carbs * KCAL_PER_G.carbs
        return {
            calories: Math.round(calories),
            protein: Math.round(protein),
            carbs: Math.round(carbs),
            fat: Math.max(0, Math.round((calories - fromOthers) / KCAL_PER_G.fat)),
        }
    }

    // Protein as the remainder. Unusual, but a coherent thing to ask for, and a
    // protein floor still holds it up from below.
    const fromOthers = carbs * KCAL_PER_G.carbs + fat * KCAL_PER_G.fat
    return {
        calories: Math.round(calories),
        protein: Math.max(
            proteinFloorG ?? 0,
            Math.max(0, Math.round((calories - fromOthers) / KCAL_PER_G.protein))
        ),
        carbs: Math.round(carbs),
        fat: Math.round(fat),
    }
}

/** The single macro absorbing the difference, defaulting to carbohydrate. */
function pickRemainder(policy: Required<MacroPolicy>): 'protein' | 'carbs' | 'fat' {
    const named = (['carbs', 'fat', 'protein'] as const).filter((m) => policy[m] === 'remainder')
    return named.length === 1 ? named[0] : 'carbs'
}

// ── Activity-based targets ───────────────────────────────────────────────────

/**
 * How much the day asks for. Deliberately three buckets: the difference between
 * a hard session and a very hard one is well inside the error bars of any
 * calorie figure, and pretending otherwise would invite precision that isn't
 * there.
 */
export const DAY_TYPES = ['hard', 'standard', 'rest'] as const
export type DayType = (typeof DAY_TYPES)[number]

export const DAY_TYPE_LABELS: Record<DayType, string> = {
    hard: 'Hard training',
    standard: 'Training',
    rest: 'Rest',
}

/** Default modifiers, in kcal, either side of the phase's baseline. */
export const DEFAULT_HARD_KCAL = 100
export const DEFAULT_REST_KCAL = 150

/** Categories that are recovery, not training: a day with only these is a rest day. */
export const RECOVERY_CATEGORIES: ReadonlySet<string> = new Set(['Recovery', 'Mobility'])

/** Categories that are a run, so an hour or more of one makes a hard day. */
const RUN_CATEGORIES: ReadonlySet<string> = new Set(['Cardio', 'Endurance'])

/** A run this long, in minutes, makes a hard day on its own. */
export const LONG_RUN_MIN = 60

/** Why a day is the type it is, in a few words: shown beside the day's target. */
export function dayTypeReason(date: string, entries: FitnessPlanEntry[] | null, override?: DayType): string | null {
    return classify(date, entries, override)?.reason ?? null
}

/**
 * Classify a date from what the fitness planner already has on it.
 *
 * Nutrition does not get its own training calendar — that would be a second
 * source of truth about the same week, and the two would drift within a month.
 * It reads the planner, leaving out skipped sessions:
 *
 * - **Rest:** nothing planned, or only recovery (Recovery or Mobility).
 * - **Hard:** a match, club training, a run (Cardio or Endurance) of an hour or
 *   more, any workout or session marked hard, or two or more sessions that
 *   aren't recovery.
 * - **Standard:** anything else.
 *
 * `entries` is the planner as loaded for a range covering the date. `null`
 * means it hasn't been read (still loading, or the load failed) and returns
 * null rather than 'rest' — "nothing planned" and "don't know" are different
 * answers, and callers fall back to the flat baseline on the second.
 */
export function classifyDay(
    date: string,
    entries: FitnessPlanEntry[] | null,
    override?: DayType
): DayType | null {
    return classify(date, entries, override)?.type ?? null
}

function classify(date: string, entries: FitnessPlanEntry[] | null, override?: DayType): { type: DayType; reason: string } | null {
    if (override) return { type: override, reason: 'set by hand' }
    if (!entries) return null

    const onDay = entries.filter((e) => e.date === date && !e.skipped && isHardSession(e.kind))
    const training = onDay.filter((e) => !(e.kind === 'conditioning' && RECOVERY_CATEGORIES.has(e.session?.category ?? '')))
    if (onDay.length === 0) return { type: 'rest', reason: 'nothing planned' }
    if (training.length === 0) return { type: 'rest', reason: 'recovery only' }

    for (const e of training) {
        const s = e.session
        if (s?.dayRole === 'match') return { type: 'hard', reason: `match: ${s.name}` }
        if (s?.dayRole === 'club') return { type: 'hard', reason: `club training: ${s.name}` }
    }
    for (const e of training) {
        const s = e.session
        if (s && RUN_CATEGORIES.has(s.category) && (s.duration ?? 0) >= LONG_RUN_MIN) return { type: 'hard', reason: `${s.duration}-minute run: ${s.name}` }
    }
    for (const e of training) {
        const item = e.workout ?? e.session
        if (item?.level === 'hard') return { type: 'hard', reason: `marked hard: ${item.name}` }
    }
    if (training.length > 1) return { type: 'hard', reason: `${training.length} sessions` }
    const only = training[0].workout ?? training[0].session
    return { type: 'standard', reason: only ? `one session: ${only.name}` : 'one session' }
}

/**
 * The calorie shift a day type earns under a phase's strategy, or 0 when the
 * phase doesn't cycle. Signed, so it adds straight onto the baseline.
 */
export function activityModifier(
    phase: NutritionPhase | null,
    dayType: DayType | null
): number {
    if (!phase || phase.strategy?.type !== 'activity' || !dayType) return 0
    if (dayType === 'hard') return phase.strategy.hardKcal ?? DEFAULT_HARD_KCAL
    if (dayType === 'rest') return -(phase.strategy.restKcal ?? DEFAULT_REST_KCAL)
    return 0
}

/** Monday of the week a date falls in (YYYY-MM-DD, UTC arithmetic). */
export function mondayOfIso(date: string): string {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    return d.toISOString().slice(0, 10)
}

function addIsoDays(date: string, n: number): string {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
}

/**
 * A day's shift on a phase that balances its week: each day's own shift, less
 * an even share of the week's net, so the days of the Monday-to-Sunday week
 * that fall in the phase add up to its target exactly. Whole kcal; the odd
 * ones left by rounding go to the earliest days. `fitness` must cover the
 * whole week, or the days it misses read as rest.
 */
export function balancedModifier(date: string, phase: NutritionPhase, fitness: FitnessPlanEntry[]): number {
    const monday = mondayOfIso(date)
    const days = Array.from({ length: 7 }, (_, i) => addIsoDays(monday, i)).filter((d) => d >= phase.startDate && d <= phase.endDate)
    const own = days.map((d) => activityModifier(phase, classifyDay(d, fitness)))
    const net = own.reduce((a, b) => a + b, 0)
    const n = days.length
    const share = Math.trunc(net / n)
    let odd = net - share * n
    const shifts = own.map((m) => {
        let step = share
        if (odd !== 0) {
            step += Math.sign(odd)
            odd -= Math.sign(odd)
        }
        return m - step
    })
    return shifts[days.indexOf(date)] ?? 0
}

export interface EffectiveTargets extends ResolvedTargets {
    /** How the day was classified, or null when there was nothing to classify it from. */
    dayType: DayType | null
    /** The calorie shift applied, signed. Zero on a flat phase. */
    modifier: number
    /** The targets before the modifier — what the phase prescribes on an average day. */
    baseGoals: MacroGoals | null
}

/**
 * The targets a day is actually held to: the phase's for that date, shifted by
 * how hard the day trains, with carbohydrate absorbing the shift.
 *
 * Wrapping `targetsFor` rather than changing it keeps the plain question — what
 * does this phase prescribe — answerable on its own, and means a phase that
 * doesn't cycle gets back precisely what it always got. `goals` is what to show;
 * `baseGoals` is what the phase says on average, which is the figure a weekly
 * total should be judged against.
 */
export function effectiveTargetsFor(
    date: string,
    phases: NutritionPhase[],
    settingsGoals?: MacroGoals | null,
    /** The fitness planner over a range covering `date`; null when it hasn't been read. */
    fitness: FitnessPlanEntry[] | null = null,
    override?: DayType
): EffectiveTargets {
    const resolved = targetsFor(date, phases, settingsGoals)
    const dayType = classifyDay(date, fitness, override)
    const phase = resolved.source === 'phase' ? resolved.phase : null
    const modifier = !phase
        ? 0
        : phase.strategy?.type === 'activity' && phase.strategy.balanceWeek && fitness && !override
          ? balancedModifier(date, phase, fitness)
          : activityModifier(phase, dayType)

    if (modifier === 0 || !resolved.goals?.calories) {
        return { ...resolved, dayType, modifier: 0, baseGoals: resolved.goals }
    }

    const base = resolved.goals
    const shifted = macrosForCalories(
        base.calories! + modifier,
        base.protein ?? 0,
        base.fat ?? 0
    )
    // Only the macros the phase actually set are reported back, so a phase that
    // targets calories alone doesn't sprout invented protein and fat figures.
    const goals: MacroGoals = { calories: shifted.calories }
    if (base.protein !== undefined) goals.protein = shifted.protein
    if (base.carbs !== undefined) goals.carbs = shifted.carbs
    if (base.fat !== undefined) goals.fat = shifted.fat

    return { ...resolved, goals: normGoals(goals), dayType, modifier, baseGoals: base }
}

/**
 * The protein a phase wants held, whatever its calories do: its floor, else
 * whatever its current target says. The one macro the adjustment engine is
 * never allowed to trade away.
 */
export function proteinFloorOf(phase: NutritionPhase | null): number | undefined {
    if (!phase) return undefined
    return phase.goal?.proteinFloorG ?? currentPhaseTargets(phase).protein
}
