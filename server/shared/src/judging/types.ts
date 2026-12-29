import type { GoalTier } from '../goals/tiers'

/** How a body-fat reading was taken: a DEXA or similar scan, smart scales, or an estimate. */
export const BODY_FAT_METHODS = ['scan', 'scale', 'estimate'] as const
export type BodyFatMethod = (typeof BODY_FAT_METHODS)[number]

/** Daily macronutrient targets used by the nutrition planner. Any field may be
 *  unset (or 0), meaning "no goal for this macro". */
export interface MacroGoals {
    calories?: number
    protein?: number
    carbs?: number
    fat?: number
}

/**
 * Circumference measurements in centimetres. All optional — the cadence that
 * survives real life is weight daily, waist weekly, the rest occasionally.
 */
export interface BodyMeasurements {
    waist?: number
    chest?: number
    hips?: number
    neck?: number
    armLeft?: number
    armRight?: number
    thighLeft?: number
    thighRight?: number
}

/**
 * One weigh-in. At most one per day — a second reading replaces the first.
 * Circumferences ride along on the same record because they are one measuring
 * session taken on one morning.
 */
export interface WeightLog extends BodyMeasurements {
    _id: string
    /** "YYYY-MM-DD" — the morning the reading was taken. */
    date: string
    /** Bodyweight in kilograms. */
    weight: number
    /** Waist measurement in centimetres, if taken. */
    waist?: number
    /** Body fat as a percentage of bodyweight, if measured. */
    bodyFat?: number
    /** How the body fat was measured. Only a scan can complete a goal that needs one. */
    bodyFatMethod?: BodyFatMethod
    notes?: string
    createdAt: string
    updatedAt: string
}

/**
 * One day's calories out, typed from a watch. Total for the whole day —
 * resting plus movement — not the active-only figure, so the day's balance is
 * intake minus this and nothing else.
 */
export interface DailyEnergy {
    _id: string
    /** "YYYY-MM-DD" — the day the burn covers. */
    date: string
    /** Total calories burned across the whole day. */
    caloriesOut: number
    /** 'garmin' when pulled from the watch; typed overrides are 'manual' (or unset on older rows). */
    source?: 'manual' | 'garmin'
    /** Garmin's figure for the day, kept under a typed override so clearing it falls back. */
    garminCaloriesOut?: number
    notes?: string
    createdAt: string
    updatedAt: string
}

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealType = (typeof MEAL_TYPES)[number]

export interface Macros {
    calories: number
    protein: number
    carbs: number
    fat: number
}

export interface Exercise {
    _id: string
    name: string
    description: string
    /** Primary muscle group trained, e.g. "Chest". Blank when untagged — the
     *  swap picker infers one from the name/description in that case. */
    muscleGroup?: string
    /** Kit the movement needs, e.g. "Machine". Blank when untagged. */
    equipment?: string
    /** A demo video of the movement (usually YouTube), played from its card. */
    videoUrl?: string
    order: number
    createdAt: string
    updatedAt: string
}

/**
 * The three phases every conditioning session and strength workout is built
 * from, stored as three ordered lists so a session always reads in this order.
 */
export const SESSION_PHASES = ['warmUp', 'main', 'coolDown'] as const
export type SessionPhase = (typeof SESSION_PHASES)[number]

/** One list per phase. */
export type Phased<T> = Record<SessionPhase, T[]>

/** One exercise slot in a workout: a library exercise id plus its prescribed volume. */
export interface WorkoutExercise {
    /** Exercise id from the library. */
    exercise: string
    /** Number of working sets, if prescribed. */
    sets?: number
    /** Reps per set — free-form to allow ranges/AMRAP, e.g. "8-12". */
    reps?: string
    /** Rest between sets — free-form, e.g. "90 sec", "2-3 min". */
    rest?: string
    /** Coaching cue for this line, e.g. "Keep 1-2 reps in reserve". */
    notes?: string
    /** Planned slot, in minutes from the start of the session (e.g. 15 → 30). */
    startMin?: number
    endMin?: number
    /** A sub-list of things to do within the line, ticked off one by one. */
    steps?: string[]
}

