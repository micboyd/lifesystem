export interface WeatherLocation {
    /** Display name, e.g. "Glasgow". */
    name: string
    latitude: number
    longitude: number
}

/** Daily macronutrient targets used by the nutrition planner. Any field may be
 *  unset (or 0), meaning "no goal for this macro". */
export interface MacroGoals {
    calories?: number
    protein?: number
    carbs?: number
    fat?: number
}

/** Body composition targets the weigh-in trend is judged against. */
export interface BodyGoals {
    /** Goal bodyweight in kilograms. */
    targetWeight?: number
    /** Goal body fat, as a percentage of bodyweight. */
    targetBodyFat?: number
    /** The least you'd ever want to weigh, in kg. Coach's targets never go below it. */
    lowestWeight?: number
    /**
     * Intended change per week in kilograms, signed: negative for a cut,
     * positive for a gain.
     */
    weeklyRate?: number
}

export interface UserSettings {
    wakeTime?: string
    bedTime?: string
    workStart?: string
    workEnd?: string
    /** Lunch break inside the working day; splits work on the Timebox. */
    lunchStart?: string
    lunchEnd?: string
    showTotals?: boolean
    workDays?: number[]
    /** YYYY-MM-DD — all finance data before this date is hidden. */
    financeStartDate?: string
    /** £ a month to keep back; drives the Statement's savings plan. */
    savingsGoal?: number
    /** Saved location the weather forecast is based on. */
    weatherLocation?: WeatherLocation
    /** Per-day macro targets, tracked against the weekly meal plan. */
    macroGoals?: MacroGoals
    /** Steps a day to aim for; 0 clears it when saving. */
    stepGoal?: number
    /** Bodyweight target and intended rate of change. */
    bodyGoals?: BodyGoals
    /** Height, date of birth and sex — for the Timeline's projected burn (lib/bmr.ts). */
    bodyProfile?: BodyProfile
    /** Answers to the Timeline quiz (pages/Timeline.tsx). */
    timelineQuiz?: TimelineQuiz
    /** What Your day counts towards a perfect day (lib/perfectDay.ts). */
    perfectDay?: PerfectDaySelection
}

/**
 * What makes a perfect day: the weekdays each thing counts on (0 = Sunday).
 * Anything not listed counts every day; an item with no days never shows.
 */
export interface PerfectDaySelection {
    items: { key: string; days: number[] }[]
    /** Names (lowercase) of foods that never count — a flat white with breakfast. */
    skipFoods: string[]
}

export const TRAINING_AGES = ['beginner', 'intermediate', 'advanced'] as const
export type TrainingAge = (typeof TRAINING_AGES)[number]
export const CREATINE_USE = ['no', 'new', 'already'] as const
export type CreatineUse = (typeof CREATINE_USE)[number]
export const PROTEIN_HABITS = ['always', 'mostly', 'rarely'] as const
export type ProteinHabit = (typeof PROTEIN_HABITS)[number]
export const SLEEP_BANDS = ['under6', '6to7', '7to8', 'over8'] as const
export type SleepBand = (typeof SLEEP_BANDS)[number]
export const ACTIVITY_LEVELS = ['low', 'some', 'active', 'very'] as const
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number]

/**
 * How closely the plans will really be followed, plus what the plans don't say.
 * Adherences are fractions from 0.5 to 1.
 */
export interface TimelineQuiz {
    trainingAdherence: number
    nutritionAdherence: number
    trainingAge: TrainingAge
    creatine: CreatineUse
    /** Daily grams, when taking or starting it. */
    creatineDoseG?: number
    /** A 20 g/day loading week first ('new' only). */
    creatineLoading?: boolean
    /** "YYYY-MM-DD" a new course starts ('new' only). */
    creatineStart?: string
    protein: ProteinHabit
    sleep: SleepBand
    activity: ActivityLevel
    /** Known body fat, used when no recent reading is logged. */
    bodyFatPct?: number
    /** ISO timestamp the quiz was last answered. */
    answeredAt: string
}