/** How hard a workout or cardio session is, chosen by the user. */
export const WORKOUT_LEVELS = ['easy', 'moderate', 'hard'] as const
export type WorkoutLevel = (typeof WORKOUT_LEVELS)[number]

/** Exercises sit in three ordered phases: warmUp, main, coolDown. Only main counts toward progress. */
export interface Workout extends Phased<WorkoutExercise> {
    _id: string
    name: string
    description: string
    /** Planned duration in minutes. 0 means "estimate it from the sets". */
    duration: number
    /** Pin this workout to the top of the week planner. */
    showInPlanner: boolean
    /** Easy, moderate or hard; null when not set. */
    level?: WorkoutLevel | null
    /** Kit to pack from home for it, e.g. "Lifting belt", "Neck harness". */
    bring?: string[]
    order: number
    createdAt: string
    updatedAt: string
}

/** One performed set inside a logged exercise: the weight lifted and reps done. */
export interface LoggedSet {
    /** Weight lifted, in kg. Omitted for bodyweight or when not recorded. */
    weight?: number
    /** Reps actually completed in this set. */
    reps?: number
}

/** A snapshotted exercise line inside a logged workout. */
export interface WorkoutLogExercise {
    name: string
    /** Which phase of the workout the line came from. Absent means main. */
    phase?: SessionPhase
    /** When this line was swapped mid-session, the exercise originally prescribed. */
    substitutedFor?: string
    /** Added in the gym for this session only — not part of the workout. */
    added?: boolean
    /** Prescribed sets count, snapshotted from the library workout. */
    sets?: number
    /** Prescribed reps, snapshotted from the library workout (free-form). */
    reps?: string
    /**
     * The sets actually performed, each with its own weight and reps. Empty when
     * the workout was logged as a quick "Done" without recording weights.
     */
    loggedSets?: LoggedSet[]
    /** The planned slot, snapshotted from the workout (minutes into the session). */
    startMin?: number
    endMin?: number
    /** When the line was tapped completed in the gym (ISO). */
    completedAt?: string
}

/** A record that a strength workout was completed on a given day. */
export interface WorkoutLog {
    _id: string
    /** Library workout this came from, if any. Null once that workout is deleted. */
    workout: string | null
    /** Snapshot of the workout name at log time. */
    name: string
    /** YYYY-MM-DD — the day it was completed. */
    date: string
    /** Snapshot of the workout's exercises at log time. */
    exercises: WorkoutLogExercise[]
    /** Actual minutes spent, if recorded. */
    durationMin?: number
    notes?: string
    /** How the session felt, from the wrap-up. */
    feel?: WorkoutFeel
    createdAt: string
    updatedAt: string
}

export const WORKOUT_FEELS = ['easy', 'good', 'hard', 'max', 'bad'] as const
export type WorkoutFeel = (typeof WORKOUT_FEELS)[number]

export const CONDITIONING_CATEGORIES = [
    'HIIT',
    'Cardio',
    'Endurance',
    'Mobility',
    'Recovery',
] as const
export type ConditioningCategory = (typeof CONDITIONING_CATEGORIES)[number]

/** One thing done for a stretch of time or distance — see server/src/lib/sessionReps.ts. */
export interface RepEffort {
    /** What it is: "Run", "Walk", "Bike", "Calf raises". */
    do: string
    seconds?: number
    metres?: number
    /** How many, for a movement done for a count. */
    count?: number
    speed?: string
    pace?: string
    incline?: string
    effort?: string
    note?: string
}

/** One rep in a section: the work, then an optional recovery. */
export interface SessionRep extends RepEffort {
    rest?: RepEffort
}