export interface BodyProfile {
    heightCm?: number
    /** "YYYY-MM-DD". */
    birthDate?: string
    sex?: 'male' | 'female'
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

/** Every circumference field, so readers and writers can't drift apart. */
export const MEASUREMENT_FIELDS = [
    'waist',
    'chest',
    'hips',
    'neck',
    'armLeft',
    'armRight',
    'thighLeft',
    'thighRight',
] as const
export type MeasurementField = (typeof MEASUREMENT_FIELDS)[number]

export const MEASUREMENT_LABELS: Record<MeasurementField, string> = {
    waist: 'Waist',
    chest: 'Chest',
    hips: 'Hips',
    neck: 'Neck',
    armLeft: 'Left arm',
    armRight: 'Right arm',
    thighLeft: 'Left thigh',
    thighRight: 'Right thigh',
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

/** A meal in the library. */
export interface Meal {
    _id: string
    name: string
    /** Breakfast / lunch / dinner / snack — a meal can be more than one. */
    types: MealType[]
    macros: Macros
    /** What goes into one serving — or, for a tray, the whole tray. What the shopping list buys. */
    ingredients: MealIngredient[]
    /** A tray: cooked in one go and split into this many boxes. `macros` are one box's. */
    batchOf?: number | null
    /** Cooked ahead and portioned into boxes (Prep's Cook step) rather than made fresh on the day. */
    batchCook?: boolean
    /** A tray: what to weigh into each box, part by part. */
    box?: BoxPart[]
    /** The recipe's steps, in order. */
    method?: string[]
    notes?: string
    order: number
    createdAt: string
    updatedAt: string
}

/** One serving's worth: grams, or `items` for things bought by count (5 eggs), or both. */
export interface MealIngredient {
    name: string
    grams: number
    items?: number
}

/** One thing weighed into a box when it's assembled: 300 g of the tray, 250 g rice. */
export interface BoxPart {
    name: string
    grams: number
    /** An estimate until it's been weighed. */
    approx?: boolean
}

export type MealInput = Pick<Meal, 'name' | 'types' | 'macros' | 'notes'> & {
    ingredients?: MealIngredient[]
    batchOf?: number | null
    batchCook?: boolean
    box?: BoxPart[]
    method?: string[]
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

export const SESSION_PHASE_LABELS: Record<SessionPhase, string> = {
    warmUp: 'Warm-Up',
    main: 'Main Session',
    coolDown: 'Cool-Down',
}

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

/** Colours a user's own conditioning category can take. */
export const CONDITIONING_GROUP_COLORS = [
    'sky',
    'emerald',
    'amber',
    'rose',
    'violet',
    'teal',
    'orange',
    'slate',
] as const
export type ConditioningGroupColor = (typeof CONDITIONING_GROUP_COLORS)[number]
/** At most this many categories. */
export const MAX_CONDITIONING_GROUPS = 5

/**
 * The user's own label for sessions, e.g. Running or Rugby — a "category" in the
 * UI, separate from the fixed type (HIIT, Cardio…). Colours the planner.
 */
export interface ConditioningGroup {
    _id: string
    name: string
    color: ConditioningGroupColor
    order: number
}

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

/** Where a planned conditioning session stands on Garmin. */
export type GarminState = 'not_sent' | 'sent' | 'out_of_date' | 'moved'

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
    /** YYYY-MM-DD — the day it was completed. */
    date: string
    /** Actual minutes spent. */
    duration: number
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
}

/** Whether a planner flag marks a single day or a whole week. */
export const FITNESS_NOTE_SCOPES = ['day', 'week'] as const
export type FitnessNoteScope = (typeof FITNESS_NOTE_SCOPES)[number]

/** The flag colours a day or week can be marked with. */
export const FITNESS_FLAG_COLORS = ['coral', 'amber', 'emerald', 'sky', 'violet', 'slate'] as const
export type FitnessFlagColor = (typeof FITNESS_FLAG_COLORS)[number]

/**
 * A flag + label annotation on the planner. Marks either one day or one week
 * (e.g. "Deload", "Race week") with a colour and short label. At most one per
 * (scope, date): a day note's `date` is the day key, a week note's is its Monday.
 */
export interface FitnessPlanNote {
    _id: string
    scope: FitnessNoteScope
    /** Day key ("YYYY-MM-DD") for a day note; the week's Monday for a week note. */
    date: string
    color: FitnessFlagColor
    label: string
    createdAt: string
    updatedAt: string
}

// ─── Training plans ─────────────────────────────────────────────────────────────

/** Which part of a training plan a linked item plays. */
export const PLAN_ROLES = ['strength', 'run', 'conditioning'] as const
export type PlanRole = (typeof PLAN_ROLES)[number]

/** A library item a plan links to. Details live in the library it points at. */
export interface PlanItem {
    kind: FitnessPlanKind
    role: PlanRole
    /** Id of the Workout / ConditioningSession. */
    item: string
    /** The item's name at import time. */
    label: string
    /** True when the import created this item rather than reusing an existing one. */
    created: boolean
}

/** One materialised placement: a library item on a specific day and slot. */
export interface PlanScheduleEntry {
    /** "YYYY-MM-DD". */
    date: string
    part: FitnessPlanPart
    kind: FitnessPlanKind
    role: PlanRole
    item: string
    label: string
    /** Guidance carried from the source calendar, e.g. "4-6 km easy". */
    notes?: string
}

/** One block of a plan's periodisation, e.g. "5K Build". */
export interface PlanPhase {
    name: string
    dates?: string
    focus?: string
    conditioning?: string
    strength?: string
    recoveryPriority?: string
}

/** One row of a plan's week-at-a-glance table. */
export interface PlanWeekDay {
    day: string
    strength?: string
    conditioning?: string
}

/**
 * A dated exception to the plan's normal week — a holiday, a match, an injury,
 * a deload. Kept so the plan can show where the schedule departs from the
 * recurring template and why.
 */
export interface PlanOverride {
    /** Inclusive "YYYY-MM-DD" bounds. A single-day override has start === end. */
    start: string
    end: string
    /** What it does, e.g. "no recurring strength" or "strength: Upper B". */
    summary: string
    /** The reason given in the source document, e.g. "Cruise". */
    notes?: string
}

/** A name in the imported document that matched nothing in the libraries. */
export interface PlanWarning {
    source: string
    message: string
}

/**
 * A saved training plan: the prose that frames a training block, the library
 * items it uses, and a day-by-day schedule ready to push onto the planner.
 * `schedule` is omitted from the list endpoint and present on the detail one.
 */
export interface TrainingPlan {
    _id: string
    name: string
    source?: string
    generatedAt?: string
    /** "YYYY-MM-DD" bounds of the plan. */
    planStart: string
    planEnd: string
    /** Free-form goal block, rendered as key/value prose. */
    goal?: Record<string, unknown>
    phases: PlanPhase[]
    weeklyTemplate: PlanWeekDay[]
    /** Free-form progression rules, rendered as key/value prose. */
    strengthProgression?: Record<string, unknown>
    readinessRules: string[]
    items: PlanItem[]
    /** Only present on the detail endpoint. */
    schedule?: PlanScheduleEntry[]
    /** Dated exceptions applied on top of the recurring week. */
    overrides: PlanOverride[]
    warnings: PlanWarning[]
    /** When the plan was last pushed onto the planner; null if never. */
    appliedAt?: string | null
    /** How many planner entries this plan currently has in place. */
    appliedEntries: number
    order: number
    createdAt: string
    updatedAt: string
}

export interface TotalRow {
    _id: string
    name: string
    order: number
    granularity: 'daily' | 'weekly'
    createdAt: string
    updatedAt: string
}

export interface TotalValue {
    _id: string
    row: string
    date: string
    value: number
    createdAt: string
    updatedAt: string
}

export interface User {
    _id: string
    name: string
    email: string
    settings?: UserSettings
    createdAt: string
}

export interface ApiResponse<T> {
    data: T
    message: string
}

export const PARTS = ['morning', 'afternoon', 'evening', 'na'] as const
export type Part = (typeof PARTS)[number]

export const EVENT_TYPES = ['trip', 'worktrip', 'social', 'hobby', 'general'] as const
export type EventType = (typeof EVENT_TYPES)[number]

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
    trip: 'Trip',
    worktrip: 'Work Trip',
    social: 'Social',
    hobby: 'Hobby',
    general: 'General Event',
}

/** Tailwind classes for each event type. Keys are bare classes — no dynamic construction. */
export const EVENT_TYPE_COLORS: Record<
    EventType,
    { bg: string; hover: string; text: string; light: string }
> = {
    trip: { bg: 'bg-[#8c9bb5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#8c9bb5]/40' },
    worktrip: { bg: 'bg-[#b5b5b5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#b5b5b5]/40' },
    social: { bg: 'bg-[#b58c93]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#b58c93]/40' },
    hobby: { bg: 'bg-[#a08cb5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#a08cb5]/40' },
    general: { bg: 'bg-[#b5a08c]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#b5a08c]/40' },
}

/**
 * Solid dot per event type, for legends and filter menus where the chip tints
 * above are too pale to read at a few pixels. Same hues, one step darker.
 */
export const EVENT_TYPE_DOTS: Record<EventType, string> = {
    trip: 'bg-[#8c9bb5]',
    worktrip: 'bg-[#b5b5b5]',
    social: 'bg-[#b58c93]',
    hobby: 'bg-[#a08cb5]',
    general: 'bg-[#b5a08c]',
}

/** Font Awesome glyph for each event type — on chips, rows and type tiles (Year view keeps only hobby + work trip). */
export const EVENT_TYPE_ICONS: Record<EventType, string> = {
    trip: 'fa-solid fa-plane-departure',
    worktrip: 'fa-solid fa-briefcase',
    social: 'fa-solid fa-champagne-glasses',
    hobby: 'fa-solid fa-football',
    general: 'fa-solid fa-calendar-day',
}

// ─── Calendars (layers) ───────────────────────────────────────────────────────

export const CALENDAR_COLORS = [
    'neutral',
    'blue',
    'amber',
    'indigo',
    'emerald',
    'rose',
    'purple',
    'teal',
] as const
export type CalendarColor = (typeof CALENDAR_COLORS)[number]

/**
 * A calendar is a layer, not a category: it decides what is *drawn*, while
 * eventType still says what an event *is*. Hiding one keeps the grid quiet
 * without deleting anything.
 */
export interface Calendar {
    _id: string
    name: string
    color: CalendarColor
    /** New events land here when no calendar is chosen. Exactly one per user. */
    isDefault: boolean
    /** Hidden calendars are drawn as per-day presence dots instead of chips. */
    visible: boolean
    order: number
    createdAt: string
    updatedAt: string
}

/** Bare Tailwind classes per palette key — no dynamic construction. */
export const CALENDAR_COLOR_CLASSES: Record<
    CalendarColor,
    { bg: string; hover: string; text: string; light: string; dot: string }
> = {
    neutral: { bg: 'bg-[#b5b5b5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#b5b5b5]/40', dot: 'bg-[#b5b5b5]' },
    blue: { bg: 'bg-[#8c9bb5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#8c9bb5]/40', dot: 'bg-[#8c9bb5]' },
    amber: { bg: 'bg-[#cdb57a]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#cdb57a]/40', dot: 'bg-[#cdb57a]' },
    indigo: { bg: 'bg-[#a08cb5]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#a08cb5]/40', dot: 'bg-[#a08cb5]' },
    emerald: { bg: 'bg-[#8fa79a]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#8fa79a]/40', dot: 'bg-[#8fa79a]' },
    rose: { bg: 'bg-[#b58c93]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#b58c93]/40', dot: 'bg-[#b58c93]' },
    purple: { bg: 'bg-[#a48bb0]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#a48bb0]/40', dot: 'bg-[#a48bb0]' },
    teal: { bg: 'bg-[#8cb0ae]', hover: 'hover:brightness-95', text: 'text-neutral-900', light: 'bg-[#8cb0ae]/40', dot: 'bg-[#8cb0ae]' },
}

/** Default pastel colour for N/A (Other) events. */
export const NA_EVENT_COLORS = {
    bg: 'bg-[#b5a08c]',
    hover: 'hover:brightness-95',
    text: 'text-neutral-900',
    light: 'bg-[#b5a08c]/40',
}

export const RECURRENCE_FREQUENCIES = [
    'daily',
    'weekly',
    'biweekly',
    'monthly',
    'yearly',
    'lastWeekday',
] as const
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number]