/** One section within a session phase, e.g. "Warm-up walk" or "Run-walk intervals". */
export interface SessionPart {
    name: string
    detail?: string
    /** If set, this part is an interval block to tick off — the number of rounds to complete. */
    rounds?: number
    /** What one round is called, e.g. "round", "interval", "rep". Defaults to "round". */
    roundLabel?: string
    /** Optional per-round info shown under each rep on the counter, e.g. ["90s jog · 2min walk", …]. */
    roundDetails?: string[]
    /** Optional duration (seconds) of each rep — enables clock timestamps on the counter. */
    roundSeconds?: number[]
    /** Optional clock offset (seconds) when the first rep begins, e.g. after a warm-up. */
    startAtSec?: number
    /** Planned slot, in minutes from the start of the session (e.g. 15 → 30). */
    startMin?: number
    endMin?: number
    /** A sub-list of things to do within the part, e.g. the drills of a warm-up. */
    steps?: string[]
    /** The section's reps, one entry each. When present, rounds / roundDetails / roundSeconds come from them. */
    reps?: SessionRep[]
}

/** What a session is to the week, when it is more than training: a match, or club training. */
export const SESSION_DAY_ROLES = ['match', 'club'] as const
export type SessionDayRole = (typeof SESSION_DAY_ROLES)[number]

/** Parts sit in three ordered phases: warmUp, main, coolDown. */
export interface ConditioningSession extends Phased<SessionPart> {
    _id: string
    name: string
    /** Planned duration in minutes. */
    duration: number
    category: ConditioningCategory
    /** The user's own category (ConditioningGroup id), if any. */
    group?: string | null
    /** What the session is for, e.g. "Build aerobic base". */
    purpose?: string
    /** Easy, moderate or hard; null when not set. */
    level?: WorkoutLevel | null
    /** A match or club training: always a hard day for nutrition. Unset on ordinary sessions. */
    dayRole?: SessionDayRole | null
    /** Guidance on how / when to run the session. */
    howToUse?: string
    /** Setup to lay out before starting, one line each — e.g. where the cones go. */
    helpers?: string[]
    /** Steps for a watch workout, when the plan wrote them; otherwise derived on the server. */
    watchSteps?: WatchStep[]
    order: number
    createdAt: string
    updatedAt: string
}

/** One step of a watch workout — see server/src/lib/watchSteps.ts. */
export type WatchStep =
    | {
          type: 'warmup' | 'run' | 'walk' | 'recovery' | 'cooldown' | 'other'
          label: string
          end:
              | { kind: 'distance'; metres: number }
              | { kind: 'time'; seconds: number }
              | { kind: 'lapButton' }
          paceTarget?: { fastestSecPerKm: number; slowestSecPerKm: number }
      }
    | { type: 'repeat'; times: number; steps: WatchStep[] }

/** How many rounds of one counted part were completed, snapshotted at log time. */
export interface RoundProgress {
    /** The part's name, snapshotted so it survives the session being edited. */
    name: string
    /** Rounds actually completed. */
    done: number
    /** Rounds the part called for. */
    target: number
}

/** A record that a conditioning session was completed on a given day. */
/** One part's planned slot and when it was tapped completed, snapshotted at log time. */
export interface Checkpoint {
    name: string
    startMin?: number
    endMin?: number
    /** When it was tapped completed (ISO); absent if it wasn't. */
    completedAt?: string
}

export interface ConditioningLog {
    _id: string
    /** Library session this came from, if any. Null once that session is deleted. */
    session: string | null
    /** Snapshot of the session name at log time. */
    name: string
    category: ConditioningCategory
    /** The category (ConditioningGroup id) its session had, kept once that session is deleted. */
    group?: string | null
    /** YYYY-MM-DD — the day it was completed. */
    date: string
    /** Actual minutes spent. */
    duration: number
    /** A run's distance, in km, when it was typed in rather than read from the watch. */
    distanceKm?: number
    /** A run's time to the second, for pace; `duration` stays the minutes. */
    durationSec?: number
    /** Rate of perceived exertion, 1 (easy) – 10 (max). */
    rpe?: number
    /** Completed rounds for each counted part, if any were tracked. */
    rounds?: RoundProgress[]
    /** Each part's slot against when it was tapped completed. */
    checkpoints?: Checkpoint[]
    notes?: string
    /** The Garmin run linked to this log, if any. */
    garminActivity?: string | null
    /** Logged in the app, or made from a Garmin run when nothing was logged. */
    source?: 'manual' | 'garmin'
    createdAt: string
    updatedAt: string
}

export const ENTRY_STATUSES = ['planned', 'eaten', 'skipped'] as const
/** Whether a planned meal was eaten — or skipped, a miss on the day (red on Your day). */
export type EntryStatus = (typeof ENTRY_STATUSES)[number]

/**
 * A meal on a day. It carries a copy of the meal's name and macros, so a past
 * day never changes when the library does. `extra` is food added with "Log
 * more" rather than planned.
 */
/**
 * A raw ingredient in a box: how much goes in, and its packet macros per
 * 100 g. `items` is how many, for things bought by count (5 eggs).
 */
export interface MealPlanEntry {
    _id: string
    /** "YYYY-MM-DD". */
    date: string
    slot: MealType
    /** The library meal's id, if it still exists. */
    meal?: string
    /**
     * Set on an away note: at an event, so no meal in this slot. `name` is the
     * event's title. No macros, never ticked; a meal added to the slot replaces it.
     */
    away?: boolean
    /** The nutrition plan whose meal week put this here. */
    plan?: string
    /** The calendar clash on this meal's slot (that day only) has been accepted — no tag there. */
    ignoreClash?: boolean
    name: string
    macros: Macros
    status: EntryStatus
    extra: boolean
    order: number
    createdAt: string
    updatedAt: string
}

export const FITNESS_PLAN_KINDS = ['workout', 'conditioning'] as const
export type FitnessPlanKind = (typeof FITNESS_PLAN_KINDS)[number]

/** Which slot of the day a planned item sits in. */
export const FITNESS_PLAN_PARTS = ['morning', 'afternoon', 'evening'] as const
export type FitnessPlanPart = (typeof FITNESS_PLAN_PARTS)[number]

/** A workout or conditioning session placed on one day of the planner. */
export interface FitnessPlanEntry {
    _id: string
    /** "YYYY-MM-DD" — the day this sits on. */
    date: string
    /** Which slot of the day it sits in. */
    part: FitnessPlanPart
    /** Which library the planned item comes from. */
    kind: FitnessPlanKind
    /** Populated for `kind: 'workout'`, otherwise null. */
    workout: Workout | null
    /** Populated for `kind: 'conditioning'`, otherwise null. */
    session: ConditioningSession | null
    /** Id of the training plan that placed this, or null when placed by hand. */
    plan: string | null
    order: number
    /** When true this item's calendar clash has been accepted, so it stops warning. */
    ignoreClash?: boolean
    /** When true this item's overloaded slot has been accepted, so it stops warning. */
    ignoreOverload?: boolean
    /** When true the session was deliberately skipped — shown with a no-entry sign. */
    skipped?: boolean
    /** Why it was skipped, when a reason was given. */
    skipReason?: string
    createdAt: string
    updatedAt: string
    /** Where it's done: a training location's id. */
    location?: string | null
}