export const RECURRENCE_LABELS: Record<RecurrenceFrequency, string> = {
    daily: 'Daily',
    weekly: 'Weekly',
    biweekly: 'Bi-weekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
    lastWeekday: 'Last weekday',
}

export interface Recurrence {
    frequency: RecurrenceFrequency
    endsOn?: string
}

export type GoalStatus = 'active' | 'completed' | 'abandoned'

export interface Milestone {
    _id: string
    title: string
    completed: boolean
    order: number
    notes?: string
}

export type ProgressMode = 'manual' | 'auto'

/** Per-habit consistency stats for an auto-tracked goal, from the server. */
export interface GoalDerived {
    /** Total days in the goal window (start → target date, inclusive). */
    windowDays: number
    /** Days elapsed so far (start → today, capped at the window). */
    elapsedDays: number
    habits: { habit: string; completedDays: number; rate: number }[]
}

export interface Goal {
    _id: string
    title: string
    description?: string
    targetDate?: string
    progress: number
    status: GoalStatus
    milestones: Milestone[]
    /** 'manual' = slider; 'auto' = derived from linked habits' consistency. */
    progressMode: ProgressMode
    /** Ids of habits driving progress when progressMode is 'auto'. */
    linkedHabits: string[]
    /** Window start (YYYY-MM-DD); defaults to the creation date. */
    startDate?: string
    /** Present only for 'auto' goals — the computed consistency breakdown. */
    derived?: GoalDerived
    createdAt: string
    updatedAt: string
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

export const NOTE_CATEGORY_COLORS = [
    'neutral',
    'emerald',
    'sky',
    'violet',
    'amber',
    'rose',
    'teal',
] as const
export type NoteCategoryColor = (typeof NOTE_CATEGORY_COLORS)[number]

/** Tailwind classes per accent. Keys are bare classes — no dynamic construction. */
export const NOTE_CATEGORY_COLOR_CLASSES: Record<
    NoteCategoryColor,
    { dot: string; text: string; soft: string; ring: string }
> = {
    neutral: {
        dot: 'bg-neutral-400',
        text: 'text-neutral-600',
        soft: 'bg-neutral-100',
        ring: 'ring-neutral-300',
    },
    emerald: {
        dot: 'bg-emerald-500',
        text: 'text-emerald-700',
        soft: 'bg-emerald-50',
        ring: 'ring-emerald-400',
    },
    sky: { dot: 'bg-sky-500', text: 'text-sky-700', soft: 'bg-sky-50', ring: 'ring-sky-400' },
    violet: {
        dot: 'bg-violet-500',
        text: 'text-violet-700',
        soft: 'bg-violet-50',
        ring: 'ring-violet-400',
    },
    amber: {
        dot: 'bg-amber-500',
        text: 'text-amber-700',
        soft: 'bg-amber-50',
        ring: 'ring-amber-400',
    },
    rose: { dot: 'bg-rose-500', text: 'text-rose-700', soft: 'bg-rose-50', ring: 'ring-rose-400' },
    teal: { dot: 'bg-teal-500', text: 'text-teal-700', soft: 'bg-teal-50', ring: 'ring-teal-400' },
}

export interface NoteCategory {
    _id: string
    name: string
    color: NoteCategoryColor
    order: number
    createdAt: string
    updatedAt: string
}

export interface Note {
    _id: string
    title: string
    /** Empty for a locked note in list responses until revealed with its password. */
    body: string
    /** Owning category id, or null for an uncategorised note. */
    category: string | null
    /** When true, the body is hidden until the note's password is entered. */
    locked: boolean
    createdAt: string
    updatedAt: string
}

export interface Birthday {
    _id: string
    name: string
    /** MM-DD, recurs every year */
    date: string
    createdAt: string
    updatedAt: string
}

export const DAYS_SINCE_COLORS = ['emerald', 'sky', 'violet', 'amber', 'rose', 'teal'] as const
export type DaysSinceColor = (typeof DAYS_SINCE_COLORS)[number]

/** Tailwind classes per accent. Keys are bare classes — no dynamic construction. */
export const DAYS_SINCE_COLOR_CLASSES: Record<
    DaysSinceColor,
    { tile: string; accent: string; bar: string; track: string; glow: string }
> = {
    emerald: {
        tile: 'bg-emerald-100',
        accent: 'text-emerald-600',
        bar: 'bg-emerald-500',
        track: 'bg-emerald-100',
        glow: 'from-emerald-100',
    },
    sky: {
        tile: 'bg-sky-100',
        accent: 'text-sky-600',
        bar: 'bg-sky-500',
        track: 'bg-sky-100',
        glow: 'from-sky-100',
    },
    violet: {
        tile: 'bg-violet-100',
        accent: 'text-violet-600',
        bar: 'bg-violet-500',
        track: 'bg-violet-100',
        glow: 'from-violet-100',
    },
    amber: {
        tile: 'bg-amber-100',
        accent: 'text-amber-600',
        bar: 'bg-amber-500',
        track: 'bg-amber-100',
        glow: 'from-amber-100',
    },
    rose: {
        tile: 'bg-rose-100',
        accent: 'text-rose-600',
        bar: 'bg-rose-500',
        track: 'bg-rose-100',
        glow: 'from-rose-100',
    },
    teal: {
        tile: 'bg-teal-100',
        accent: 'text-teal-600',
        bar: 'bg-teal-500',
        track: 'bg-teal-100',
        glow: 'from-teal-100',
    },
}

/** A completed run that ended in a reset. */
export interface DaysSinceAttempt {
    startDate: string
    endDate: string
    days: number
    reason?: string
}

export interface DaysSinceCheckIn {
    _id: string
    item: string
    /** YYYY-MM-DD */
    date: string
    /** 1 (easy) – 5 (intense urge) */
    intensity: number
    note?: string
}

export interface DaysSinceItem {
    _id: string
    label: string
    /** YYYY-MM-DD — the day the count is measured from. */
    startDate: string
    /** Font Awesome class string, e.g. "fa-solid fa-fire". */
    icon: string
    color: DaysSinceColor
    /** Longest run ever completed. */
    bestStreakDays: number
    /** Past attempts, oldest first. */
    history: DaysSinceAttempt[]
    createdAt: string
    updatedAt: string
}

// Same accent palette as Days Since — one enum of counter colours for both.
export const DAYS_UNTIL_COLORS = DAYS_SINCE_COLORS
export type DaysUntilColor = DaysSinceColor
export const DAYS_UNTIL_COLOR_CLASSES = DAYS_SINCE_COLOR_CLASSES

export interface DaysUntilItem {
    _id: string
    label: string
    /** YYYY-MM-DD — the day the count reaches zero. */
    targetDate: string
    /** Font Awesome class string, e.g. "fa-solid fa-plane-departure". */
    icon: string
    color: DaysUntilColor
    /** Id of the calendar reminder this countdown was made from, if any. */
    reminder?: string
    /** Follows a repeating reminder: rolls on to its next occurrence once each passes. */
    followNext?: boolean
    createdAt: string
    updatedAt: string
}

export interface Event {
    _id: string
    /** Id of the calendar (layer) this event lives on. Absent on synthetic events. */
    calendar?: string
    title: string
    notes?: string
    location?: string
    eventType: EventType
    allDay: boolean
    /** Optional informational time, "HH:MM". */
    time?: string
    startDate: string
    startPart: Part
    endDate: string
    endPart: Part
    /** When true the event is excluded from the Fitness planner's slot-clash warnings. */
    ignoreClash?: boolean
    /** True when the event involves drinking — counted per month on the calendar. */
    alcohol?: boolean
    recurrence?: Recurrence
    /** YYYY-MM-DD occurrence dates removed from a recurring series. */
    exdates?: string[]
    createdAt: string
    updatedAt: string
}

export const DAY_STATUSES = [
    'annual_leave_pending',
    'annual_leave_approved',
    'bank_holiday',
    'christmas_new_year',
] as const
export type DayStatusType = (typeof DAY_STATUSES)[number]

export interface DayStatusOption {
    value: DayStatusType
    label: string
    bg: string
    text: string
    hover: string
    /** Year-view block: a soft tint of the colour… */
    tint: string
    /** …with this solid strip down the left edge where the run starts (none for pending). */
    strip?: string
}

export const DAY_STATUS_OPTIONS: DayStatusOption[] = [
    {
        value: 'annual_leave_pending',
        label: 'Annual Leave (Pending)',
        bg: 'bg-white border border-dashed border-[#4f7a63]',
        text: 'text-neutral-900',
        hover: 'hover:bg-[#eef3f0]',
        tint: 'bg-white border border-dashed border-[#4f7a63]',
    },
    {
        value: 'annual_leave_approved',
        label: 'Annual Leave (Approved)',
        bg: 'bg-[#8fa79a]',
        text: 'text-neutral-900',
        hover: 'hover:brightness-95',
        tint: 'bg-[#8fa79a]/40',
        strip: 'bg-[#8fa79a]',
    },
    {
        value: 'bank_holiday',
        label: 'Bank Holiday',
        bg: 'bg-[#8fa79a]',
        text: 'text-neutral-900',
        hover: 'hover:brightness-95',
        tint: 'bg-[#8fa79a]/40',
        strip: 'bg-[#8fa79a]',
    },
    {
        value: 'christmas_new_year',
        label: 'Christmas & New Year',
        bg: 'bg-[#8fa79a]',
        text: 'text-neutral-900',
        hover: 'hover:brightness-95',
        tint: 'bg-[#8fa79a]/40',
        strip: 'bg-[#8fa79a]',
    },
]

export interface DayStatus {
    _id: string
    startDate: string
    endDate: string
    status: DayStatusType
}

// ─── Month notes (flags on whole months) ──────────────────────────────────────

/**
 * A label hung on a month or a run of months — "No booze", "Cutting", "Wedding
 * season". Months are YYYY-MM; the range is inclusive at both ends. Reuses the
 * calendar palette so flags sit visually alongside calendar layers.
 */
export interface MonthNote {
    _id: string
    startMonth: string
    endMonth: string
    label: string
    note?: string
    color: CalendarColor
    createdAt: string
    updatedAt: string
}

export interface MonthNoteInput {
    startMonth: string
    endMonth: string
    label: string
    note?: string
    color: CalendarColor
}

export interface Reminder {
    _id: string
    date: string
    text: string
    order: number
    recurrence?: Recurrence
    /** YYYY-MM-DD occurrence dates removed from a recurring series. */
    exdates?: string[]
    createdAt: string
    updatedAt: string
}

/** When in the day a habit is done. Absent means any time. */
export const HABIT_PARTS = ['morning', 'afternoon', 'evening'] as const
export type HabitPart = (typeof HABIT_PARTS)[number]

export interface HabitDef {
    _id: string
    name: string
    description?: string
    /** Font Awesome class for the tile icon, e.g. "fa-solid fa-dumbbell". */
    icon?: string
    /** When in the day it's done, so Your day puts it there. Absent: any time. */
    part?: HabitPart
    order: number
    active: boolean
    createdAt: string
    updatedAt: string
}

export interface HabitLog {
    _id: string
    habit: string
    date: string
    completed: boolean
}

export interface FinanceGroup {
    _id: string
    name: string
    type: 'income' | 'expense' | 'savings'
    order: number
    currentBalance?: number
    annualInterestRate?: number
    startMonth?: string | null // YYYY-MM inclusive; null/absent = active since forever
    endMonth?: string | null // YYYY-MM inclusive; null/absent = open-ended
    skipMonths?: string[] // months explicitly hidden ("this month only" deletes)
    /** Starling Space categoryUid that pays this group's rows. */
    starlingCategoryUid?: string | null
    createdAt: string
    updatedAt: string
}

export interface FinancePot {
    _id: string
    group: string
    name: string
    order: number
    createdAt: string
    updatedAt: string
}

export interface FinanceRow {
    _id: string
    group: string
    pot?: string | null
    name: string
    recurringAmount?: number
    /** Superseded recurring amounts: months before `beforeMonth` used `amount`.
     *  `recurringAmount` stays the current value. */
    pastAmounts?: { beforeMonth: string; amount?: number }[]
    order: number
    recurring?: boolean
    month?: string // YYYY-MM — set for non-recurring rows, absent for recurring
    startMonth?: string | null // YYYY-MM inclusive; null/absent = active since forever
    endMonth?: string | null // YYYY-MM inclusive; null/absent = open-ended
    skipMonths?: string[] // months explicitly hidden ("this month only" deletes)
    budgeted?: boolean
    budgetType?: 'daily' | 'weekly' | null
    /** Weekly budgets: £ per Mon–Sun week (the source of truth; the monthly
     *  figure is derived as weekly × 52 ÷ 12). */
    weeklyAmount?: number | null
    /** Superseded weekly amounts: weeks starting before `beforeWeek` (a Monday)
     *  used `amount`. `weeklyAmount` stays the current value. */
    pastWeeklyAmounts?: { beforeWeek: string; amount: number }[]
    /** Weekly budgets: the Monday carry starts rolling from. Absent = no carry. */
    carryFrom?: string | null
    /** YYYY-MM tracking was switched on — no carry rolls in from before it. */
    trackedFrom?: string | null
    /** Starling Space categoryUid this budget mirrors transactions from. */
    starlingCategoryUid?: string | null
    createdAt: string
    updatedAt: string
}

/** A Starling Bank Space (spending space or savings goal) a budget can link to. */
export interface StarlingSpace {
    /** categoryUid used to filter the transaction feed. */
    id: string
    name: string
    type: 'spending' | 'savings'
    balance: number
    currency: string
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

/** The account right now: main balance, what's in spaces, and the total. */
export interface StarlingBalance {
    main: number
    spaces: number
    total: number
    asOf: string
}

/** Stored finished months of payments in and out, for trends and subscriptions. */
export interface StarlingHistory {
    months: { month: string; items: StarlingSpendItem[] }[]
    /** Months still to be fetched; ask again for them. */
    pending: number
}

/** Why a Starling movement didn't count as a budget transaction. */
export type StarlingMovementReason =
    | 'transfer_in'
    | 'transfer_out'
    | 'refund'
    | 'declined'
    | 'reversed'

/** A Space feed item that moved money without registering as spend — the raw
 *  material for explaining a balance/budget mismatch. */
export interface StarlingMovement {
    date: string
    amount: number
    direction: 'IN' | 'OUT'
    reason: StarlingMovementReason
    counterPartyName?: string
}

/** A transaction deleted or moved away from a Starling-linked budget, kept out of
 *  future syncs — recoverable from the "removed transactions" drawer. */
export interface StarlingExclusion {
    _id: string
    reason: 'deleted' | 'moved'
    originalRowName: string
    movedToRowName?: string
    date: string
    amount: number
    note?: string
    /** Set once cleared from the removed list — shown only in the archive view. */
    archivedAt?: string | null
    createdAt: string
}

export interface FinanceEntry {
    _id: string
    row: string
    month: string
    amount: number
}

export interface FinancePaid {
    rowId: string
    month: string
    paid: boolean
}

export interface BudgetSpend {
    _id: string
    row: string
    date: string
    amount: number
    note?: string
    /** Present when imported from a Starling Space feed. */
    starlingFeedItemUid?: string
}

export interface BudgetExclusion {
    _id: string
    date: string
}

/** An alternate budget pot shared across a set of excluded days. */
export interface ExclusionBudget {
    _id: string
    label?: string
    /** Sorted YYYY-MM-DD keys; always a subset of the user's excluded days. */
    dates: string[]
    amount: number
    /** Optional funding budget row — pot-day spends are logged against it. */
    row?: string
    note?: string
}

export interface BudgetTopUp {
    _id: string
    row: string
    date: string
    amount: number
    /** 'topup' adds spendable budget; 'refill' records money moved back into the
     * linked space without raising the budget; 'withdrawal' takes money out of the
     * budget for something else, lowering the remaining (and daily/weekly allowance)
     * forward. Absent on older records = 'topup'. */
    kind?: 'topup' | 'refill' | 'withdrawal'
    note?: string
}

export interface FinanceSubItem {
    _id: string
    row: string
    month?: string // absent for non-recurring rows
    name: string
    amount: number
    order: number
    paid: boolean
    createdAt: string
    updatedAt: string
}

export interface LoginCredentials {
    email: string
    password: string
}

export interface LoginResponseData {
    token: string
}

// ─── Nutrition phases ─────────────────────────────────────────────────────────

export const NUTRITION_PHASE_KINDS = ['cut', 'maintain', 'gain'] as const
export type NutritionPhaseKind = (typeof NUTRITION_PHASE_KINDS)[number]

export const NUTRITION_PHASE_LABELS: Record<NutritionPhaseKind, string> = {
    cut: 'Cut',
    maintain: 'Maintain',
    gain: 'Gain',
}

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

export const GOAL_MODE_LABELS: Record<GoalMode, string> = {
    'weight-loss': 'Weight loss',
    recomposition: 'Recomposition',
    maintenance: 'Maintenance',
    'weight-gain': 'Weight gain',
}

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

/** What of a plan's meal week sits on the planner from today. */
export interface MenuApplied {
    count: number
    from: string | null
    to: string | null
}

export interface NutritionPhaseInput {
    name: string
    startDate: string
    endDate: string
    kind: NutritionPhaseKind
    targets: MacroGoals
    weeklyRate?: number
    goal?: PhaseGoal
    goalMode?: GoalMode
    adaptive?: AdaptiveSettings
    macroPolicy?: MacroPolicy
    strategy?: TargetStrategy
    notes?: string
}

/** The body of a POST to a phase's adjustments — one accepted target change. */
export interface PhaseAdjustmentInput {
    effectiveFrom: string
    targets: MacroGoals
    reason?: string
    source?: AdjustmentSource
}

/**
 * Something added to the nutrition shopping list. A box lists its raw
 * ingredients for one batch, bought for `count` batches; a meal, a food or a
 * typed-in `item` is itself, `count` of them. The list you shop from merges
 * them into one line per name (see lib/shopping.ts).
 */
export interface ShoppingGroup {
    id: string
    kind: 'box' | 'meal' | 'food' | 'item'
    ref?: string
    name: string
    count: number
    /** A box's ingredients for one batch, or a meal's for one serving (a tray's: the whole tray). */
    ingredients: { name: string; grams: number; items?: number }[]
    /** A tray meal: how many boxes its ingredients make. `count` is in boxes. */
    batchOf?: number | null
}

export interface ShoppingList {
    /** The week it's for: its Monday, YYYY-MM-DD. */
    week?: string
    /** Changed by hand (or filled from the planner) at least once; an untouched list fills from its week's planner. */
    touched?: boolean
    groups: ShoppingGroup[]
    /** Lines in the basket, by lower-cased name. */
    ticked: string[]
    /** Lines already in the cupboard — not to buy — by the same key. */
    have?: string[]
    /** What Prep is cooking for: planner days, plus meals added by hand on top. */
    prep?: PrepRange | null
}

export interface PrepRange {
    from: string
    to: string
    extras: { meal: string; count: number }[]
}

export const TIMEBOX_CATEGORIES = ['work', 'personal', 'health', 'learning', 'social', 'travel'] as const
export type TimeboxCategory = (typeof TIMEBOX_CATEGORIES)[number]

export const TIMEBOX_REPEATS = ['daily', 'weekdays', 'weekly', 'custom'] as const
export type TimeboxRepeat = (typeof TIMEBOX_REPEATS)[number]

/**
 * One block of time on the Timebox page. With `recurrence` it repeats from its
 * series start; the list API returns each repeat already placed on the asked-for
 * day, flagged `isRecurringInstance`.
 */
export interface Timebox {
    _id: string
    /** "YYYY-MM-DD" — the day shown (a repeat's own day, not its series start). */
    date: string
    title: string
    notes?: string
    category?: TimeboxCategory
    /** "HH:MM". */
    startTime: string
    /** "HH:MM", after startTime. */
    endTime: string
    recurrence?: { freq: TimeboxRepeat; days?: number[]; until?: string }
    exceptions: string[]
    isRecurringInstance?: boolean
    /** For a repeat: the day the series began. */
    seriesStart?: string
    /** 'ical' on meetings imported from Google Calendar — read-only here. */
    source?: 'ical'
    location?: string
    /** Video call link (Google Meet, Zoom, Teams) on an imported meeting. */
    joinUrl?: string
    createdAt: string
    updatedAt: string
}

// ─── Body photos ────────────────────────────────────────────────────────────────

export type PhotoKind = 'progress' | 'goal'
export type PhotoPose = 'front' | 'side' | 'back'

/** A body photo stored in Cloudinary; URLs are signed by the server on every list. */
export interface ProgressPhoto {
    _id: string
    kind: PhotoKind
    pose: PhotoPose
    /** YYYY-MM-DD */
    date: string
    publicId: string
    format: string
    version?: number
    width?: number
    height?: number
    note?: string
    /** 3:4 crop for grids and the side-by-side. */
    thumbUrl: string
    /** Full photo, capped at 1600px. */
    url: string
    createdAt: string
    updatedAt: string
}

// ─── Fitness goals ───────────────────────────────────────────────────────────

/** What a fitness goal measures — see server/src/models/FitnessGoal.ts. */
export const FITNESS_GOAL_KINDS = ['lift', 'reps', 'run', 'frequency', 'total', 'restingHr', 'coach'] as const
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
    createdAt: string
    updatedAt: string
}

/** One item on a day's to-do list. Children share their parent's day. */
export interface Todo {
    _id: string
    date: string
    text: string
    notes?: string
    done: boolean
    doneAt?: string
    flagged: boolean
    parent: string | null
    order: number
    /** Times it has been pushed on to a later day. */
    rolled: number
    createdAt: string
    updatedAt: string
}

/** The Today page's to-do snapshot for one day. */
export interface TodoSummary {
    date: string
    open: number
    done: number
    total: number
    /** Open items still sitting on earlier days. */
    overdue: number
    top: { _id: string; text: string; flagged: boolean }[]
}

// ─── Personal access tokens ─────────────────────────────────────────────────────

export type TokenScope = 'read' | 'write'

/** A personal access token as the list shows it. The token itself is only seen once. */
export interface AccessToken {
    _id: string
    name: string
    /** The token's first characters, e.g. "alpat_Xy3kQ9". */
    prefix: string
    scopes: TokenScope[]
    createdAt: string
    lastUsedAt: string | null
    expiresAt: string | null
}