/** A named, immutable snapshot of the savings target planner. */
export interface SavingsTarget {
    _id: string
    name: string
    notes?: string
    /**
     * 'target' solves for the monthly amount needed to reach targetAmount;
     * 'contribution' fixes the monthly amount (requiredMonthly) and projects
     * the end balance into targetAmount. Absent on older plans — treat as 'target'.
     */
    mode?: 'target' | 'contribution'
    /** Manual display position among saved plans (lower first). */
    order?: number
    /** User-set flag marking the plan as a priority. */
    priority?: boolean
    /** Counted in the combined totals. Absent means yes. */
    included?: boolean
    targetAmount: number
    startingBalance: number
    annualInterestRate: number
    /** YYYY-MM */
    startMonth: string
    /** YYYY-MM */
    targetMonth: string
    /** YYYY-MM the plan was computed against */
    savedMonth: string
    onTrack: boolean
    requiredMonthly: number
    contributionMonths: number
    totalContributions: number
    interestEarned: number
    growthOnly: number
    createdAt: string
    updatedAt: string
}

/** One money-out transaction from the main account or a space, as the Statement reads it. */
export interface StarlingSpendItem {
    /** Starling feedItemUid. */
    id: string
    /** Local calendar day, YYYY-MM-DD. */
    date: string
    /** ISO timestamp of the transaction. */
    time: string
    /** Pounds, always positive. */
    amount: number
    merchant: string | null
    /** Starling's spending category, e.g. "EATING_OUT". */
    category: string | null
    /** Where it left from: "Main account" or the space's name. */
    space: string
    /** Present when money in is included; absent means money out. */
    direction?: 'IN' | 'OUT'
    /** How the money moved, e.g. MASTER_CARD, FASTER_PAYMENTS_IN, DIRECT_CREDIT. */
    source?: string | null
}

// ─── Nutrition phases ─────────────────────────────────────────────────────────

export const NUTRITION_PHASE_KINDS = ['cut', 'maintain', 'gain'] as const
export type NutritionPhaseKind = (typeof NUTRITION_PHASE_KINDS)[number]

/**
 * A dated stretch of eating with its own daily targets. Gives the nutrition lane
 * something to draw and gives adherence a target with dates on it, rather than
 * one global setting standing in for every month of the year.
 */
/** A signed range, min ≤ max. Rates run negative for loss, so min is the faster end. */
export interface NumberRange {
    min: number
    max: number
}

/**
 * What a phase is *for*, beyond a direction and a set of numbers.
 *
 * `kind` says which way the scale should move; this says where it is going, how
 * fast, and what counts as arriving. Every field is optional, and a phase
 * without it behaves exactly as phases always have — the adaptive machinery has
 * nothing to steer towards and stays quiet.
 */
/**
 * What the user is trying to do. `kind` says which way the scale should move and
 * stays as it is; this says what the goal *is* — a recomposition and a plain cut
 * are both `kind: 'cut'` and want very different things said about a flat scale.
 */
export const GOAL_MODES = ['weight-loss', 'recomposition', 'maintenance', 'weight-gain'] as const
export type GoalMode = (typeof GOAL_MODES)[number]

/**
 * How the review behaves. Every field optional; absent means "use the
 * application default", so a phase can override one setting without restating
 * the rest and defaults can improve without rewriting saved records.
 */
export interface AdaptiveSettings {
    enabled?: boolean
    reviewWindowDays?: number
    minimumDataDays?: number
    preferredDataDays?: number
    maxAdjustmentKcal?: number
    minAdjustmentKcal?: number
    calorieAdherenceToleranceKcal?: number
    /** Fraction of the window that must carry logged intake, 0–1. */
    minCoverage?: number
}

/**
 * Which macros may move when calories change. 'fixed' holds the figure,
 * 'minimum' treats it as a floor, 'remainder' absorbs what the calorie target
 * leaves, 'adjustable' scales with calories.
 */
export const MACRO_ROLES = ['fixed', 'minimum', 'remainder', 'adjustable'] as const
export type MacroRole = (typeof MACRO_ROLES)[number]

export interface MacroPolicy {
    protein?: MacroRole
    fat?: MacroRole
    carbs?: MacroRole
}

export interface PhaseGoal {
    /**
     * 'recomp' means the point is body composition rather than scale weight:
     * hold protein, lose slowly, and read lean mass alongside the total.
     */
    style?: 'recomp' | 'standard'
    /** Bodyweight in kg when the phase began — the baseline progress is measured from. */
    startWeightKg?: number
    /** Body fat when the phase began, for composition comparisons. */
    startBodyFatPct?: number
    /** YYYY-MM-DD the goal is aimed at. Usually, but not necessarily, `endDate`. */
    targetDate?: string
    targetWeightKg?: number
    targetWeightRangeKg?: NumberRange
    targetBodyFatPct?: number
    targetBodyFatRangePct?: NumberRange
    /** Intended kg/week, signed. The centre of the band below. */
    targetWeeklyRateKg?: number
    /** The range of weekly rates that needs no correction, signed and min ≤ max. */
    acceptableWeeklyRateKg?: NumberRange
    /** Protein floor in grams, held flat when calories move. */
    proteinFloorG?: number
    /** Whether the review may propose calorie changes for this phase. */
    adaptive?: boolean
}

/** Whether a target change was proposed by the review or typed in by hand. */
export const ADJUSTMENT_SOURCES = ['manual', 'adaptive'] as const
export type AdjustmentSource = (typeof ADJUSTMENT_SOURCES)[number]

/**
 * A dated change of target within a phase.
 *
 * A nine-month phase is not one prescription; it's a starting prescription plus
 * whatever the data made of it. `targets` stays the opening set and each
 * revision is appended here with the date it took effect, so the target a past
 * day was judged against survives every later change.
 */
export interface PhaseAdjustment {
    /** YYYY-MM-DD from which this revision applies, inclusive. */
    effectiveFrom: string
    /**
     * The full target set in force from that date — not a delta. Absent on a
     * revision that changed only the goal.
     */
    targets?: MacroGoals
    /** What it replaced, so the change reads without replaying the chain. */
    previous?: MacroGoals
    /** The goal as it stood before this revision, when the goal is what changed. */
    previousGoal?: PhaseGoal
    reason?: string
    source: AdjustmentSource
    createdAt?: string
}

/** How a day's target is derived from the phase's baseline. */
export const TARGET_STRATEGIES = ['flat', 'activity'] as const
export type TargetStrategyType = (typeof TARGET_STRATEGIES)[number]

/**
 * Optional calorie cycling. 'flat' — the default, and what every existing phase
 * gets — means every day carries the same target. 'activity' shifts it by the
 * day's training demand, with carbohydrate absorbing the difference.
 */
export interface TargetStrategy {
    type: TargetStrategyType
    /** kcal added on a hard training day. */
    hardKcal?: number
    /** kcal removed on a rest day. */
    restKcal?: number
    /**
     * Keep each Monday-to-Sunday week averaging the phase's target: the shifts
     * are evened out across the week's days, so a heavy week doesn't add up.
     */
    balanceWeek?: boolean
}

export interface NutritionPhase {
    _id: string
    name: string
    /** Inclusive YYYY-MM-DD bounds — day-precise, since a cut rarely starts on the 1st. */
    startDate: string
    endDate: string
    kind: NutritionPhaseKind
    /** The phase's opening prescription. Revisions live in `adjustments`. */
    targets: MacroGoals
    /** Intended kg/week, signed: negative for a cut, positive for a gain. */
    weeklyRate?: number
    goal?: PhaseGoal
    goalMode?: GoalMode
    adaptive?: AdaptiveSettings
    macroPolicy?: MacroPolicy
    /** Dated revisions, oldest first. */
    adjustments?: PhaseAdjustment[]
    strategy?: TargetStrategy
    notes?: string
    /** The plan's meal week, repeated across its dates. */
    menu?: MenuItem[]
    createdAt: string
    updatedAt: string
}

/** One meal on a plan's repeating week: 0 = Monday … 6 = Sunday. */
export interface MenuItem {
    day: number
    slot: MealType
    /** The library meal's id. */
    meal: string
}

// ─── Fitness goals ───────────────────────────────────────────────────────────

/** What a fitness goal measures — see server/src/models/FitnessGoal.ts. */
export const FITNESS_GOAL_KINDS = ['lift', 'reps', 'run', 'frequency', 'total', 'restingHr', 'coach', 'body'] as const
export type FitnessGoalKind = (typeof FITNESS_GOAL_KINDS)[number]
export type FitnessGoalScope = 'any' | 'strength' | 'conditioning' | 'group'
export type FitnessGoalMetric = 'sessions' | 'minutes' | 'runKm'
/** How much of the Coach's plan a goal assumes: every session, or about half. */
export type CoachGoalPace = 'full' | 'half'

/** One level on the road to a Coach goal: what it takes, by when, and how. */
export interface CoachGoalStage {
    tier: 'Fair' | 'Good' | 'Excellent'
    target: string
    /** YYYY-MM-DD */
    due: string
    steps: string[]
}

export interface FitnessGoal {
    _id: string
    name?: string
    kind: FitnessGoalKind
    exercise?: string
    weightKg?: number
    reps?: number
    distanceKm?: number
    /** Target time for a run, minutes. */
    timeMin?: number
    perWeek?: number
    weeks?: number
    scope?: FitnessGoalScope
    group?: string | null
    metric?: FitnessGoalMetric
    amount?: number
    bpm?: number
    /** Coach goals: the Coach area (sleep, vo2max…), its name, and the level to reach. */
    area?: string
    areaTitle?: string
    tier?: 'Fair' | 'Good' | 'Excellent'
    /** The level it was at when the goal was made. */
    fromTier?: 'Poor' | 'Fair' | 'Good' | 'Excellent'
    /** What the level takes, worded by the Coach: "7h 30m a night". */
    targetText?: string
    /** Weeks to the level when the goal was made, at its pace: progress is how much of that is gone. */
    startWeeks?: number
    pace?: CoachGoalPace
    /** The levels on the way, each with a date and the Coach's steps. */
    process?: CoachGoalStage[]
    /** YYYY-MM-DD — logs from this day on count. */
    startDate: string
    deadline?: string | null
    /** YYYY-MM-DD — stamped the first time the goal is seen to be met. */
    achievedAt?: string | null
    achievedNote?: string
    notes?: string
    /** Body goals: the bodyweight to reach, kg. */
    targetWeightKg?: number
    /** Body goals: the body fat to reach, %. */
    targetBodyFatPct?: number
    /** Body goals: only a scan's body fat can complete it. */
    needsScan?: boolean
    /** Run goals: only a run on this day can complete it. */
    onDate?: string | null
    checkpoints?: GoalCheckpoint[]
    servedBy?: ServedBy
    /** Set when the goal was dropped. */
    abandonedAt?: string | null
    /** How much it matters to the year, chosen by hand; none is a supporting goal. Not the Coach level, `tier`. */
    goalTier?: GoalTier | null
    createdAt: string
    updatedAt: string
}

/**
 * A dated step on the way to a goal. One with a number is judged from the
 * logs, read the way the goal is; one without is ticked by hand.
 */
export interface GoalCheckpoint {
    _id?: string
    due: string
    label: string
    weightKg?: number
    bodyFatPct?: number
    distanceKm?: number
    timeMin?: number
    reps?: number
    /** Ticked by hand: the day it was ticked. */
    doneAt?: string | null
}

/** What serves a goal: training plan and nutrition Plan ids, and free-text areas. */
export interface ServedBy {
    trainingPlans?: string[]
    nutritionPlans?: string[]
    areas?: string[]
}

/** One dated reading of a number goal; `value` is the running total that day. */
export interface MeasureEntry {
    _id?: string
    date: string
    value: number
    note?: string
}

/** A number to reach, such as £ raised. Progress comes from the latest entry. */
export interface GoalMeasure {
    unit: string
    start: number
    target: number
    entries: MeasureEntry[]
}
