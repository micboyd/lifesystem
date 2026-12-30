import { LEVEL_LABELS, LevelBadge } from './WorkoutLevel'
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { type Figure, AreaRow, BarButton, TextTabs, DoneTick, FigureStrip, LoadBar, NextAction, NextBlock, PageHero, RowText, Tag, TickBox } from './Blok'
import Spinner from './Spinner'
import Button from './Button'
import Input from './Input'
import Pagination from './Pagination'
import EmptyState from './EmptyState'
import Drawer from './Drawer'
import BottomSheet from './BottomSheet'
import Textarea from './Textarea'
import ConfirmModal from './ConfirmModal'
import Modal from './Modal'
import ContextMenu from './ContextMenu'
import DropdownMenu, { type MenuEntry } from './DropdownMenu'
import LineIcon from './LineIcon'
import ConditioningSessionDetail from './ConditioningSessionDetail'
import { clearTicks, useStepTicks, workoutStepsKey } from './session/SessionUI'
import WorkoutDetail, { useLastWorkoutLog } from './session/WorkoutDetail'
import { WorkoutLogSummary } from './WorkoutsLog'
import { conditioningPayload } from './useConditioningLog'
import { listWorkouts } from '../services/workouts'
import { listSessions } from '../services/conditioning'
import { listExercises } from '../services/exercises'
import {
    createLog as createWorkoutLog,
    listLogs as listWorkoutLogs,
    deleteLog as deleteWorkoutLog,
    type WorkoutLogInput,
} from '../services/workoutLogs'
import WorkoutLogWeightsDrawer from './WorkoutLogWeightsDrawer'
import PlannerExportDrawer from './PlannerExportDrawer'
import {
    listLogs as listConditioningLogs,
    createLog as createConditioningLog,
    deleteLog as deleteConditioningLog,
} from '../services/conditioningLogs'
import ConditioningLogDrawer, { type ConditioningLogTarget } from './ConditioningLogDrawer'
import RouteCard from './route/RouteCard'
import { ConditioningLogSummary } from './ConditioningSessionsLog'
import GarminSendPanel from './garmin/GarminSendPanel'
import GarminWeekDrawer from './garmin/GarminWeekDrawer'
import {
    checkGarminRunsQuietly,
    garminError,
    GARMIN_RUNS_LINKED,
    listGarminStates,
    sendToGarmin,
    type GarminEntryState,
    type GarminRunCheck,
} from '../services/garmin'
import GarminRunPanel from './garmin/GarminRunPanel'
import { clearTaps, EMPTY_TAPS, minutesLabel } from '../lib/sessionPace'
import { clearDraft } from '../lib/workoutLogDraft'
import { seedFromLog } from '../lib/workoutLogEdit'
import { useToast } from '../context/ToastContext'
import { useUndoDelete } from '../context/UndoDeleteContext'
import { useAuth } from '../context/AuthContext'
import { listStatuses } from '../services/dayStatus'
import { listEvents } from '../services/events'
import {
    listPlanEntries,
    addPlanEntry,
    updatePlanEntry,
    reorderPlanSlot,
    deletePlanEntry,
    copyPlanWeek,
    clearPlanRange,
    listPlanNotes,
    savePlanNote,
    deletePlanNote,
} from '../services/fitnessPlan'
import { FITNESS_PLAN_KINDS, FITNESS_PLAN_PARTS, FITNESS_FLAG_COLORS, CONDITIONING_CATEGORIES, WORKOUT_LEVELS } from '../types'
import { logVolume } from '../lib/trainingLoad'
import { listWeightLogs } from '../services/weightLogs'
import { daysBetween } from '../lib/weightTrend'
import type {
    WeightLog,
    WorkoutLog,
    ConditioningLog,
    Workout,
    Exercise,
    ConditioningSession,
    FitnessPlanEntry,
    FitnessPlanKind,
    FitnessPlanPart,
    FitnessPlanNote,
    FitnessNoteScope,
    FitnessFlagColor,
    Event,
    GarminState,
} from '../types'
import { awaitsRun } from '../lib/garminRun'
import {
    todayKey,
    addDays,
    parseDateKey,
    formatWeekRange,
    formatWeekLong,
    WEEKDAYS_LONG,
    MONTHS,
    eventCoversSlot,
    eventCoversAllDay,
} from '../lib/calendar'
import { eventsClashingWith, eventsInTrainingSlot, partOf } from '../lib/fitnessClash'
import { findOverloads, findFreeSlot, OVERLOAD_AT, type Overload, type SlotLimit } from '../lib/overload'
import {
    useMediaQuery,
    LARGE_QUERY,
    WeekBoardScroller,
    WEEK_BOARD_GRID,
} from './planner/WeekPlannerUI'
import {
    HeroMenu,
    WeekClipboardBanner,
    CopiedBanner,
    CopyWeekDrawer,
} from './planner/PlannerParts'
import { EntryLocation, LocationPicker } from './planner/LocationParts'
import { findLocation, rememberLocation, startingLocation, useFitnessLocations } from '../lib/fitnessLocations'
import { DropGap, placeAt, usePlanDrag } from './planner/usePlanDrag'
import { estimateWorkoutMinutes } from '../lib/phases'
import { loadsOn, type PlanLoad } from '@adminlife/shared/judging/trainingPlans'
import { listPlans } from '../services/plans'
import { findGroup, useConditioningGroups } from '../lib/conditioningGroups'
import type { ConditioningCategory, ConditioningGroup, DayStatus, TrainingPlan, WorkoutLevel } from '../types'

// ─── Kind presentation ────────────────────────────────────────────────────────

/** A conditioning entry's own category (Running, Rugby…), when its session has one. */
function useEntryGroup(entry: FitnessPlanEntry): ConditioningGroup | undefined {
    const groups = useConditioningGroups()
    return entry.kind === 'conditioning' ? findGroup(groups, entry.session?.group) : undefined
}

/** What a conditioning entry is called on its line: its category, else its type. */
function sessionKind(entry: FitnessPlanEntry, group?: ConditioningGroup): string {
    return group?.name ?? entry.session?.category ?? ''
}

const KIND_META: Record<FitnessPlanKind, { label: string; noun: string; icon: string }> = {
    workout: { label: 'Strength', noun: 'workout', icon: 'fa-solid fa-dumbbell' },
    conditioning: { label: 'Conditioning', noun: 'session', icon: 'fa-solid fa-heart-pulse' },
}

/** A short lower-case description of a set of kinds, e.g. "strength" or "everything". */
function kindsLabel(kinds: FitnessPlanKind[]): string {
    if (kinds.length >= FITNESS_PLAN_KINDS.length) return 'everything'
    return kinds.map((k) => KIND_META[k].label.toLowerCase()).join(' + ')
}

// Each plan kind carries its own colour so the categories read apart at a
// glance — violet for strength, blue for conditioning (matching the chips used
// elsewhere in Fitness).
const KIND_TONE: Record<
    FitnessPlanKind,
    { label: string; icon: string; row: string; chip: string; tile: string; dot: string; block: string }
> = {
    workout: {
        block: 'bg-tint-fitness',
        label: 'text-violet-600',
        icon: 'text-violet-600',
        row: 'bg-violet-50/60',
        chip: 'bg-violet-50 text-violet-700',
        tile: 'bg-violet-50 text-violet-600',
        dot: 'bg-shade-fitness',
    },
    conditioning: {
        block: 'bg-tint-health',
        label: 'text-sky-600',
        icon: 'text-sky-600',
        row: 'bg-sky-50/60',
        chip: 'bg-sky-50 text-sky-700',
        tile: 'bg-sky-50 text-sky-600',
        dot: 'bg-shade-health',
    },
}

/**
 * Each conditioning Type's own colour, so HIIT, cardio, endurance, mobility and
 * recovery read apart on the plan. Strength keeps violet, so none of these is.
 * Literal so Tailwind keeps them.
 */
const TYPE_TONE: Record<ConditioningCategory, { dot: string; block: string; icon: string }> = {
    HIIT: { dot: 'bg-rose-500', block: 'bg-rose-100', icon: 'text-rose-600' },
    Cardio: { dot: 'bg-sky-500', block: 'bg-sky-100', icon: 'text-sky-600' },
    Endurance: { dot: 'bg-indigo-500', block: 'bg-indigo-200', icon: 'text-indigo-600' },
    Mobility: { dot: 'bg-amber-500', block: 'bg-amber-100', icon: 'text-amber-600' },
    Recovery: { dot: 'bg-emerald-500', block: 'bg-emerald-100', icon: 'text-emerald-600' },
}

/** An entry's colour: a conditioning session by its Type, strength by its kind. */
function toneOf(entry: FitnessPlanEntry): { dot: string; block: string; icon: string } {
    const type = entry.kind === 'conditioning' ? entry.session?.category : undefined
    return (type && TYPE_TONE[type]) || KIND_TONE[entry.kind]
}

// The three slots each day splits into, with a label and icon for the header.
const PART_META: Record<FitnessPlanPart, { label: string; icon: string }> = {
    morning: { label: 'Morning', icon: 'fa-solid fa-sun' },
    afternoon: { label: 'Afternoon', icon: 'fa-solid fa-cloud-sun' },
    evening: { label: 'Evening', icon: 'fa-solid fa-moon' },
}

// ─── Flag presentation ─────────────────────────────────────────────────────────

// Each flag colour maps to the classes used to render it: a solid swatch (for
// the picker + dot), a soft chip (day header), a full-width banner (week) and a
// left accent bar (flagged day card). Names label the swatches in the editor.
const FLAG_TONE: Record<
    FitnessFlagColor,
    { name: string; dot: string; chip: string; banner: string; bar: string }
> = {
    coral: {
        name: 'Coral',
        dot: 'bg-coral-500',
        chip: 'bg-coral-50 text-coral-700',
        banner: 'border-coral-200 bg-coral-50 text-coral-700',
        bar: 'bg-coral-500',
    },
    amber: {
        name: 'Amber',
        dot: 'bg-amber-500',
        chip: 'bg-amber-50 text-amber-700',
        banner: 'border-amber-200 bg-amber-50 text-amber-700',
        bar: 'bg-amber-500',
    },
    emerald: {
        name: 'Emerald',
        dot: 'bg-emerald-500',
        chip: 'bg-emerald-50 text-emerald-700',
        banner: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        bar: 'bg-emerald-500',
    },
    sky: {
        name: 'Sky',
        dot: 'bg-sky-500',
        chip: 'bg-sky-50 text-sky-700',
        banner: 'border-sky-200 bg-sky-50 text-sky-700',
        bar: 'bg-sky-500',
    },
    violet: {
        name: 'Violet',
        dot: 'bg-violet-500',
        chip: 'bg-violet-50 text-violet-700',
        banner: 'border-violet-200 bg-violet-50 text-violet-700',
        bar: 'bg-violet-500',
    },
    slate: {
        name: 'Slate',
        dot: 'bg-neutral-500',
        chip: 'bg-neutral-100 text-neutral-700',
        banner: 'border-neutral-200 bg-neutral-50 text-neutral-700',
        bar: 'bg-neutral-500',
    },
}

// A default flag colour for a fresh flag, and quick-fill label suggestions
// offered in the editor (tailored to whether a day or a week is being flagged).
const DEFAULT_FLAG_COLOR: FitnessFlagColor = 'coral'
const FLAG_SUGGESTIONS: Record<FitnessNoteScope, string[]> = {
    day: ['Key session', 'Deload', 'Test day', 'Race', 'Rest', 'Travel'],
    week: ['Build', 'Deload', 'Race week', 'Recovery', 'Taper', 'Test week'],
}

/** The display name of a planned item, whichever library it comes from. */
/** The level of the workout or session an entry places, if it has one. */
function entryLevel(entry: FitnessPlanEntry): WorkoutLevel | null | undefined {
    return entry.kind === 'workout' ? entry.workout?.level : entry.session?.level
}

function planItemName(entry: FitnessPlanEntry): string | undefined {
    if (entry.kind === 'workout') return entry.workout?.name
    return entry.session?.name
}

// ─── Completion (done) tracking ────────────────────────────────────────────────

/**
 * A planned item is "done" once a matching log exists for its library item on its
 * day. Logs are keyed by kind + library id + date so a tick can be shown on the
 * planned row.
 */
function doneKey(kind: FitnessPlanKind, libId: string, date: string): string {
    return `${kind}:${libId}:${date}`
}

/** The library item id behind a planned entry, whichever category it is. */
function entryLibId(entry: FitnessPlanEntry): string | undefined {
    if (entry.kind === 'workout') return entry.workout?._id
    return entry.session?._id
}

/** The done-key for a planned entry, or null when its library item is missing. */
function entryDoneKey(entry: FitnessPlanEntry): string | null {
    const id = entryLibId(entry)
    return id ? doneKey(entry.kind, id, entry.date) : null
}

// ─── Date helpers ───────────────────────────────────────────────────────────────

/** The Monday (YYYY-MM-DD) that starts the week containing `date`. */
function mondayOf(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const dow = new Date(year, month, day).getDay() // 0 Sun … 6 Sat
    return addDays(date, -((dow + 6) % 7))
}

/** "Mon 4 Aug" — a compact label for a single day. */
function shortDayLabel(date: string): string {
    const { year, month, day } = parseDateKey(date)
    const wd = WEEKDAYS_LONG[new Date(year, month, day).getDay()].slice(0, 3)
    return `${wd} ${day} ${MONTHS[month].slice(0, 3)}`
}

// ─── Calendar on the day ──────────────────────────────────────────────────────


// ─── Calendar clashes ─────────────────────────────────────────────────────────

/**
 * A planned item that collides with one or more calendar events, because they
 * share the same day + slot (or the event runs all day). One clash per planned
 * item, carrying every event it overlaps.
 */
interface Clash {
    entry: FitnessPlanEntry
    events: Event[]
    /**
     * True once the clash has been accepted on the entry (`ignoreClash`). It stays
     * in the list so it can be taken back, but stops counting as a live warning.
     */
    acknowledged: boolean
}

/** Why a slot can't take a clashing item — or null when it's free to move into. */
type SlotBlock = 'busy' | 'full' | null

/** One of the entry's own day's other slots, and whether it could move there. */
interface SlotOption {
    part: FitnessPlanPart
    blocked: SlotBlock
    /** The events occupying it, when `blocked` is 'busy' — named in the tooltip. */
    events: Event[]
}

/**
 * Where a clashing item could go instead: every other slot of its own day, in
 * natural order — morning → afternoon → evening — each marked with what stands
 * in its way. A slot is 'full' once two sessions share it, and 'busy' when an
 * event covers it (an all-day event covers every slot). Both are offered rather
 * than hidden, so the reason a slot is out is visible instead of implied; when
 * every one is blocked the clash simply has no resolution.
 */
function resolutionSlots(
    entry: FitnessPlanEntry,
    dayEntries: FitnessPlanEntry[],
    events: Event[]
): SlotOption[] {
    const current = partOf(entry)
    return FITNESS_PLAN_PARTS.filter((part) => part !== current).map((part) => {
        const covering = eventsInTrainingSlot(events, entry.date, part)
        // Slot capacity: at most two planned sessions share a slot.
        const full = dayEntries.filter((e) => partOf(e) === part).length >= 2
        return {
            part,
            blocked: covering.length > 0 ? 'busy' : full ? 'full' : null,
            events: covering,
        }
    })
}

/** A short "when" label for an event on `date` — "All day", a clock time, or the slots it spans. */
function eventWhenLabel(event: Event, date: string): string {
    if (event.allDay || event.startPart === 'na') return 'All day'
    const covered = (['morning', 'afternoon', 'evening'] as FitnessPlanPart[]).filter((p) =>
        eventCoversSlot(event, date, p)
    )
    // A multi-day event's middle days cover every slot: that's the whole day.
    const parts = covered.length === 3 ? 'All day' : covered.map((p) => PART_META[p].label).join(', ')
    return event.time ? `${parts} · ${event.time}` : parts
}

// ─── Overloaded slots ─────────────────────────────────────────────────────────

/**
 * A slot of this week stacking three or more hard sessions on top of each other
 * (recovery sessions don't count). The rule
 * itself lives in `lib/overload`, shared with the plans tab; this is the week
 * planner's view of it — one day's worth, keyed off the day column it warns on.
 */
type DayOverload = Overload<FitnessPlanEntry>

/**
 * A day's overloaded slot as the planner shows it: the slot itself, plus whether
 * its load has been accepted. An accepted one stays in the list so it can be
 * taken back, but stops counting as a live warning.
 */
interface SlotOverload extends DayOverload {
    acknowledged: boolean
}

/** Whether a planned item is a recovery session, which never adds to a slot's load. */
function isRecoveryEntry(entry: FitnessPlanEntry): boolean {
    return entry.kind === 'conditioning' && entry.session?.category === 'Recovery'
}

/**
 * How many hard sessions flag a slot: three anywhere, work afternoons included —
 * sharing an afternoon with work is fine.
 */
const slotLimit: SlotLimit = () => OVERLOAD_AT

/** The slots holding too many hard sessions, in date then slot order. */
function overloadsIn(dayEntries: FitnessPlanEntry[], limitFor: SlotLimit): DayOverload[] {
    return findOverloads(
        [...dayEntries].sort((a, b) => a.order - b.order),
        isRecoveryEntry,
        limitFor
    )
}

/**
 * Whether a slot's load has been accepted. Every session sharing the slot has to
 * carry the flag: a session moved in afterwards hasn't been weighed against the
 * others, so it brings the warning back with it.
 */
function overloadAcknowledged(overload: DayOverload): boolean {
    return overload.entries.every((e) => e.ignoreOverload === true)
}

/**
 * Where a clashing item could go instead — as `findFreeSlot`, but also refusing
 * any slot a calendar event covers, since there's no point trading an overload
 * for a clash.
 */
function findFreeSlotAround(
    entry: FitnessPlanEntry,
    dayEntries: FitnessPlanEntry[],
    events: Event[],
    limitFor: SlotLimit
): FitnessPlanPart | null {
    return findFreeSlot(
        entry,
        dayEntries,
        (part) => eventsInTrainingSlot(events, entry.date, part).length > 0,
        isRecoveryEntry,
        limitFor
    )
}

// ─── Week tallies ───────────────────────────────────────────────────────────────



// ─── Planner ────────────────────────────────────────────────────────────────────

/**
 * The fitness week planner, built from the same parts as the Nutrition one and
 * laid out the same way: a week hero with the day strip, and a card per day
 * split into morning, afternoon and evening. Wide screens get the seven days
 * side by side; phones one day at a time.
 *
 * There's one mode: each slot's + adds to it, sessions tick off as they're
 * done (a quick log — the logger is a tap away in the session's drawer), open
 * for a closer look (and Remove), and drag between slots and days on a wide
 * screen. Copy, paste, flags, export and clear live in the ⋯ menus.
 */
/** The part a new session goes in when the day gives no better hint. */
const DEFAULT_PART: FitnessPlanPart = 'evening'

export default function FitnessWeeklyPlanner({
    week,
    onWeek,
    startOn,
    onIdeas,
}: {
    /** The week on show: its Monday. Picked in the page's week bar. */
    week: string
    /** A swipe went into another week (its Monday). */
    onWeek: (monday: string) => void
    /** The day to open on: a plan just applied opens on its first session. */
    startOn?: string
    /** Open Coach's ideas for the next 7 days. */
    onIdeas?: () => void
}) {
    // Wide screens always get the full-width week board; smaller ones a day feed
    // (one day at a time on a phone).
    const board = useMediaQuery(LARGE_QUERY)
    // The day picked in the week on show. One from another week doesn't count:
    // it starts again on today, or that week's Monday.
    const [picked, setPicked] = useState(() => startOn ?? todayKey())
    const isThisWeek = mondayOf(todayKey()) === week
    const anchor = mondayOf(picked) === week ? picked : isThisWeek ? todayKey() : week
    const setAnchor = (date: string) => {
        setPicked(date)
        if (mondayOf(date) !== week) onWeek(mondayOf(date))
    }
    const [workouts, setWorkouts] = useState<Workout[]>([])
    const [sessions, setSessions] = useState<ConditioningSession[]>([])
    const [exercises, setExercises] = useState<Exercise[]>([])
    const [libLoading, setLibLoading] = useState(true)
    const [entries, setEntries] = useState<FitnessPlanEntry[]>([])
    const [notes, setNotes] = useState<FitnessPlanNote[]>([])
    // Calendar events across the displayed week, used to flag slot clashes.
    const [events, setEvents] = useState<Event[]>([])
    // Leave, bank holidays and Christmas across the week, from the calendar.
    const [statuses, setStatuses] = useState<DayStatus[]>([])
    const { user } = useAuth()
    // Completed items in the displayed week: kind:libId:date → the id of the log
    // that completed it, so a planned row can show a tick once its matching log
    // exists — and undo it by deleting that log again.
    const [doneLogs, setDoneLogs] = useState<Map<string, string>>(new Map())
    // Desktop only: last week drawn greyed out under this one, to plan against.
    const [showLastWeek, setShowLastWeek] = useState(() => localStorage.getItem('fitness.showLastWeek') === '1')
    const [lastWeek, setLastWeek] = useState<{ start: string; entries: FitnessPlanEntry[]; done: Set<string> } | null>(null)
    // Rows whose tick is being saved, so a double tap can't log twice.
    const [ticking, setTicking] = useState<Set<string>>(new Set())
    const [loading, setLoading] = useState(true)
    // The add drawer: a day + slot to add to (the slot and type can change inside).
    const [picker, setPicker] = useState<{ date: string; part: FitnessPlanPart } | null>(null)
    // A day or week whose flag+label is being edited (opens the flag editor).
    const [flagTarget, setFlagTarget] = useState<{
        scope: FitnessNoteScope
        date: string
    } | null>(null)
    // A planned item opened for a closer look.
    const [detail, setDetail] = useState<FitnessPlanEntry | null>(null)
    const [moving, setMoving] = useState<FitnessPlanEntry | null>(null)
    // A planned strength workout being logged with per-set weights, and the day
    // it's dated to (opened from the detail drawer).
    const [logTarget, setLogTarget] = useState<{
        workout: Workout
        date: string
        /** The saved log, when reopening a done workout to edit it. */
        log?: WorkoutLog
        /** The training plan's loads for that day, which prefill the sets. */
        loads?: ReadonlyMap<string, PlanLoad>
    } | null>(null)
    // Training plans, for each planned workout's loads on its day.
    const [trainingPlans, setTrainingPlans] = useState<TrainingPlan[]>([])
    useEffect(() => {
        listPlans()
            .then(setTrainingPlans)
            .catch(() => {})
    }, [])
    const loadsFor = useCallback(
        (entry: FitnessPlanEntry | null): ReadonlyMap<string, PlanLoad> | undefined => {
            if (!entry || entry.kind !== 'workout') return undefined
            // The entry's own plan, else the first plan whose dates cover the day.
            const plan =
                trainingPlans.find((p) => p._id === entry.plan) ??
                trainingPlans.find((p) => p.planStart <= entry.date && entry.date <= p.planEnd)
            if (!plan?.loads?.length) return undefined
            const on = loadsOn(plan.loads, entry.date)
            return on.size ? on : undefined
        },
        [trainingPlans]
    )
    // A planned conditioning session open in the session logger.
    const [sessionTarget, setSessionTarget] = useState<ConditioningLogTarget | null>(null)
    // The planner export drawer — writes the weeks out as JSON, as they stand.
    const [exportOpen, setExportOpen] = useState(false)
    // A session copied to paste into another slot or day, and an open right-click menu.
    const [copied, setCopied] = useState<FitnessPlanEntry | null>(null)
    const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null)
    // A done session whose tick was tapped — un-ticking deletes its log, so it asks first.
    const [unlogTarget, setUnlogTarget] = useState<FitnessPlanEntry | null>(null)
    // A copied week held for pasting elsewhere: the source Monday plus which
    // categories were copied. Only those categories are overwritten on paste.
    const [clipboard, setClipboard] = useState<{ from: string; kinds: FitnessPlanKind[] } | null>(
        null
    )
    // Choosing which categories to copy, and confirming a paste that would replace sessions.
    const [copying, setCopying] = useState(false)
    const [pasteConfirm, setPasteConfirm] = useState(false)
    // A pending "clear" awaiting confirmation: a single day, or the whole week.
    const [clearTarget, setClearTarget] = useState<
        { type: 'day'; date: string } | { type: 'week' } | null
    >(null)
    // The day whose calendar clashes are open in the clash modal, if any.
    const [clashDate, setClashDate] = useState<string | null>(null)
    // A day whose calendar events are open in the sheet.
    const [eventsDate, setEventsDate] = useState<string | null>(null)
    // The day whose overloaded slots are open in the overload modal, if any.
    const [overloadDate, setOverloadDate] = useState<string | null>(null)
    // Where each of the week's conditioning sessions stands on Garmin, by entry id,
    // and the "Send next 7 days" drawer.
    const [garminStates, setGarminStates] = useState<Record<string, GarminEntryState>>({})
    const [garminWeekOpen, setGarminWeekOpen] = useState(false)
    // The week's logs (for the totals).
    const [weekLogs, setWeekLogs] = useState<{
        workouts: WorkoutLog[]
        conditioning: ConditioningLog[]
        lastWeekVolume: number
    }>({ workouts: [], conditioning: [], lastWeekVolume: 0 })
    const [weights, setWeights] = useState<WeightLog[]>([])

    const today = todayKey()
    const toast = useToast()
    const undoDelete = useUndoDelete()

    // Whether a planned item has a matching completion log on its day.
    const isDone = (entry: FitnessPlanEntry) => {
        const k = entryDoneKey(entry)
        return k ? doneLogs.has(k) : false
    }

    // The id of the log that completed a planned item, when there is one.
    const doneLogIdOf = (entry: FitnessPlanEntry) => {
        const k = entryDoneKey(entry)
        return (k ? doneLogs.get(k) : undefined) ?? null
    }

    // Sessions still to do — the only ones a clear or a paste replaces.
    const clearable = (entry: FitnessPlanEntry) => !isDone(entry)

    // Mark a kind's library item as done on a date, so its planned rows tick.
    function markDoneKey(kind: FitnessPlanKind, libId: string, date: string, logId: string) {
        setDoneLogs((prev) => new Map(prev).set(doneKey(kind, libId, date), logId))
    }

    // Untick a planned item — its completion log has just been deleted.
    function clearDoneKey(kind: FitnessPlanKind, libId: string, date: string) {
        setDoneLogs((prev) => {
            const next = new Map(prev)
            next.delete(doneKey(kind, libId, date))
            return next
        })
    }

    // A planned session ticked off without going through the logger: its
    // library item is logged as it stands, dated to the planned day — the same
    // as the Done buttons in each category's log.
    async function markDone(entry: FitnessPlanEntry) {
        try {
            let logId: string
            if (entry.kind === 'workout' && entry.workout) {
                logId = (await createWorkoutLog({ workout: entry.workout._id, date: entry.date }))._id
            } else if (entry.kind === 'conditioning' && entry.session) {
                logId = (
                    await createConditioningLog(
                        conditioningPayload(entry.session, entry.date, EMPTY_TAPS)
                    )
                )._id
            } else return
            const libId = entryLibId(entry)
            if (libId) markDoneKey(entry.kind, libId, entry.date, logId)
            toast.show(`Logged “${planItemName(entry)}”.`, 'success')
        } catch {
            toast.show('Could not log that — please try again.', 'danger')
            throw new Error('log failed')
        }
    }

    // Undo a completion: delete the log behind it, in whichever category's log it
    // was recorded, then untick the row. Marking done can always be redone.
    async function unmarkDone(entry: FitnessPlanEntry) {
        const logId = doneLogIdOf(entry)
        const libId = entryLibId(entry)
        if (!logId || !libId) return
        try {
            if (entry.kind === 'workout') await deleteWorkoutLog(logId)
            else await deleteConditioningLog(logId)
        } catch {
            toast.show('Could not undo that — please try again.', 'danger')
            throw new Error('unlog failed')
        }
        clearDoneKey(entry.kind, libId, entry.date)
        // Start over: nothing from the undone session stays ticked on this
        // device — sub-list steps, a strength draft, conditioning presses.
        const ticksKey = stepTicksKey(entry)
        if (ticksKey) clearTicks(ticksKey)
        if (entry.kind === 'workout' && entry.workout) clearDraft(entry.workout._id)
        if (entry.kind === 'conditioning') clearTaps(entry._id)
        toast.show(`“${planItemName(entry) ?? 'Item'}” is no longer marked done.`, 'success')
    }

    // The row's tick: a quick log, or — on a done session — the way back, after
    // asking, since it deletes the log and anything recorded on it.
    function handleTick(entry: FitnessPlanEntry) {
        if (ticking.has(entry._id)) return
        if (isDone(entry)) {
            setUnlogTarget(entry)
            return
        }
        setTicking((prev) => new Set(prev).add(entry._id))
        markDone(entry)
            .catch(() => {})
            .finally(() =>
                setTicking((prev) => {
                    const next = new Set(prev)
                    next.delete(entry._id)
                    return next
                })
            )
    }

    // Log a planned workout with the per-set weights entered in the weight drawer.
    async function handleLogWeights(workout: Workout, fields: WorkoutLogInput) {
        const log = await createWorkoutLog(fields)
        markDoneKey('workout', workout._id, fields.date, log._id)
        toast.show(`Logged “${workout.name}”.`, 'success')
        // Handed back so the drawer can keep saving into this log as the session runs.
        return log
    }

    // The week to fetch — and to tally totals over. Planning is week by week.
    const range = useMemo(() => ({ start: week, end: addDays(week, 6) }), [week])

    // Weigh-ins around the week, for its body-weight figure.
    useEffect(() => {
        let active = true
        listWeightLogs(addDays(range.start, -14))
            .then((logs) => active && setWeights(logs))
            .catch(() => undefined)
        return () => {
            active = false
        }
    }, [range.start])

    // The libraries — loaded once, for the add drawer, the "is it empty" check
    // and the detail drawer (exercises resolve a workout's exercise names).
    useEffect(() => {
        Promise.all([listWorkouts(), listSessions(), listExercises()])
            .then(([wk, se, ex]) => {
                setWorkouts(wk)
                setSessions(se)
                setExercises(ex)
            })
            .finally(() => setLibLoading(false))
    }, [])

    // Resolve a workout slot's exercise id → the library exercise, for the detail drawer.
    const exercisesById = useMemo(() => {
        const m = new Map<string, Exercise>()
        for (const ex of exercises) m.set(ex._id, ex)
        return m
    }, [exercises])

    // Bumped when runs are linked, so the rows re-read their Garmin state.
    const [runsVersion, setRunsVersion] = useState(0)

    // Runs linked from Garmin tick their entries off — from this screen's own
    // check, or a drawer, or another screen on the page.
    const entriesRef = useRef(entries)
    useEffect(() => {
        entriesRef.current = entries
    }, [entries])
    useEffect(() => {
        const onLinked = (ev: globalThis.Event) => {
            const links = (ev as CustomEvent<GarminRunCheck['linked']>).detail ?? []
            for (const l of links) {
                const entry = entriesRef.current.find((e) => e._id === l.entryId)
                if (entry?.session) markDoneKey('conditioning', entry.session._id, entry.date, l.logId)
            }
            if (links.length) setRunsVersion((v) => v + 1)
        }
        window.addEventListener(GARMIN_RUNS_LINKED, onLinked)
        return () => window.removeEventListener(GARMIN_RUNS_LINKED, onLinked)
    }, [])

    // Looking for finished runs: the last three days that fall in the week shown,
    // only when one of them has a conditioning session with no run attached. Ticked
    // ones count: they're often logged before the watch has synced.
    const runCheckKey = useMemo(() => {
        const from = range.start > addDays(today, -2) ? range.start : addDays(today, -2)
        const to = range.end < today ? range.end : today
        if (from > to) return null
        const waiting = entries.some(
            (e) => e.date >= from && e.date <= to && awaitsRun(e, weekLogs.conditioning)
        )
        return waiting ? `${from}|${to}` : null
    }, [entries, weekLogs.conditioning, range.start, range.end, today])
    useEffect(() => {
        if (!runCheckKey) return
        const [from, to] = runCheckKey.split('|')
        void checkGarminRunsQuietly(from, to)
    }, [runCheckKey])

    // Garmin states follow the entries — a moved or added session changes them.
    // Quiet on failure: the rows just don't say.
    useEffect(() => {
        let active = true
        listGarminStates(range.start, range.end)
            .then((s) => {
                if (active) setGarminStates(s)
            })
            .catch(() => {})
        return () => {
            active = false
        }
    }, [entries, range.start, range.end, runsVersion])

    function noteGarminSent(entryId: string, state: GarminState) {
        setGarminStates((prev) => ({
            ...prev,
            [entryId]: {
                lastSentAt: prev[entryId]?.lastSentAt ?? null,
                scheduledDate: prev[entryId]?.scheduledDate ?? null,
                state,
            },
        }))
    }

    // "Send to Garmin" on a row. The first send opens the session so its steps
    // are seen first; after that it just goes.
    async function quickSendToGarmin(entry: FitnessPlanEntry) {
        if ((garminStates[entry._id]?.state ?? 'not_sent') === 'not_sent') {
            setDetail(entry)
            return
        }
        try {
            const r = await sendToGarmin(entry._id)
            noteGarminSent(entry._id, 'sent')
            toast.show(r.message, r.pushed ? 'success' : 'info')
        } catch (err) {
            toast.show(garminError(err).message, 'danger')
        }
    }

    useEffect(() => {
        // Refetch silently on range change — the grid keeps the previous items
        // until the new ones arrive, so navigation never flashes a spinner.
        let active = true
        // A log falls in the displayed week when its date sits in the range.
        const inRange = (date: string) => date >= range.start && date <= range.end
        Promise.all([
            listPlanEntries(range.start, range.end),
            listPlanNotes(range.start, range.end),
            // Only calendar events clash — Timebox (and its Google meetings) stays separate.
            listEvents(range.start, range.end).catch(() => [] as Event[]),
            listWorkoutLogs().catch(() => []),
            listConditioningLogs().catch(() => []),
            listStatuses(range.start, range.end).catch(() => [] as DayStatus[]),
        ])
            .then(([rows, noteRows, eventRows, wLogs, cLogs, statusRows]) => {
                if (!active) return
                setStatuses(statusRows)
                setEntries(rows)
                setNotes(noteRows)
                setEvents(eventRows)
                // Build the week's completion keys from each kind's logs. Logs with
                // no library link (their item was deleted) can't match a plan row.
                const keys = new Map<string, string>()
                for (const l of wLogs)
                    if (l.workout && inRange(l.date))
                        keys.set(doneKey('workout', l.workout, l.date), l._id)
                for (const l of cLogs)
                    if (l.session && inRange(l.date))
                        keys.set(doneKey('conditioning', l.session, l.date), l._id)
                setDoneLogs(keys)
                // The totals: this week's logs, and last week's volume to compare with.
                const lastStart = addDays(range.start, -7)
                const lastEnd = addDays(range.start, -1)
                setWeekLogs({
                    workouts: wLogs.filter((l) => inRange(l.date)),
                    conditioning: cLogs.filter((l) => inRange(l.date)),
                    lastWeekVolume: wLogs
                        .filter((l) => l.date >= lastStart && l.date <= lastEnd)
                        .reduce((sum, l) => sum + logVolume(l), 0),
                })
            })
            .finally(() => active && setLoading(false))
        return () => {
            active = false
        }
    }, [range.start, range.end])

    useEffect(() => {
        localStorage.setItem('fitness.showLastWeek', showLastWeek ? '1' : '0')
        if (!showLastWeek || !board) return
        let active = true
        const start = addDays(range.start, -7)
        const end = addDays(range.start, -1)
        const inLast = (date: string) => date >= start && date <= end
        Promise.all([
            listPlanEntries(start, end),
            listWorkoutLogs().catch(() => []),
            listConditioningLogs().catch(() => []),
        ])
            .then(([rows, wLogs, cLogs]) => {
                if (!active) return
                const done = new Set<string>()
                for (const l of wLogs) if (l.workout && inLast(l.date)) done.add(doneKey('workout', l.workout, l.date))
                for (const l of cLogs) if (l.session && inLast(l.date)) done.add(doneKey('conditioning', l.session, l.date))
                setLastWeek({ start, entries: rows, done })
            })
            .catch(() => active && setLastWeek({ start, entries: [], done: new Set() }))
        return () => {
            active = false
        }
    }, [showLastWeek, board, range.start])

    async function handleAdd(
        date: string,
        kind: FitnessPlanKind,
        itemId: string,
        part: FitnessPlanPart,
        location?: string | null
    ) {
        try {
            const entry = await addPlanEntry(date, kind, itemId, part, location)
            setEntries((prev) => [...prev, entry])
        } catch {
            toast.show('Could not add that — please try again.', 'danger')
        }
    }

    // Optimistic, putting the row back if the delete fails. Undoable: the
    // snapshot goes back in place (same id, day, slot and order) on undo.
    async function handleRemove(id: string) {
        const removed = entries.find((e) => e._id === id)
        setEntries((prev) => prev.filter((e) => e._id !== id))
        const deleted = deletePlanEntry(id)
        if (removed) {
            undoDelete.track({
                label: planItemName(removed) ?? KIND_META[removed.kind].noun,
                deleted,
                // The server brings it back unsent: the delete took it off Garmin.
                onRestored: () =>
                    setEntries((prev) => (prev.some((e) => e._id === removed._id) ? prev : [...prev, removed])),
            })
        }
        try {
            await deleted
        } catch {
            if (removed) setEntries((prev) => [...prev, removed])
            toast.show('Could not remove that — please try again.', 'danger')
        }
    }

    function copyEntry(entry: FitnessPlanEntry) {
        setCopied(entry)
        toast.show(`Copied ${planItemName(entry) ?? 'session'} — right-click a slot, or tap +, to paste it`, 'info')
    }

    // A copied session into another slot or day.
    async function pasteInto(date: string, part: FitnessPlanPart) {
        const src = copied
        if (!src) return
        const item = entryLibId(src)
        if (!item) {
            toast.show('That session has left your library, so it can’t be pasted.', 'danger')
            return
        }
        await handleAdd(date, src.kind, item, part, src.location ?? undefined)
    }

    // Right-click on a day's empty space. The parts aren't drawn until a drag,
    // so the menu offers each one by name.
    function openDayMenu(ev: { clientX: number; clientY: number }, date: string) {
        const name = copied ? planItemName(copied) ?? 'session' : null
        setMenu({
            x: ev.clientX,
            y: ev.clientY,
            items: [
                ...(name
                    ? [
                          ...FITNESS_PLAN_PARTS.map((part) => ({
                              label: `Paste ${name} into ${PART_META[part].label.toLowerCase()}`,
                              icon: 'fa-solid fa-paste',
                              onClick: () => void pasteInto(date, part),
                          })),
                          'divider' as const,
                      ]
                    : []),
                ...FITNESS_PLAN_PARTS.map((part) => ({
                    label: `Add to ${PART_META[part].label.toLowerCase()}…`,
                    icon: PART_META[part].icon,
                    onClick: () => setPicker({ date, part }),
                })),
            ],
        })
    }

    function openRowMenu(ev: { clientX: number; clientY: number }, entry: FitnessPlanEntry) {
        setMenu({
            x: ev.clientX,
            y: ev.clientY,
            items: [
                { label: 'Copy', icon: 'fa-solid fa-copy', onClick: () => copyEntry(entry) },
                { label: 'Open', icon: 'fa-solid fa-up-right-from-square', onClick: () => setDetail(entry) },
                ...(!isDone(entry)
                    ? [{ label: 'Move…', icon: 'fa-solid fa-arrows-up-down-left-right', onClick: () => setMoving(entry) }]
                    : []),
                ...(entry.kind === 'conditioning' && entry.session
                    ? [
                          {
                              label: 'Send to Garmin',
                              icon: 'fa-solid fa-paper-plane',
                              onClick: () => void quickSendToGarmin(entry),
                          },
                      ]
                    : []),
                // Silence (or bring back) this item's calendar clash in one step.
                ...((clashesByDate.get(entry.date) ?? []).some((c) => c.entry._id === entry._id)
                    ? [
                          entry.ignoreClash
                              ? {
                                    label: 'Warn about clash again',
                                    icon: 'fa-solid fa-bell',
                                    onClick: () => void handleOverrideClash(entry._id, false),
                                }
                              : {
                                    label: 'Ignore clash',
                                    icon: 'fa-solid fa-bell-slash',
                                    onClick: () => void handleOverrideClash(entry._id, true),
                                },
                      ]
                    : []),
                {
                    label: 'Remove',
                    icon: 'fa-solid fa-trash-can',
                    danger: true,
                    onClick: () => void handleRemove(entry._id),
                },
            ],
        })
    }


    // Copy the current week's selected categories to the clipboard for pasting.
    function handleCopyWeek(kinds: FitnessPlanKind[]) {
        setClipboard({ from: range.start, kinds })
    }

    // Paste the clipboard onto the current week — replacing only the copied
    // categories' sessions still to do — then refetch so the grid shows the
    // pasted plan.
    async function handlePasteWeek() {
        if (!clipboard) return
        const keep = entries
            .filter((e) => e.date >= range.start && e.date <= range.end && isDone(e))
            .map((e) => e._id)
        try {
            await copyPlanWeek(clipboard.from, range.start, clipboard.kinds, keep)
            setEntries(await listPlanEntries(range.start, range.end))
        } catch {
            toast.show('Could not paste that week — please try again.', 'danger')
        }
    }

    // Clear the sessions still to do from a span of days — done ones stay.
    // Optimistic, reverting on failure.
    async function clearDays(start: string, end: string) {
        const inRange = entries.filter((e) => e.date >= start && e.date <= end)
        const removed = inRange.filter(clearable)
        if (removed.length === 0) return
        const ids = new Set(removed.map((e) => e._id))
        setEntries((prev) => prev.filter((e) => !ids.has(e._id)))
        try {
            await clearPlanRange(
                start,
                end,
                inRange.filter(isDone).map((e) => e._id)
            )
        } catch {
            setEntries((prev) => [...prev, ...removed])
            toast.show('Could not clear that — please try again.', 'danger')
        }
    }

    // Move a planned item to another slot of its own day (from the warnings).
    // Optimistic: the row jumps immediately, then the server records the new slot.
    async function handleMove(id: string, part: FitnessPlanPart) {
        setEntries((prev) => prev.map((e) => (e._id === id ? { ...e, part } : e)))
        await updatePlanEntry(id, { part })
    }

    // Accept a planned item's calendar clash, or think better of it. Optimistic:
    // the warning goes quiet at once, then the server records the decision. A
    // failed save puts the flag back, so the warning can't be lost to a dropped
    // request — a clash silenced only on screen is worse than one still showing.
    async function handleOverrideClash(id: string, ignoreClash: boolean) {
        setEntries((prev) => prev.map((e) => (e._id === id ? { ...e, ignoreClash } : e)))
        try {
            await updatePlanEntry(id, { ignoreClash })
        } catch {
            setEntries((prev) =>
                prev.map((e) => (e._id === id ? { ...e, ignoreClash: !ignoreClash } : e))
            )
            toast.show('Could not save that — the clash warning is back.', 'danger')
        }
    }

    // Accept an overloaded slot's load, or think better of it. The decision is
    // the slot's rather than one session's, so it's written to every session
    // sharing it: keeping one of a pair silenced would leave the slot warning on
    // half its contents. Optimistic, and a failed save puts every flag back.
    async function handleOverrideOverload(ids: string[], ignoreOverload: boolean) {
        const flip = (on: boolean) =>
            setEntries((prev) =>
                prev.map((e) => (ids.includes(e._id) ? { ...e, ignoreOverload: on } : e))
            )
        flip(ignoreOverload)
        try {
            await Promise.all(ids.map((id) => updatePlanEntry(id, { ignoreOverload })))
        } catch {
            flip(!ignoreOverload)
            toast.show('Could not save that — the overload warning is back.', 'danger')
        }
    }

    // Skip a planned session (with an optional reason), or take the skip back.
    // Optimistic, and a failed save puts the row back as it was.
    async function handleSkip(entry: FitnessPlanEntry, skipped: boolean, skipReason = '') {
        const before = { skipped: entry.skipped, skipReason: entry.skipReason }
        const after = { skipped, skipReason: skipped ? skipReason.trim() : '' }
        const apply = (patch: Partial<FitnessPlanEntry>) =>
            setEntries((prev) => prev.map((e) => (e._id === entry._id ? { ...e, ...patch } : e)))
        apply(after)
        try {
            await updatePlanEntry(entry._id, after)
            const name = planItemName(entry) ?? 'Session'
            toast.show(skipped ? `Skipped “${name}”.` : `“${name}” is back on.`, 'success')
        } catch {
            apply(before)
            toast.show('Could not save that — please try again.', 'danger')
            throw new Error('skip failed')
        }
    }

    // Set where a planned session is done — on its own, or with every later one
    // of the same workout or session. Optimistic, and put back if the save fails.
    async function handleLocation(entry: FitnessPlanEntry, location: string, upcoming = false) {
        const item = entryLibId(entry)
        const before = new Map(
            entries
                .filter((e) => e._id === entry._id || (upcoming && e.kind === entry.kind && entryLibId(e) === item && e.date >= entry.date))
                .map((e) => [e._id, e.location])
        )
        setEntries((prev) => prev.map((e) => (before.has(e._id) ? { ...e, location } : e)))
        try {
            await updatePlanEntry(entry._id, { location, ...(upcoming ? { locationUpcoming: true } : {}) })
            rememberLocation(location)
            if (upcoming) toast.show(`Every later “${planItemName(entry) ?? 'session'}” is there too.`, 'success')
        } catch {
            setEntries((prev) => prev.map((e) => (before.has(e._id) ? { ...e, location: before.get(e._id) } : e)))
            toast.show('Could not save that location — please try again.', 'danger')
        }
    }

    // Reorder a slot from a drag — and, when the dragged item came from another
    // slot or day, move it in at the chosen spot. `ids` is the target slot's new
    // top-to-bottom order. Optimistic, reverting to the snapshot if the save fails.
    async function handleReorder(date: string, part: FitnessPlanPart, ids: string[]) {
        const position = new Map(ids.map((id, i) => [id, i]))
        const snapshot = entries
        setEntries((prev) =>
            prev.map((e) =>
                position.has(e._id) ? { ...e, date, part, order: position.get(e._id)! } : e
            )
        )
        try {
            await reorderPlanSlot(date, part, ids)
        } catch {
            setEntries(snapshot)
        }
    }

    // Save (create or update) a day or week flag, then merge it into state so the
    // planner reflects it without a refetch.
    async function handleSaveFlag(
        scope: FitnessNoteScope,
        date: string,
        color: FitnessFlagColor,
        label: string
    ) {
        const saved = await savePlanNote(scope, date, color, label)
        setNotes((prev) => {
            const rest = prev.filter((n) => !(n.scope === saved.scope && n.date === saved.date))
            return [...rest, saved]
        })
        setFlagTarget(null)
    }

    async function handleRemoveFlag(id: string) {
        const removed = notes.find((n) => n._id === id)
        setNotes((prev) => prev.filter((n) => n._id !== id))
        setFlagTarget(null)
        const deleted = deletePlanNote(id)
        if (removed) {
            undoDelete.track({
                label: removed.label ? `“${removed.label}” flag` : `${removed.scope} flag`,
                deleted,
                onRestored: () =>
                    setNotes((prev) =>
                        prev.some((n) => n.scope === removed.scope && n.date === removed.date)
                            ? prev
                            : [...prev, removed]
                    ),
            })
        }
        try {
            await deleted
        } catch {
            if (removed) setNotes((prev) => [...prev, removed])
            toast.show('Could not remove that flag — please try again.', 'danger')
        }
    }

    // Day flags keyed by day; the week flag is the note on the displayed Monday.
    const weekNote = useMemo(
        () => notes.find((n) => n.scope === 'week' && n.date === range.start) ?? null,
        [notes, range.start]
    )
    // The note the editor is currently working on (undefined for a brand-new flag).
    const flagNote = flagTarget
        ? (notes.find((n) => n.scope === flagTarget.scope && n.date === flagTarget.date) ?? null)
        : null

    const workDays = user?.settings?.workDays
    const isWorkDay = useMemo(() => {
        const days = workDays ?? [1, 2, 3, 4, 5]
        return (date: string) =>
            days.includes(new Date(`${date}T00:00:00`).getDay()) &&
            !statuses.some((s) => s.startDate <= date && s.endDate >= date)
    }, [workDays, statuses])

    // Everything on the calendar each day — slotted, all-day and "Other" events —
    // for the calendar icon beside each day's name.
    const calendarByDate = useMemo(() => {
        const m = new Map<string, Event[]>()
        for (let i = 0; i < 7; i++) {
            const date = addDays(range.start, i)
            const on = events.filter(
                (e) => eventCoversAllDay(e, date) || FITNESS_PLAN_PARTS.some((part) => eventCoversSlot(e, date, part))
            )
            if (on.length) m.set(date, on)
        }
        return m
    }, [events, range.start])

    // Clashes keyed by day: each planned item that overlaps a calendar event in
    // its slot (or any all-day event). Days with no clash are absent from the map.
    // Accepted clashes stay in the map, marked, so they can still be taken back —
    // it's the day's badge that stops sounding the alarm for them, not this.
    const clashesByDate = useMemo(() => {
        const m = new Map<string, Clash[]>()
        for (const entry of entries) {
            const clashing = eventsClashingWith(entry, events)
            if (clashing.length === 0) continue
            const list = m.get(entry.date)
            const clash: Clash = {
                entry,
                events: clashing,
                acknowledged: entry.ignoreClash === true,
            }
            if (list) list.push(clash)
            else m.set(entry.date, [clash])
        }
        return m
    }, [entries, events])

    // How many hard sessions flag each slot — fewer on a work day's afternoon.
    const limitFor = slotLimit

    // Overloaded slots keyed by day: each slot holding three or more hard sessions,
    // or two in a work day's afternoon. Days with nothing doubled up are absent
    // from the map. Accepted slots stay in the map, marked, so they can still be
    // taken back.
    const overloadsByDate = useMemo(() => {
        const m = new Map<string, SlotOverload[]>()
        for (const overload of overloadsIn(entries, limitFor)) {
            const list = m.get(overload.date)
            const slot: SlotOverload = { ...overload, acknowledged: overloadAcknowledged(overload) }
            if (list) list.push(slot)
            else m.set(overload.date, [slot])
        }
        return m
    }, [entries, limitFor])

    const libraryEmpty = workouts.length === 0 && sessions.length === 0

    const weekHasClearable = entries.some(clearable)

    // Which categories the displayed week still has sessions to do in — a paste
    // only needs confirming when it would replace one of these.
    const weekKinds = new Set(entries.filter(clearable).map((e) => e.kind))

    const rangeLabel = formatWeekRange(range.start, range.end)

    // Count and label the items a pending clear would remove, for the confirm dialog.
    const clearInfo = (() => {
        if (!clearTarget) return null
        if (clearTarget.type === 'day') {
            const count = entries.filter((e) => e.date === clearTarget.date && clearable(e)).length
            return { count, where: shortDayLabel(clearTarget.date), scope: 'day' as const }
        }
        const count = entries.filter(
            (e) => e.date >= range.start && e.date <= range.end && clearable(e)
        ).length
        return { count, where: rangeLabel, scope: 'week' as const }
    })()

    // Days with a warning still standing, for the hero's week strip.
    const alertDates = new Set<string>()
    for (const [date, list] of clashesByDate)
        if (list.some((c) => !c.acknowledged)) alertDates.add(date)
    for (const [date, list] of overloadsByDate)
        if (list.some((o) => !o.acknowledged)) alertDates.add(date)

    // Keep an open detail drawer in step with the row it was opened from.
    const detailEntry = detail ? (entries.find((e) => e._id === detail._id) ?? null) : null


    function requestPaste() {
        if (!clipboard) return
        if (clipboard.kinds.some((k) => weekKinds.has(k))) setPasteConfirm(true)
        else void handlePasteWeek()
    }

    const weekMenu: MenuEntry[] = [
        ...(libraryEmpty
            ? []
            : [{ label: 'Copy week…', icon: 'fa-solid fa-copy', onClick: () => setCopying(true) }]),
        ...(clipboard && clipboard.from !== range.start
            ? [
                  {
                      label: `Paste ${kindsLabel(clipboard.kinds)}`,
                      icon: 'fa-solid fa-paste',
                      onClick: requestPaste,
                  },
              ]
            : []),
        {
            label: weekNote ? 'Edit week flag…' : 'Flag week…',
            icon: 'fa-solid fa-flag',
            onClick: () => setFlagTarget({ scope: 'week', date: range.start }),
        },
        { label: 'Export…', icon: 'fa-solid fa-file-export', onClick: () => setExportOpen(true) },
        {
            label: 'Send next 7 days to Garmin…',
            icon: 'fa-solid fa-paper-plane',
            onClick: () => setGarminWeekOpen(true),
        },
        ...(weekHasClearable
            ? [
                  'divider' as const,
                  {
                      label: 'Clear week',
                      icon: 'fa-solid fa-broom',
                      danger: true,
                      onClick: () => setClearTarget({ type: 'week' }),
                  },
              ]
            : []),
    ]

    // The next session to do: today's first one still open, else the week's next.
    const upcoming = entries
        .filter((e) => e.date >= today && !isDone(e) && !e.skipped)
        .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : dayOrder(a, b)))[0]
    const upcomingLabel = upcoming
        ? `${upcoming.date === today ? 'Next' : upcoming.date === addDays(today, 1) ? 'Tomorrow' : new Date(`${upcoming.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })} · ${PART_META[partOf(upcoming)].label}`
        : ''

    return (
        <div className="flex flex-col gap-6">
            <PlannerHead
                weekNote={weekNote}
                menu={weekMenu}
                onAdd={() => setPicker({ date: anchor >= today || !isThisWeek ? anchor : today, part: DEFAULT_PART })}
                // The ideas are for the next 7 days, so they only belong to this week.
                onIdeas={isThisWeek ? onIdeas : undefined}
                onEditFlag={() => setFlagTarget({ scope: 'week', date: range.start })}
            />

            {board && !(libLoading || loading) && (
                <div className="grid grid-cols-2 items-center gap-6">
                    {upcoming ? (
                        <NextSession entry={upcoming} label={upcomingLabel} onOpen={setDetail} onTick={handleTick} onMove={setMoving} />
                    ) : (
                        <NextBlock
                            label={entries.length ? 'All done' : 'Nothing planned'}
                            title={entries.length ? 'Nothing left to do' : 'An empty week'}
                            body={entries.length ? 'Every planned session is done or skipped.' : 'Add a session, or copy last week in one go.'}
                            actions={<NextAction primary onClick={() => setPicker({ date: anchor, part: DEFAULT_PART })}>Add session</NextAction>}
                        />
                    )}
                    <WeekTotals entries={entries} isDone={isDone} logs={weekLogs} weights={weights} weekEnd={range.end} today={today} cols={2} />
                </div>
            )}

            {!(libLoading || loading) && (
                <ToSort
                    clashesByDate={clashesByDate}
                    overloadsByDate={overloadsByDate}
                    onShowClashes={setClashDate}
                    onShowOverloads={setOverloadDate}
                    onIgnoreClash={(id) => void handleOverrideClash(id, true)}
                    onAcceptOverload={(ids) => void handleOverrideOverload(ids, true)}
                />
            )}

            {clipboard && (
                <WeekClipboardBanner
                    what={kindsLabel(clipboard.kinds)}
                    fromLabel={formatWeekRange(clipboard.from, addDays(clipboard.from, 6))}
                    sameWeek={clipboard.from === range.start}
                    onPaste={requestPaste}
                    onForget={() => setClipboard(null)}
                />
            )}

            {copied && (
                <CopiedBanner
                    name={planItemName(copied) ?? 'Session'}
                    forgetLabel="Forget the copied session"
                    onForget={() => setCopied(null)}
                />
            )}

            {libLoading || loading ? (
                <div className="grid place-items-center py-16">
                    <Spinner />
                </div>
            ) : libraryEmpty && entries.length === 0 ? (
                <EmptyState
                    icon="fa-solid fa-calendar-week"
                    title="Nothing to plan with yet"
                    description="Build some workouts or conditioning sessions in the library first, then add them here."
                />
            ) : (
                <GarminStatesContext.Provider value={garminStates}>
                <WorkDayContext.Provider value={isWorkDay}>
                {board ? (
                    <>
                        <section aria-labelledby="plan-week" className="mt-4">
                            <div className="mb-3.5 flex items-end justify-between gap-4">
                                <h2 id="plan-week" className="text-[30px] font-normal leading-[1.1] tracking-[-0.025em]">
                                    Day by day
                                </h2>
                                <button
                                    type="button"
                                    aria-pressed={showLastWeek}
                                    onClick={() => setShowLastWeek((v) => !v)}
                                    className="label-caps mb-1 text-[10px] text-neutral-600 hover:text-neutral-900"
                                >
                                    {showLastWeek ? 'Hide the week before' : 'Show the week before'}
                                </button>
                            </div>
                            <DayPanels
                                weekStart={range.start}
                                today={today}
                                entries={entries}
                                isDone={(e) => isDone(e) || ticking.has(e._id)}
                                clashesByDate={clashesByDate}
                                overloadsByDate={overloadsByDate}
                                onAdd={(date, part) => setPicker({ date, part })}
                                onOpen={setDetail}
                                onTick={handleTick}
                                onRowMenu={openRowMenu}
                                onDayMenu={openDayMenu}
                                onReorder={handleReorder}
                                eventsByDate={calendarByDate}
                                onShowEvents={setEventsDate}
                            />
                        </section>
                        {showLastWeek && (
                            <section aria-labelledby="plan-last-week" className="mt-8">
                                <h2 id="plan-last-week" className="mb-3.5 text-[20px] font-normal leading-[1.1] tracking-[-0.02em] text-neutral-400">
                                    The week before · {formatWeekLong(addDays(range.start, -7), addDays(range.start, -1))}
                                </h2>
                                {lastWeek?.start === addDays(range.start, -7) ? (
                                    // A shadow: greyed, and nothing in it can be clicked or dragged.
                                    <div ref={(el) => el?.setAttribute('inert', '')} className="pointer-events-none select-none opacity-50 grayscale">
                                        <DayPanels
                                            weekStart={lastWeek.start}
                                            today={today}
                                            entries={lastWeek.entries}
                                            isDone={(e) => {
                                                const k = entryDoneKey(e)
                                                return k ? lastWeek.done.has(k) : false
                                            }}
                                            clashesByDate={new Map()}
                                            overloadsByDate={new Map()}
                                            onAdd={() => {}}
                                            onOpen={() => {}}
                                            onTick={() => {}}
                                            onRowMenu={() => {}}
                                            onReorder={() => {}}
                                            eventsByDate={new Map()}
                                            onShowEvents={() => {}}
                                            readOnly
                                        />
                                    </div>
                                ) : (
                                    <div className="grid place-items-center py-10">
                                        <Spinner />
                                    </div>
                                )}
                            </section>
                        )}
                    </>
                ) : (
                    <DayFeed
                        weekStart={range.start}
                        selected={anchor}
                        today={today}
                        entries={entries}
                        isDone={(e) => isDone(e) || ticking.has(e._id)}
                        clashesByDate={clashesByDate}
                        onSelect={setAnchor}
                        onAdd={(date, part) => setPicker({ date, part })}
                        onOpen={setDetail}
                        onTick={handleTick}
                        onMove={setMoving}
                        eventsByDate={calendarByDate}
                        onShowEvents={setEventsDate}
                        totals={<WeekTotals entries={entries} isDone={isDone} logs={weekLogs} weights={weights} weekEnd={range.end} today={today} cols={2} compact />}
                    />
                )}
                </WorkDayContext.Provider>
                </GarminStatesContext.Provider>
            )}

            <AddDrawer
                target={picker}
                workouts={workouts}
                sessions={sessions}
                copied={copied}
                onClose={() => setPicker(null)}
                onAdd={handleAdd}
                onPaste={pasteInto}
            />

            {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

            <MoveSheet
                entry={moving}
                weekStart={range.start}
                today={today}
                entries={entries}
                events={events}
                onClose={() => setMoving(null)}
                onSkip={(entry) => {
                    setMoving(null)
                    setDetail(entry)
                }}
                onMove={(entry, date, part) => {
                    setMoving(null)
                    const ids = entries
                        .filter((e) => e.date === date && partOf(e) === part && e._id !== entry._id)
                        .sort((a, b) => a.order - b.order)
                        .map((e) => e._id)
                    void handleReorder(date, part, [...ids, entry._id])
                    toast.show(`Moved “${planItemName(entry) ?? 'Session'}” to ${shortDayLabel(date)} ${PART_META[part].label.toLowerCase()}.`, 'success')
                }}
            />

            <PlannedDetailDrawer
                onMove={(entry) => {
                    setDetail(null)
                    setMoving(entry)
                }}
                entry={detailEntry}
                loads={loadsFor(detailEntry)}
                exercisesById={exercisesById}
                done={detailEntry ? isDone(detailEntry) : false}
                doneLogId={detailEntry ? doneLogIdOf(detailEntry) : null}
                onClose={() => setDetail(null)}
                onMarkDone={markDone}
                onUnlog={unmarkDone}
                onSkip={handleSkip}
                onLocation={handleLocation}
                onGarminSent={noteGarminSent}
                onRunLinked={(entry, logId) => {
                    if (entry.session) markDoneKey('conditioning', entry.session._id, entry.date, logId)
                    setRunsVersion((v) => v + 1)
                }}
                onCopy={(e) => {
                    setDetail(null)
                    copyEntry(e)
                }}
                onRemove={(id) => {
                    setDetail(null)
                    void handleRemove(id)
                }}
                onLogWeights={(workout, date, log) => {
                    // A saved log reopens in the logger only when its lines still
                    // match the workout — otherwise saving would rebuild it wrong.
                    if (log && !seedFromLog(workout, log, exercisesById)) {
                        toast.show(
                            'This workout has changed since it was logged — edit this log from the Workouts log instead.',
                            'danger'
                        )
                        return
                    }
                    const loads = loadsFor(detailEntry)
                    setDetail(null)
                    setLogTarget({ workout, date, log, loads })
                }}
                onStartSession={(entry, logId, notes, rpe) => {
                    if (!entry.session) return
                    setDetail(null)
                    setSessionTarget({
                        session: entry.session,
                        date: entry.date,
                        tapsKey: entry._id,
                        stepsKey: stepTicksKey(entry)!,
                        existingLogId: logId,
                        notes,
                        rpe,
                        entryId: entry._id,
                    })
                }}
            />

            <ConditioningLogDrawer
                target={sessionTarget}
                onClose={() => setSessionTarget(null)}
                onLogged={(logId, date) => {
                    if (!sessionTarget) return
                    const id = sessionTarget.session._id
                    // Re-dated in the wrap-up: the tick moves with it.
                    if (date !== sessionTarget.date)
                        clearDoneKey('conditioning', id, sessionTarget.date)
                    markDoneKey('conditioning', id, date, logId)
                }}
            />

            <WorkoutLogWeightsDrawer
                workout={logTarget?.workout ?? null}
                byId={exercisesById}
                defaultDate={logTarget?.date}
                log={logTarget?.log}
                loads={logTarget?.loads}
                onSaved={(saved) => {
                    // Re-dated in the wrap-up: the planner's tick moves with it.
                    const prev = logTarget?.log?.date ?? logTarget?.date
                    if (!logTarget || saved.date === prev) return
                    clearDoneKey('workout', logTarget.workout._id, prev!)
                    markDoneKey('workout', logTarget.workout._id, saved.date, saved._id)
                    setLogTarget({ ...logTarget, log: saved })
                }}
                onClose={() => setLogTarget(null)}
                onExerciseCreated={(exercise) => setExercises((prev) => [...prev, exercise])}
                onSubmit={handleLogWeights}
            />

            <FlagEditorDrawer
                target={flagTarget}
                note={flagNote}
                onClose={() => setFlagTarget(null)}
                onSave={handleSaveFlag}
                onRemove={handleRemoveFlag}
            />

            <CopyWeekDrawer
                size="2xl"
                open={copying}
                weekLabel={rangeLabel}
                options={FITNESS_PLAN_KINDS.map((k) => ({ value: k, label: KIND_META[k].label }))}
                describe={kindsLabel}
                hint="Pick what to copy, then go to another week and paste. Sessions you’ve already done there stay as they are."
                onClose={() => setCopying(false)}
                onCopy={(kinds) => {
                    handleCopyWeek(kinds)
                    setCopying(false)
                }}
            />

            <ConfirmModal
                open={pasteConfirm}
                title="Paste week plan?"
                confirmLabel="Paste"
                message={
                    clipboard && (
                        <p className="text-sm text-neutral-600">
                            Replace the planned{' '}
                            <span className="font-semibold">{kindsLabel(clipboard.kinds)}</span> for{' '}
                            <span className="font-semibold">{rangeLabel}</span> with the plan copied
                            from{' '}
                            <span className="font-semibold">
                                {formatWeekRange(clipboard.from, addDays(clipboard.from, 6))}
                            </span>
                            ? Sessions you’ve done stay as they are.
                        </p>
                    )
                }
                onConfirm={() => void handlePasteWeek()}
                onClose={() => setPasteConfirm(false)}
            />

            <ConfirmModal
                open={clearTarget !== null}
                danger
                title={clearInfo?.scope === 'week' ? 'Clear this week?' : 'Clear this day?'}
                message={
                    clearInfo ? (
                        <>
                            Remove{' '}
                            <span className="font-semibold">
                                {clearInfo.count} planned session{clearInfo.count !== 1 ? 's' : ''}
                            </span>{' '}
                            from <span className="font-semibold">{clearInfo.where}</span>? Sessions
                            you’ve done and flags stay.
                        </>
                    ) : (
                        ''
                    )
                }
                confirmLabel="Clear"
                onConfirm={() => {
                    if (!clearTarget) return
                    if (clearTarget.type === 'week') void clearDays(range.start, range.end)
                    else void clearDays(clearTarget.date, clearTarget.date)
                    setClearTarget(null)
                }}
                onClose={() => setClearTarget(null)}
            />

            <UndoDoneConfirm
                entry={unlogTarget}
                onConfirm={() => {
                    if (unlogTarget) void unmarkDone(unlogTarget).catch(() => {})
                }}
                onClose={() => setUnlogTarget(null)}
            />

            <DayEventsSheet
                date={eventsDate}
                events={eventsDate ? (calendarByDate.get(eventsDate) ?? []) : []}
                onClose={() => setEventsDate(null)}
            />

            <ClashModal
                date={clashDate}
                clashes={clashDate ? (clashesByDate.get(clashDate) ?? []) : []}
                dayEntries={clashDate ? entries.filter((e) => e.date === clashDate) : []}
                events={events}
                onMove={handleMove}
                onOverride={handleOverrideClash}
                onClose={() => setClashDate(null)}
            />

            <OverloadModal
                date={overloadDate}
                overloads={overloadDate ? (overloadsByDate.get(overloadDate) ?? []) : []}
                dayEntries={overloadDate ? entries.filter((e) => e.date === overloadDate) : []}
                events={events}
                limitFor={limitFor}
                onMove={handleMove}
                onOverride={handleOverrideOverload}
                onClose={() => setOverloadDate(null)}
            />

            <PlannerExportDrawer
                open={exportOpen}
                onClose={() => setExportOpen(false)}
                weekStart={range.start}
            />

            <GarminWeekDrawer
                open={garminWeekOpen}
                today={today}
                onClose={() => setGarminWeekOpen(false)}
                onSent={noteGarminSent}
            />
        </div>
    )
}

/** "Mark as not done?" — un-ticking a session deletes the log it wrote. */
function UndoDoneConfirm({
    entry,
    onConfirm,
    onClose,
}: {
    entry: FitnessPlanEntry | null
    onConfirm: () => void
    onClose: () => void
}) {
    // Keep the last session's words while the modal closes.
    const [shown, setShown] = useState(entry)
    if (entry && entry !== shown) setShown(entry)
    return (
        <ConfirmModal
            open={!!entry}
            danger
            title="Mark as not done?"
            message={
                <>
                    The log this wrote to your{' '}
                    <span className="font-semibold">{shown ? KIND_META[shown.kind].label : ''}</span>{' '}
                    history on{' '}
                    <span className="font-semibold">{shown ? shortDayLabel(shown.date) : ''}</span> will
                    be deleted, along with anything recorded on it. The session stays in the plan and
                    can be marked done again.
                </>
            }
            confirmLabel="Mark as not done"
            onConfirm={onConfirm}
            onClose={onClose}
        />
    )
}

// ─── Clash modal ──────────────────────────────────────────────────────────────

/**
 * Lists a day's schedule clashes: each planned item that overlaps a calendar
 * event, shown alongside the event(s) it collides with and when they fall.
 *
 * Each one offers the two ways out. Move it: the day's other slots are laid out
 * with whatever stands in each one's way, so the choice of where it goes is the
 * user's rather than the first slot that happens to be free. Or accept it: the
 * clash is real but fine, and the warning goes quiet for that item until it's
 * taken back — which the accepted list below keeps within reach.
 */
/** What's on the calendar on one day — opened from the calendar icon beside the day's name. */
function DayEventsSheet({
    date,
    events,
    onClose,
}: {
    date: string | null
    events: Event[]
    onClose: () => void
}) {
    // Keep the last day while the sheet animates closed.
    const [shown, setShown] = useState<{ date: string; events: Event[] } | null>(null)
    useEffect(() => {
        if (date) setShown({ date, events })
    }, [date, events])

    return (
        <Modal
            open={!!date}
            onClose={onClose}
            title={shown ? `On the calendar · ${shortDayLabel(shown.date)}` : 'On the calendar'}
            size="sm"
        >
            {shown && shown.events.length === 0 && (
                <p className="pb-2 text-sm text-neutral-500">Nothing on the calendar this day.</p>
            )}
            {shown && shown.events.length > 0 && (
                <ul className="flex flex-col gap-2 pb-2">
                    {shown.events.map((event) => (
                        <li
                            key={event._id}
                            className="flex items-start gap-3 rounded-xl border border-neutral-200 px-3 py-3"
                        >
                            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-50 text-sky-600">
                                <i className="fa-regular fa-calendar text-xs" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="font-semibold text-neutral-900">{event.title}</p>
                                <p className="mt-0.5 text-xs text-neutral-500">
                                    {eventWhenLabel(event, shown.date)}
                                    {event.location && ` · ${event.location}`}
                                </p>
                                {event.notes && (
                                    <p className="mt-1 whitespace-pre-wrap text-xs text-neutral-500">
                                        {event.notes}
                                    </p>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </Modal>
    )
}

function ClashModal({
    date,
    clashes,
    dayEntries,
    events,
    onMove,
    onOverride,
    onClose,
}: {
    date: string | null
    clashes: Clash[]
    /** Every planned item on this day — used to gauge each slot's spare capacity. */
    dayEntries: FitnessPlanEntry[]
    /** The week's calendar events, to tell which slots an event already blocks. */
    events: Event[]
    onMove: (id: string, part: FitnessPlanPart) => void
    /** Accept an item's clash (or take that back), silencing its warning. */
    onOverride: (id: string, ignoreClash: boolean) => void
    onClose: () => void
}) {
    const live = clashes.filter((c) => !c.acknowledged)
    const accepted = clashes.filter((c) => c.acknowledged)

    return (
        <Modal
            open={date !== null}
            onClose={onClose}
            title="Schedule clash"
            size="md"
            footer={
                <Button variant="ghost" onClick={onClose}>
                    Done
                </Button>
            }
        >
            {date && clashes.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-4 text-center">
                    <i
                        className="fa-solid fa-circle-check text-2xl text-emerald-500"
                        aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-neutral-700">Nothing clashing</p>
                    <p className="text-sm text-neutral-500">
                        Every session on{' '}
                        <span className="font-semibold text-neutral-700">
                            {shortDayLabel(date)}
                        </span>{' '}
                        sits in a clear slot.
                    </p>
                </div>
            )}
            {date && live.length > 0 && (
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-neutral-500">
                        On{' '}
                        <span className="font-semibold text-neutral-700">
                            {shortDayLabel(date)}
                        </span>{' '}
                        {live.length === 1
                            ? 'a planned session overlaps'
                            : 'planned sessions overlap'}{' '}
                        with what&apos;s already on your calendar.
                    </p>
                    <ul className="flex flex-col gap-3">
                        {live.map((clash) => {
                            const tone = toneOf(clash.entry)
                            const part = partOf(clash.entry)
                            return (
                                <li
                                    key={clash.entry._id}
                                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-3"
                                >
                                    <div className="flex items-center gap-2">
                                        <i
                                            className={`${KIND_META[clash.entry.kind].icon} text-xs ${tone.icon}`}
                                            aria-hidden="true"
                                        />
                                        <span className="text-sm font-semibold text-neutral-800">
                                            {planItemName(clash.entry) ??
                                                KIND_META[clash.entry.kind].noun}
                                        </span>
                                        <span className="ml-auto flex items-center gap-1 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                            <i
                                                className={`${PART_META[part].icon} text-[11px]`}
                                                aria-hidden="true"
                                            />
                                            {PART_META[part].label}
                                        </span>
                                    </div>
                                    <div className="mt-2 flex flex-col gap-1.5 border-t border-amber-200/70 pt-2">
                                        {clash.events.map((event) => (
                                            <div
                                                key={event._id}
                                                className="flex items-center gap-2 text-sm text-neutral-600"
                                            >
                                                <i
                                                    className="fa-regular fa-calendar shrink-0 text-xs text-neutral-500"
                                                    aria-hidden="true"
                                                />
                                                <span className="min-w-0 flex-1 truncate font-medium text-neutral-700">
                                                    {event.title}
                                                </span>
                                                <span className="shrink-0 text-xs text-neutral-500">
                                                    {eventWhenLabel(event, date)}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-amber-200/70 pt-2">
                                        <SlotChoices
                                            slots={resolutionSlots(clash.entry, dayEntries, events)}
                                            date={date}
                                            onPick={(part) => onMove(clash.entry._id, part)}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => onOverride(clash.entry._id, true)}
                                            title="Keep it where it is and stop warning about this clash"
                                            className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-amber-300 px-3 py-1 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-100"
                                        >
                                            <i
                                                className="fa-solid fa-bell-slash text-[11px]"
                                                aria-hidden="true"
                                            />
                                            Keep anyway
                                        </button>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                </div>
            )}
            {date && accepted.length > 0 && (
                <div className={`flex flex-col gap-2 ${live.length > 0 ? 'mt-5' : ''}`}>
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                        Accepted on this day
                    </p>
                    <ul className="flex flex-col gap-1.5">
                        {accepted.map((clash) => (
                            <li
                                key={clash.entry._id}
                                className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2"
                            >
                                <i
                                    className={`${KIND_META[clash.entry.kind].icon} shrink-0 text-[11px] text-neutral-500`}
                                    aria-hidden="true"
                                />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-neutral-600">
                                        {planItemName(clash.entry) ??
                                            KIND_META[clash.entry.kind].noun}
                                    </p>
                                    <p className="truncate text-[11px] text-neutral-500">
                                        Clashes with {clash.events.map((e) => e.title).join(', ')}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => onOverride(clash.entry._id, false)}
                                    className="shrink-0 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold text-neutral-500 transition-colors hover:border-neutral-300 hover:text-neutral-800"
                                >
                                    Warn again
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </Modal>
    )
}

/**
 * The slots a clashing item could move to, one button each. A blocked slot stays
 * on show but disabled, saying what's in the way — a slot missing entirely reads
 * as a bug, whereas "Afternoon · busy" reads as an answer. When nothing on the
 * day can take it, the row says so rather than offering an empty choice.
 */
function SlotChoices({
    slots,
    date,
    onPick,
}: {
    slots: SlotOption[]
    /** The day being resolved, for naming the events that block a slot. */
    date: string
    onPick: (part: FitnessPlanPart) => void
}) {
    if (slots.every((s) => s.blocked !== null)) {
        return (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
                <i className="fa-solid fa-ban text-[11px]" aria-hidden="true" />
                Nowhere free on this day
            </span>
        )
    }

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-neutral-500">Move to</span>
            {slots.map(({ part, blocked, events }) => (
                <button
                    key={part}
                    type="button"
                    disabled={blocked !== null}
                    onClick={() => onPick(part)}
                    title={
                        blocked === 'busy'
                            ? `${PART_META[part].label} — ${events
                                  .map((e) => `${e.title} (${eventWhenLabel(e, date)})`)
                                  .join(', ')}`
                            : blocked === 'full'
                              ? `${PART_META[part].label} — already holds two sessions`
                              : `Move to ${PART_META[part].label.toLowerCase()}`
                    }
                    className={[
                        'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors',
                        blocked === null
                            ? 'bg-amber-500 text-white hover:bg-amber-600'
                            : 'cursor-not-allowed border border-neutral-200 bg-white text-neutral-300',
                    ].join(' ')}
                >
                    <i className={`${PART_META[part].icon} text-[11px]`} aria-hidden="true" />
                    {PART_META[part].label}
                    {blocked && (
                        <span className="font-normal">
                            · {blocked === 'busy' ? 'busy' : 'full'}
                        </span>
                    )}
                </button>
            ))}
        </div>
    )
}

// ─── Overload modal ───────────────────────────────────────────────────────────

/**
 * Lists a day's overloaded slots: each slot asking for three or more hard sessions back to
 * back, with a one-press move of either session to the nearest slot of the day
 * that's free to take it.
 *
 * As with a calendar clash, the load can also simply be accepted — some days
 * three hard sessions in a row is the plan — and the warning goes quiet for that slot
 * until it's taken back, which the accepted list below keeps within reach.
 */
/** Why a slot was flagged, in a few words. */
function overloadReason(overload: DayOverload): string {
    return `${overload.entries.length} hard sessions`
}

function OverloadModal({
    date,
    overloads,
    dayEntries,
    events,
    limitFor,
    onMove,
    onOverride,
    onClose,
}: {
    date: string | null
    overloads: SlotOverload[]
    /** Every planned item on this day — used to gauge each slot's spare capacity. */
    dayEntries: FitnessPlanEntry[]
    /** The week's calendar events, so a session is never moved into a busy slot. */
    events: Event[]
    /** How many hard sessions flag each slot, so a move doesn't just shift the warning. */
    limitFor: SlotLimit
    onMove: (id: string, part: FitnessPlanPart) => void
    /** Accept a slot's load (or take that back) across every session sharing it. */
    onOverride: (ids: string[], ignoreOverload: boolean) => void
    onClose: () => void
}) {
    const live = overloads.filter((o) => !o.acknowledged)
    const accepted = overloads.filter((o) => o.acknowledged)

    return (
        <Modal
            open={date !== null}
            onClose={onClose}
            title="Overloaded slot"
            size="md"
            footer={
                <Button variant="ghost" onClick={onClose}>
                    Done
                </Button>
            }
        >
            {date && overloads.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-4 text-center">
                    <i
                        className="fa-solid fa-circle-check text-2xl text-emerald-500"
                        aria-hidden="true"
                    />
                    <p className="text-sm font-semibold text-neutral-700">Nicely spread out</p>
                    <p className="text-sm text-neutral-500">
                        No slot on{' '}
                        <span className="font-semibold text-neutral-700">
                            {shortDayLabel(date)}
                        </span>{' '}
                        doubles up on hard sessions.
                    </p>
                </div>
            )}
            {date && live.length > 0 && (
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-neutral-500">
                        On{' '}
                        <span className="font-semibold text-neutral-700">
                            {shortDayLabel(date)}
                        </span>{' '}
                        {live.length === 1 ? 'a slot holds' : 'slots hold'} more hard sessions than
                        it has room for. Move one to another slot to spread the load.
                    </p>
                    <ul className="flex flex-col gap-3">
                        {live.map((overload) => (
                            <li
                                key={overload.part}
                                className="rounded-xl border border-violet-200 bg-violet-50/50 p-3"
                            >
                                <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.06em] text-violet-500">
                                    <i
                                        className={`${PART_META[overload.part].icon} text-[11px]`}
                                        aria-hidden="true"
                                    />
                                    {PART_META[overload.part].label}
                                    <span className="ml-auto normal-case tracking-normal text-violet-600">
                                        {overloadReason(overload)}
                                    </span>
                                </div>
                                <div className="mt-2 flex flex-col gap-2 border-t border-violet-200/70 pt-2">
                                    {overload.entries.map((entry) => {
                                        const tone = toneOf(entry)
                                        const target = findFreeSlotAround(entry, dayEntries, events, limitFor)
                                        return (
                                            <div
                                                key={entry._id}
                                                className="flex items-center gap-2 text-sm"
                                            >
                                                <i
                                                    className={`${KIND_META[entry.kind].icon} shrink-0 text-xs ${tone.icon}`}
                                                    aria-hidden="true"
                                                />
                                                <span className="min-w-0 flex-1 truncate font-semibold text-neutral-800">
                                                    {planItemName(entry) ??
                                                        KIND_META[entry.kind].noun}
                                                </span>
                                                {target ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => onMove(entry._id, target)}
                                                        className="flex shrink-0 items-center gap-1.5 rounded-full bg-violet-500 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-violet-600"
                                                    >
                                                        <i
                                                            className="fa-solid fa-arrow-right-long text-[11px]"
                                                            aria-hidden="true"
                                                        />
                                                        Move to {PART_META[target].label}
                                                    </button>
                                                ) : (
                                                    <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-neutral-500">
                                                        <i
                                                            className="fa-solid fa-ban text-[11px]"
                                                            aria-hidden="true"
                                                        />
                                                        No free slot
                                                    </span>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                                <div className="mt-2 flex items-center border-t border-violet-200/70 pt-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onOverride(
                                                overload.entries.map((e) => e._id),
                                                true
                                            )
                                        }
                                        title="Keep these sessions in this slot and stop warning about the load"
                                        className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-violet-300 px-3 py-1 text-xs font-semibold text-violet-700 transition-colors hover:bg-violet-100"
                                    >
                                        <i
                                            className="fa-solid fa-bell-slash text-[11px]"
                                            aria-hidden="true"
                                        />
                                        Keep anyway
                                    </button>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {date && accepted.length > 0 && (
                <div className={`flex flex-col gap-2 ${live.length > 0 ? 'mt-5' : ''}`}>
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                        Accepted on this day
                    </p>
                    <ul className="flex flex-col gap-1.5">
                        {accepted.map((overload) => (
                            <li
                                key={overload.part}
                                className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2"
                            >
                                <i
                                    className={`${PART_META[overload.part].icon} shrink-0 text-xs text-neutral-500`}
                                    aria-hidden="true"
                                />
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-neutral-600">
                                        {PART_META[overload.part].label}
                                    </p>
                                    <p className="truncate text-xs text-neutral-500">
                                        {overload.entries
                                            .map((e) => planItemName(e) ?? KIND_META[e.kind].noun)
                                            .join(' + ')}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() =>
                                        onOverride(
                                            overload.entries.map((e) => e._id),
                                            false
                                        )
                                    }
                                    className="shrink-0 rounded-full border border-neutral-200 bg-white px-3 py-1 text-xs font-semibold text-neutral-500 transition-colors hover:border-neutral-300 hover:text-neutral-800"
                                >
                                    Warn again
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </Modal>
    )
}

// ─── Week hero ────────────────────────────────────────────────────────────────




// ─── Week view ────────────────────────────────────────────────────────────────


/**
 * The week in four numbers: sessions done against planned, strength volume
 * (from logged sets) against last week, conditioning minutes logged against
 * planned, and body weight as a 7-day average.
 */
function WeekTotals({
    entries,
    isDone,
    logs,
    weights,
    weekEnd,
    today,
    cols = 4,
    compact = false,
}: {
    cols?: 2 | 4
    /** Phones: notes dropped, figures only. */
    compact?: boolean
    entries: FitnessPlanEntry[]
    isDone: (entry: FitnessPlanEntry) => boolean
    logs: { workouts: WorkoutLog[]; conditioning: ConditioningLog[]; lastWeekVolume: number }
    weights: WeightLog[]
    weekEnd: string
    today: string
}) {
    const fmt = (n: number) => Math.round(n).toLocaleString('en-GB')
    const live = entries.filter((e) => !e.skipped || isDone(e))
    const done = entries.filter(isDone).length
    const skipped = entries.length - live.length
    const toCome = live.filter((e) => !isDone(e) && e.date >= today).length

    const volume = logs.workouts.reduce((sum, l) => sum + logVolume(l), 0)
    const vsLast = logs.lastWeekVolume
    const volumeSub =
        vsLast > 0
            ? `${Math.round((Math.abs(volume - vsLast) / vsLast) * 100)}% ${volume >= vsLast ? 'more' : 'less'} than last week`
            : volume > 0
              ? 'Nothing logged last week'
              : 'Logged sets count here'

    const condDone = logs.conditioning.reduce((sum, l) => sum + (l.duration || 0), 0)
    const condPlanned = live
        .filter((e) => e.kind === 'conditioning')
        .reduce((sum, e) => sum + (e.session?.duration ?? 0), 0)

    // Body weight: the average of the last 7 days' weigh-ins up to the week's end
    // (or today), against the 7 days before.
    const upTo = weekEnd < today ? weekEnd : today
    const avg = (from: number, to: number) => {
        const inWindow = weights.filter((w) => {
            const d = daysBetween(w.date, upTo)
            return d >= from && d <= to
        })
        return inWindow.length ? inWindow.reduce((s, w) => s + w.weight, 0) / inWindow.length : null
    }
    const thisAvg = avg(0, 6)
    const prevAvg = avg(7, 13)
    const weightSub =
        thisAvg !== null && prevAvg !== null
            ? `${Math.abs(thisAvg - prevAvg).toFixed(1)} kg ${thisAvg <= prevAvg ? 'down' : 'up'} on the previous 7 days`
            : thisAvg !== null
              ? '7-day average'
              : 'No weigh-ins this week'

    return (
        <section aria-label="This week">
            <FigureStrip
                cols={cols}
                figures={([
                    {
                        label: 'Sessions',
                        value: String(done),
                        unit: `of ${live.length}`,
                        pct: live.length ? (done / live.length) * 100 : 0,
                        color: '#6f57a0',
                        note:
                            [skipped > 0 ? `${skipped} skipped` : null, toCome > 0 ? `${toCome} to go` : null].filter(Boolean).join(' · ') ||
                            (live.length ? 'All done' : 'Nothing planned'),
                    },
                    {
                        label: 'Strength volume',
                        value: fmt(volume),
                        unit: 'kg',
                        pct: vsLast > 0 ? (volume / vsLast) * 100 : volume > 0 ? 100 : 0,
                        color: '#9a86c4',
                        note: volumeSub,
                    },
                    {
                        label: 'Conditioning',
                        value: fmt(condDone),
                        unit: `of ${fmt(condPlanned)} min`,
                        pct: condPlanned > 0 ? (condDone / condPlanned) * 100 : 0,
                        color: '#56698c',
                        note: condPlanned > 0 ? `${Math.round(Math.max(0, condPlanned - condDone))} min still planned` : 'None planned',
                    },
                    {
                        label: 'Body weight',
                        value: thisAvg !== null ? thisAvg.toFixed(1) : '—',
                        unit: thisAvg !== null ? 'kg' : undefined,
                        note: weightSub,
                    },
                ] as Figure[]).map((f) => (compact ? { ...f, note: undefined } : f))}
            />
        </section>
    )
}




/** The week's Garmin states by entry id, for each conditioning row to read. */
const GarminStatesContext = createContext<Record<string, GarminEntryState>>({})

/**
 * Whether a day is a work day: one of the work days in settings, with no leave,
 * bank holiday or Christmas break on the calendar that day.
 */
const WorkDayContext = createContext<(date: string) => boolean>(() => false)





/** Quick reasons offered when skipping a session. */
const SKIP_SUGGESTIONS = ['Injured', 'Ill', 'Tired', 'Too busy', 'Travelling', 'Weather']

/** How many library items the add drawer lays out at a time. */
const PICKER_PAGE_SIZE = 10

/**
 * Adding to a day — laid out like the Nutrition one. The slot and the type
 * (Strength / Conditioning) at the top, then search, the copied session to
 * paste, pinned workouts, and the library a page at a time (it grows into the
 * hundreds). Picking one adds it and closes.
 */
function AddDrawer({
    target,
    workouts,
    sessions,
    copied,
    onClose,
    onAdd,
    onPaste,
}: {
    target: { date: string; part: FitnessPlanPart } | null
    workouts: Workout[]
    sessions: ConditioningSession[]
    /** A session copied elsewhere, offered first so it can be pasted here. */
    copied: FitnessPlanEntry | null
    onClose: () => void
    onAdd: (date: string, kind: FitnessPlanKind, itemId: string, part: FitnessPlanPart, location: string | null) => Promise<void>
    onPaste: (date: string, part: FitnessPlanPart) => Promise<void>
}) {
    // The last target stays on show while the drawer slides shut.
    const [view, setView] = useState(target)
    const [part, setPart] = useState<FitnessPlanPart>('morning')
    const [kind, setKind] = useState<FitnessPlanKind>('workout')
    const locations = useFitnessLocations()
    // Null until picked: a new item starts on the last location used.
    const [pickedLocation, setPickedLocation] = useState<string | null>(null)
    const location = findLocation(locations, pickedLocation)?._id ?? startingLocation(locations)
    const [query, setQuery] = useState('')
    /** Only show workouts and sessions of this level; null shows every level. */
    const [level, setLevel] = useState<WorkoutLevel | null>(null)
    const [page, setPage] = useState(1)
    const [busy, setBusy] = useState(false)

    // Opened on a slot: start fresh from it.
    if (target && target !== view) {
        setView(target)
        setPart(target.part)
        setKind('workout')
        setPickedLocation(null)
        setQuery('')
        setLevel(null)
        setPage(1)
        setBusy(false)
    }

    async function run(fn: () => Promise<void>) {
        if (busy) return
        setBusy(true)
        try {
            await fn()
            onClose()
        } finally {
            setBusy(false)
        }
    }

    const q = query.trim().toLowerCase()
    const meta = KIND_META[kind]

    const workoutResults = useMemo(() => {
        const base = workouts.filter(
            (w) =>
                (!level || w.level === level) &&
                (!q ||
                    w.name.toLowerCase().includes(q) ||
                    (w.description ?? '').toLowerCase().includes(q))
        )
        return [...base].sort((a, b) => a.name.localeCompare(b.name))
    }, [workouts, q, level])

    const workoutDetail = (w: Workout) => {
        const mins = estimateWorkoutMinutes(w)
        return [
            `${w.main.length} ${w.main.length === 1 ? 'exercise' : 'exercises'}`,
            mins > 0 ? `~${mins} min` : '',
        ]
            .filter(Boolean)
            .join(' · ')
    }
    const sessionColor = (cat?: string) => (cat === 'Recovery' || cat === 'Mobility' ? '#8fa79a' : cat === 'HIIT' ? '#b58c93' : '#8c9bb5')

    const groups = useConditioningGroups()
    const sessionResults = useMemo(() => {
        const base = sessions.filter(
            (s) =>
                (!level || s.level === level) &&
                (!q ||
                    s.name.toLowerCase().includes(q) ||
                    (s.purpose ?? '').toLowerCase().includes(q) ||
                    s.category.toLowerCase().includes(q) ||
                    (findGroup(groups, s.group)?.name ?? '').toLowerCase().includes(q))
        )
        return [...base].sort((a, b) => a.name.localeCompare(b.name))
    }, [sessions, q, groups, level])

    // Searching looks through everything, grouped by category: strength
    // workouts first, then sessions under their own category (Running, Rugby…)
    // in the user's order, else their type.
    const searchGroups = useMemo(() => {
        if (!q) return []
        const out: { key: string; label: string; rows: { id: string; kind: FitnessPlanKind; title: string; detail: string; color: string; level?: WorkoutLevel | null }[] }[] = []
        if (workoutResults.length > 0)
            out.push({
                key: 'workout',
                label: KIND_META.workout.label,
                rows: workoutResults.map((w) => ({ id: w._id, kind: 'workout', title: w.name, detail: workoutDetail(w), color: '#a08cb5', level: w.level })),
            })
        const byGroup = new Map<string, typeof out[number]>()
        const order = (key: string) => {
            const i = groups.findIndex((g) => g._id === key)
            return i >= 0 ? i : groups.length + CONDITIONING_CATEGORIES.indexOf(key as ConditioningCategory)
        }
        for (const s of sessionResults) {
            const group = findGroup(groups, s.group)
            const key = group?._id ?? s.category
            if (!byGroup.has(key)) byGroup.set(key, { key, label: group?.name ?? s.category, rows: [] })
            byGroup.get(key)!.rows.push({
                id: s._id,
                kind: 'conditioning',
                title: s.name,
                detail: `${group ? `${s.category} · ` : ''}${minutesLabel(s.duration)}`,
                color: sessionColor(s.category),
                level: s.level,
            })
        }
        out.push(...[...byGroup.values()].sort((a, b) => order(a.key) - order(b.key)))
        return out
    }, [q, workoutResults, sessionResults, groups])

    // Workouts pinned to the planner (showInPlanner), offered first.
    const pinned = kind === 'workout' && !q ? workoutResults.filter((w) => w.showInPlanner) : []

    const total = kind === 'workout' ? workoutResults.length : sessionResults.length
    const pageCount = Math.max(1, Math.ceil(total / PICKER_PAGE_SIZE))
    const current = Math.min(page, pageCount)
    const from = (current - 1) * PICKER_PAGE_SIZE
    const to = from + PICKER_PAGE_SIZE

    const date = view?.date ?? todayKey()
    const add = (id: string) => run(() => onAdd(date, kind, id, part, location))

    const empty =
        kind === 'workout'
            ? workouts.length === 0
                ? 'No workouts yet — build some in Strength.'
                : level
                  ? `No ${LEVEL_LABELS[level].toLowerCase()} workouts.`
                  : 'No workouts found.'
            : sessions.length === 0
              ? 'No sessions yet — build some in Conditioning.'
              : level
                ? `No ${LEVEL_LABELS[level].toLowerCase()} sessions.`
                : 'No sessions found.'

    const longDay = view
        ? new Date(`${view.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })
        : ''
    const pickRow = (key: string, title: string, detail: string, color: string, onClick: () => void, level?: WorkoutLevel | null) => (
        <li key={key}>
            <button
                type="button"
                disabled={busy}
                onClick={onClick}
                className="grid min-h-[60px] w-full grid-cols-[5px_minmax(0,1fr)_auto_28px] items-center gap-3 bg-[#f4f4f4] pr-3.5 text-left hover:bg-[#ededed] disabled:opacity-50"
            >
                <span className="self-stretch" style={{ background: color }} aria-hidden="true" />
                <RowText title={title} meta={detail} />
                <LevelBadge level={level} compact />
                <span aria-hidden="true" className="text-[20px] leading-none">+</span>
            </button>
        </li>
    )

    return (
        <BottomSheet open={!!target} onClose={onClose} eyebrow="Add to" title={longDay}>
            {view && (
                <div className="flex flex-col gap-3">
                    <div role="group" aria-label="Part of day" className="grid grid-cols-3 gap-1">
                        {FITNESS_PLAN_PARTS.map((p) => (
                            <button
                                key={p}
                                type="button"
                                aria-pressed={part === p}
                                onClick={() => setPart(p)}
                                className={`h-11 ${part === p ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] hover:bg-[#ebebeb]'}`}
                            >
                                {PART_META[p].label}
                            </button>
                        ))}
                    </div>
                    <LocationPicker
                        value={location}
                        onChange={(id) => {
                            setPickedLocation(id)
                            rememberLocation(id)
                        }}
                    />
                    <Input
                        type="search"
                        aria-label={`Search ${meta.noun}s`}
                        placeholder="Search workouts and sessions"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value)
                            setPage(1)
                        }}
                    />
                    <div role="group" aria-label="Level" className="grid grid-cols-4 gap-1">
                        {([null, ...WORKOUT_LEVELS] as const).map((l) => (
                            <button
                                key={l ?? 'any'}
                                type="button"
                                aria-pressed={level === l}
                                onClick={() => {
                                    setLevel(l)
                                    setPage(1)
                                }}
                                className={`h-9 text-[13px] ${level === l ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] hover:bg-[#ebebeb]'}`}
                            >
                                {l ? LEVEL_LABELS[l] : 'Any level'}
                            </button>
                        ))}
                    </div>
                    {!q && <TextTabs
                        label="Kind"
                        size={15}
                        value={kind}
                        options={FITNESS_PLAN_KINDS.map((k) => ({ value: k, label: KIND_META[k].label }))}
                        onChange={(k) => {
                            setKind(k)
                            setPage(1)
                        }}
                    />}

                    {copied && !q && (
                        <ul className="flex flex-col gap-1">
                            {pickRow('paste', `Paste ${planItemName(copied) ?? 'session'}`, 'The session you copied', hexOf(copied), () => void run(() => onPaste(date, part)))}
                        </ul>
                    )}

                    {pinned.length > 0 && (
                        <section className="flex flex-col gap-1">
                            <p className="label-caps mb-1 text-[10px] text-neutral-600">Pinned</p>
                            <ul className="flex flex-col gap-1">
                                {pinned.map((w) => pickRow(w._id, w.name, workoutDetail(w), '#a08cb5', () => void add(w._id), w.level))}
                            </ul>
                        </section>
                    )}

                    {q && searchGroups.length === 0 && (
                        <p className="bg-[#f7f7f7] px-4 py-4 text-neutral-600">
                            {level ? `Nothing ${LEVEL_LABELS[level].toLowerCase()} found.` : 'Nothing found.'}
                        </p>
                    )}
                    {searchGroups.map((g) => (
                        <section key={g.key} className="flex flex-col gap-1">
                            <p className="label-caps mb-1 text-[10px] text-neutral-600">
                                {g.label} · {g.rows.length}
                            </p>
                            <ul className="flex flex-col gap-1">
                                {g.rows.map((r) => pickRow(r.id, r.title, r.detail, r.color, () => void run(() => onAdd(date, r.kind, r.id, part, location)), r.level))}
                            </ul>
                        </section>
                    ))}

                    {!q && <section className="flex flex-col gap-1">
                        <p className="label-caps mb-1 text-[10px] text-neutral-600">
                            {kind === 'workout' ? 'All workouts' : 'All sessions'}
                        </p>
                        {total === 0 ? (
                            <p className="bg-[#f7f7f7] px-4 py-4 text-neutral-600">{empty}</p>
                        ) : (
                            <ul className="flex flex-col gap-1">
                                {kind === 'workout'
                                    ? workoutResults.slice(from, to).map((w) => pickRow(w._id, w.name, workoutDetail(w), '#a08cb5', () => void add(w._id), w.level))
                                    : sessionResults
                                          .slice(from, to)
                                          .map((s) => pickRow(s._id, s.name, `${s.category} · ${minutesLabel(s.duration)}`, sessionColor(s.category), () => void add(s._id), s.level))}
                            </ul>
                        )}
                        {pageCount > 1 && (
                            <div className="mt-2">
                                <Pagination page={current} pageCount={pageCount} onChange={setPage} />
                            </div>
                        )}
                    </section>}
                </div>
            )}
        </BottomSheet>
    )
}

// ─── Planned item detail drawer ────────────────────────────────────────────────

/**
 * A planned item opened from its row: the full details of whichever library it
 * came from — a workout's exercises, or a conditioning session's parts — and
 * what can be done with it (start, mark done, skip, copy, remove). All detail
 * data rides along on the populated plan entry; only a workout's exercise
 * *names* need the exercises library (via `exercisesById`).
 */
function PlannedDetailDrawer({
    entry,
    loads,
    exercisesById,
    done,
    doneLogId,
    onClose,
    onMarkDone,
    onUnlog,
    onSkip,
    onLocation,
    onCopy,
    onRemove,
    onLogWeights,
    onStartSession,
    onGarminSent,
    onRunLinked,
    onMove,
}: {
    /** Open the move sheet for it. */
    onMove: (entry: FitnessPlanEntry) => void
    entry: FitnessPlanEntry | null
    /** The training plan's loads for the entry's day, by exercise id. */
    loads?: ReadonlyMap<string, PlanLoad>
    exercisesById: Map<string, Exercise>
    /** Whether this item already has a completion log on its day. */
    done: boolean
    /** The id of the log that completed it, when the tick can be undone. */
    doneLogId: string | null
    onClose: () => void
    /** Log the item as it stands, dated to its day, so its row ticks. */
    onMarkDone: (entry: FitnessPlanEntry) => Promise<void>
    /** Delete the completion log behind a ticked item, so it counts as not done. */
    onUnlog: (entry: FitnessPlanEntry) => Promise<void>
    /** Skip the item (with an optional reason), or put a skipped one back on. */
    onSkip: (entry: FitnessPlanEntry, skipped: boolean, reason?: string) => Promise<void>
    /** Set where it's done — with `upcoming`, for every later one too. */
    onLocation: (entry: FitnessPlanEntry, location: string, upcoming?: boolean) => Promise<void>
    /** Copy it, to paste into another slot or day. */
    onCopy: (entry: FitnessPlanEntry) => void
    /** Take it off the plan. Any log it wrote stays in the history. */
    onRemove: (id: string) => void
    /** Open the per-set weight logger for a planned workout, dated to its day. */
    onLogWeights: (workout: Workout, date: string, log?: WorkoutLog) => void
    /** Open the session logger for a planned conditioning session — fresh, or
     *  picking its log back up. */
    onStartSession: (entry: FitnessPlanEntry, logId: string | null, notes?: string, rpe?: number) => void
    /** A conditioning session went to Garmin, so its row can say so. */
    onGarminSent: (entryId: string, state: GarminState) => void
    /** A finished run from Garmin was linked, writing or attaching this log. */
    onRunLinked: (entry: FitnessPlanEntry, logId: string) => void
}) {
    // Retain the last entry while the drawer animates closed.
    const [view, setView] = useState<FitnessPlanEntry | null>(entry)
    useEffect(() => {
        if (entry) setView(entry)
    }, [entry])

    const [logging, setLogging] = useState(false)
    // An undo of "Mark as done" awaiting confirmation — it deletes the log.
    const [confirmUndo, setConfirmUndo] = useState(false)
    // The skip form: open while a reason is being written, closed on each new item.
    const [skipping, setSkipping] = useState(false)
    const [skipReason, setSkipReason] = useState('')
    const [skipFor, setSkipFor] = useState<string | null>(null)
    if (entry && entry._id !== skipFor) {
        setSkipFor(entry._id)
        setSkipping(false)
        setSkipReason('')
    }

    const e = view
    const title = e ? (planItemName(e) ?? KIND_META[e.kind].label) : 'Details'
    const isSession = !!e && e.kind === 'conditioning' && !!e.session
    // Sub-list steps ticked off on this device, whatever the kind.
    const steps = useStepTicks(stepTicksKey(e))
    // The last time this workout was done before its planned day: the weights
    // on each line and the "last done" note under the title.
    const lastLog = useLastWorkoutLog(e?.kind === 'workout' ? e.workout?._id : null, e?.date)

    // A done item reads as its log — the same read-out its category's log opens —
    // rather than the plan. Fetched fresh on each open so edits made in the
    // logger show; marking it not done drops back to the plan view.
    // `done` drops to false as the drawer closes, so the log id is retained
    // while it slides shut, like the entry is.
    const [logId, setLogId] = useState<string | null>(null)
    const nextLogId = entry ? (done ? doneLogId : null) : logId
    if (nextLogId !== logId) setLogId(nextLogId)
    const logKind = e?.kind
    const [doneLog, setDoneLog] = useState<
        { kind: 'workout'; log: WorkoutLog } | { kind: 'conditioning'; log: ConditioningLog } | null
    >(null)
    useEffect(() => {
        if (!entry || !logId) return
        let live = true
        const load =
            logKind === 'workout'
                ? listWorkoutLogs().then((logs) => {
                      const log = logs.find((l) => l._id === logId)
                      return log ? { kind: 'workout' as const, log } : null
                  })
                : logKind === 'conditioning'
                  ? listConditioningLogs().then((logs) => {
                        const log = logs.find((l) => l._id === logId)
                        return log ? { kind: 'conditioning' as const, log } : null
                    })
                  : Promise.resolve(null)
        load.then((found) => {
            if (live) setDoneLog(found)
        }).catch(() => {})
        return () => {
            live = false
        }
    }, [entry, logId, logKind])
    const showLog = !!logId && doneLog?.log._id === logId
    const loadingLog = !!logId && !showLog

    // Any planned item can be logged straight from the planner — "Mark as done"
    // snapshots the library item into a completed record dated to the planned day,
    // mirroring the Done buttons in each category's log.
    const skipped = !!e && !done && e.skipped === true
    const canMarkDone =
        !!e &&
        !done &&
        !skipped &&
        ((e.kind === 'workout' && !!e.workout) || (e.kind === 'conditioning' && !!e.session))

    async function markDone() {
        if (!e) return
        setLogging(true)
        try {
            await onMarkDone(e)
            onClose()
        } catch {
            // The planner has already said it failed.
        } finally {
            setLogging(false)
        }
    }

    async function confirmSkip() {
        if (!e) return
        setLogging(true)
        try {
            await onSkip(e, true, skipReason)
            setSkipping(false)
            setSkipReason('')
        } catch {
            // The planner has already said it failed; keep the form open to retry.
        } finally {
            setLogging(false)
        }
    }

    async function unskip() {
        if (!e) return
        setLogging(true)
        try {
            await onSkip(e, false)
        } catch {
            // Reported by the planner.
        } finally {
            setLogging(false)
        }
    }

    // The other direction: a tick put on by mistake — an item marked done that
    // wasn't, or a future day tapped early — is undone by deleting the log it
    // wrote, which is what the tick is read from in the first place. The drawer
    // stays open on the plan view, ready to start again.
    async function undoDone() {
        if (!e || !doneLogId) return
        setLogging(true)
        try {
            await onUnlog(e)
            // The planner forgot the device's ticks; forget the ones on show too.
            steps.reset()
        } catch {
            // Reported by the planner.
        } finally {
            setLogging(false)
        }
    }

    return (
        <>
            <Drawer
                open={!!entry}
                onClose={onClose}
                size="3xl"
                title={title}
                eyebrow={
                    e
                        ? [
                              KIND_META[e.kind].label,
                              e.kind === 'workout' && e.workout ? `${e.workout.main.length} exercises` : null,
                              entryMinutes(e) ? `${entryMinutes(e)} min` : null,
                          ]
                              .filter(Boolean)
                              .join(' · ')
                        : undefined
                }
                footer={
                    skipping ? (
                        <div className="flex w-full items-center justify-end gap-3">
                            <Button
                                variant="ghost"
                                onClick={() => setSkipping(false)}
                                disabled={logging}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="danger"
                                icon="fa-solid fa-ban"
                                onClick={confirmSkip}
                                disabled={logging}
                            >
                                {logging ? 'Saving…' : 'Skip session'}
                            </Button>
                        </div>
                    ) : (
                        e && (
                            // One main action on the right, one beside it, the rest
                            // behind More — so it stays on one row at phone width.
                            <div className="flex w-full items-center gap-2">
                                <DropdownMenu
                                    align="left"
                                    className="shrink-0"
                                    items={[
                                        ...(done && doneLogId
                                            ? [
                                                  {
                                                      label: 'Mark as not done',
                                                      icon: 'fa-solid fa-rotate-left',
                                                      onClick: () => setConfirmUndo(true),
                                                  },
                                              ]
                                            : []),
                                        ...(!done ? [{ label: 'Move…', icon: 'fa-solid fa-arrows-up-down-left-right', onClick: () => onMove(e) }] : []),
                                        { label: 'Copy', icon: 'fa-solid fa-copy', onClick: () => onCopy(e) },
                                        ...(canMarkDone
                                            ? [
                                                  {
                                                      label: 'Skip',
                                                      icon: 'fa-solid fa-ban',
                                                      onClick: () => {
                                                          setSkipReason('')
                                                          setSkipping(true)
                                                      },
                                                  },
                                              ]
                                            : []),
                                        'divider' as const,
                                        {
                                            label: 'Remove from plan',
                                            icon: 'fa-solid fa-trash-can',
                                            danger: true,
                                            onClick: () => onRemove(e._id),
                                        },
                                    ]}
                                    trigger={
                                        <button
                                            type="button"
                                            aria-label="More actions"
                                            disabled={logging}
                                            className="grid h-[52px] w-12 place-items-center bg-[#ededed] text-neutral-900 transition-colors hover:bg-[#e2e2e2] disabled:opacity-50 sm:h-11 sm:w-11"
                                        >
                                            <LineIcon name="more" className="h-4 w-4" />
                                        </button>
                                    }
                                />
                                <div className="flex min-w-0 flex-1 items-center justify-end gap-2 max-sm:[&>button]:h-[52px] max-sm:[&>button]:flex-1 max-sm:[&>button:last-child]:flex-[2]">
                                    {skipped && (
                                        <Button
                                            variant="secondary"
                                            icon="fa-solid fa-rotate-left"
                                            onClick={unskip}
                                            disabled={logging}
                                        >
                                            {logging ? 'Saving…' : 'Unskip'}
                                        </Button>
                                    )}
                                    {canMarkDone && (
                                        <Button variant="secondary" onClick={markDone} disabled={logging} className="sm:mr-auto">
                                            {logging ? 'Logging…' : (
                                                <>
                                                    Log past<span className="hidden sm:inline">&nbsp;session</span>
                                                </>
                                            )}
                                        </Button>
                                    )}
                                    {!skipped && (e.kind === 'workout' ? !!e.workout : isSession) && (
                                        <Button
                                            variant={done ? 'secondary' : 'primary'}
                                            className="sm:grow-0"
                                            disabled={logging || (done && loadingLog)}
                                            onClick={() => {
                                                if (e.kind === 'workout') {
                                                    if (e.workout)
                                                        onLogWeights(
                                                            e.workout,
                                                            e.date,
                                                            done && doneLog?.kind === 'workout'
                                                                ? doneLog.log
                                                                : undefined
                                                        )
                                                    return
                                                }
                                                onStartSession(
                                                    e,
                                                    done ? doneLogId : null,
                                                    doneLog?.kind === 'conditioning'
                                                        ? doneLog.log.notes
                                                        : undefined,
                                                    doneLog?.kind === 'conditioning'
                                                        ? doneLog.log.rpe
                                                        : undefined
                                                )
                                            }}
                                        >
                                            {done ? (e.kind === 'workout' ? 'Edit log' : 'Open log') : 'Start session'}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )
                    )
                }
            >
                {e && (
                    <div className="flex flex-col gap-6">
                        <PlannedMeta entry={e} done={done} lastDone={lastLog?.date ?? null} />
                        <PlannedLocation key={e._id} entry={e} onChange={onLocation} />
                        {skipping && (
                            <div className="flex flex-col gap-3 bg-[#f7f7f7] p-4">
                                <Textarea
                                    label="Why are you skipping it?"
                                    hint="Optional — it shows on the plan beside the no-entry sign."
                                    rows={2}
                                    maxLength={280}
                                    autoFocus
                                    value={skipReason}
                                    onChange={(ev) => setSkipReason(ev.target.value)}
                                    placeholder="e.g. Sore hamstring, rest instead"
                                />
                                <div className="flex flex-wrap gap-2">
                                    {SKIP_SUGGESTIONS.map((r) => (
                                        <button
                                            key={r}
                                            type="button"
                                            onClick={() => setSkipReason(r)}
                                            className={`h-9 px-3 text-[13px] transition-colors ${
                                                skipReason === r ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700 hover:text-neutral-900'
                                            }`}
                                        >
                                            {r}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {skipped && !skipping && (
                            // The meta line's badge already says Skipped; this is the why.
                            <p className="whitespace-pre-line bg-[#f7f7f7] px-4 py-3 text-neutral-600">
                                {e.skipReason || 'No reason given.'}
                            </p>
                        )}
                        {isSession && !done && !skipped && (
                            // Getting ready: the watch, the route, and the run once
                            // it's synced — one list, one row each.
                            <div className="flex flex-col gap-1 [&>*]:bg-[#f7f7f7]">
                                <GarminRunPanel entry={e} done={done} onLinked={(logId) => onRunLinked(e, logId)} />
                                <GarminSendPanel entryId={e._id} onSent={onGarminSent} />
                                <RouteCard entry={e} />
                            </div>
                        )}
                        {showLog && doneLog ? (
                            doneLog.kind === 'workout' ? (
                                <WorkoutLogSummary log={doneLog.log} showDate={false} />
                            ) : (
                                <ConditioningLogSummary
                                    log={doneLog.log}
                                    session={e.session ?? null}
                                    showDate={false}
                                />
                            )
                        ) : loadingLog ? (
                            <div className="grid place-items-center py-16">
                                <Spinner />
                            </div>
                        ) : e.kind === 'workout' && e.workout ? (
                            <WorkoutDetail
                                workout={e.workout}
                                exercisesById={exercisesById}
                                packKey={e._id}
                                stepTicks={steps.ticks}
                                onToggleStep={steps.toggle}
                                lastLog={lastLog}
                                loads={loads}
                            />
                        ) : e.kind === 'conditioning' && e.session ? (
                            <ConditioningSessionDetail session={e.session} overview stats={false} />
                        ) : null}
                        {isSession && done && (
                            <GarminRunPanel
                                entry={e}
                                done={done}
                                framed
                                onLinked={(logId) => onRunLinked(e, logId)}
                            />
                        )}
                    </div>
                )}
            </Drawer>

            <UndoDoneConfirm
                entry={confirmUndo ? e : null}
                onConfirm={() => void undoDone()}
                onClose={() => setConfirmUndo(false)}
            />
        </>
    )
}

/**
 * Where the step ticks of a planned item are kept on the device. A workout's
 * are keyed by workout and day rather than plan entry, so the strength logger
 * (which only knows the workout and the day) picks up the same ticks.
 */
function stepTicksKey(entry: FitnessPlanEntry | null): string | null {
    if (!entry) return null
    if (entry.kind === 'workout' && entry.workout)
        return workoutStepsKey(entry.workout._id, entry.date)
    return `entry:${entry._id}`
}

/**
 * The one line under the title: what it is (the session's type and length, or
 * Strength), its day and slot, and a badge when it's done or skipped. It stands
 * in for the stat tiles, so each fact shows once.
 */
function PlannedMeta({ entry, done, lastDone }: { entry: FitnessPlanEntry; done: boolean; lastDone?: string | null }) {
    const group = useEntryGroup(entry)
    const what =
        entry.kind === 'conditioning' && entry.session
            ? [sessionKind(entry, group), minutesLabel(entry.session.duration)].join(' · ') + '. '
            : ''
    const day = relativeDay(entry.date)
    const part = PART_META[entry.part].label.toLowerCase()
    const when =
        day === 'today' ? (entry.part === 'evening' ? 'tonight' : `this ${part}`) : `${day} ${part}`
    const ago = lastDone ? daysBetween(lastDone, todayKey()) : null
    return (
        <div className="-mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="min-w-0 flex-1 text-neutral-600">
                {what}
                {done ? 'Done' : entry.skipped ? 'Was planned' : 'Planned'} for {when}.
                {ago !== null && ago >= 0 && ` Last done ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`}.`}
            </p>
            {done ? <Tag tone="done">Done</Tag> : entry.skipped && <Tag tone="grey">Skipped</Tag>}
        </div>
    )
}


/** Where a planned item is done, and a way to use that for every later one. */
function PlannedLocation({
    entry,
    onChange,
}: {
    entry: FitnessPlanEntry
    onChange: (entry: FitnessPlanEntry, location: string, upcoming?: boolean) => Promise<void>
}) {
    const location = findLocation(useFitnessLocations(), entry.location)
    return (
        <section aria-label="Location" className="flex flex-col gap-2">
            <p className="label-caps hidden text-[10px] text-neutral-600 sm:block">Location</p>
            <LocationPicker value={entry.location} onChange={(id) => void onChange(entry, id)}>
                {location && (
                    <button
                        type="button"
                        onClick={() => void onChange(entry, location._id, true)}
                        className="self-start py-1 text-left text-[13px] text-neutral-600 underline underline-offset-2 hover:text-neutral-900"
                    >
                        Use {location.name} for every later “{planItemName(entry) ?? 'session'}” too
                    </button>
                )}
            </LocationPicker>
        </section>
    )
}

/** "today", "tomorrow", "yesterday", or "Thu 10 Dec". */
function relativeDay(date: string): string {
    const d = daysBetween(todayKey(), date)
    if (d === 0) return 'today'
    if (d === 1) return 'tomorrow'
    if (d === -1) return 'yesterday'
    return shortDayLabel(date)
}

// ─── Flag editor drawer ─────────────────────────────────────────────────────────

/**
 * The editor for a day or week flag: pick a colour, give it a short label (with
 * quick suggestions), and save. Editing an existing flag also offers Remove.
 * `target` decides the scope + date; the drawer keeps its content while closing.
 */
function FlagEditorDrawer({
    target,
    note,
    onClose,
    onSave,
    onRemove,
}: {
    target: { scope: FitnessNoteScope; date: string } | null
    note: FitnessPlanNote | null
    onClose: () => void
    onSave: (
        scope: FitnessNoteScope,
        date: string,
        color: FitnessFlagColor,
        label: string
    ) => Promise<void>
    onRemove: (id: string) => void
}) {
    // Retain the last target so the drawer keeps its content while sliding shut.
    const [view, setView] = useState(target)
    const [color, setColor] = useState<FitnessFlagColor>(DEFAULT_FLAG_COLOR)
    const [label, setLabel] = useState('')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        if (target) {
            setView(target)
            setColor(note?.color ?? DEFAULT_FLAG_COLOR)
            setLabel(note?.label ?? '')
        }
    }, [target, note])

    const scope = view?.scope ?? 'day'
    const title = scope === 'week' ? 'Flag week' : 'Flag day'
    const badge = view
        ? scope === 'week'
            ? formatWeekRange(view.date, addDays(view.date, 6))
            : shortDayLabel(view.date)
        : undefined

    async function handleSave() {
        if (!view) return
        setSaving(true)
        try {
            await onSave(view.scope, view.date, color, label.trim())
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            size="2xl"
            open={!!target}
            onClose={onClose}
            title={title}
            badge={badge}
            footer={
                <div className="flex w-full items-center justify-between">
                    {note ? (
                        <Button
                            variant="ghost"
                            icon="fa-solid fa-trash"
                            onClick={() => onRemove(note._id)}
                            className="text-red-600 hover:bg-red-50"
                        >
                            Remove
                        </Button>
                    ) : (
                        <span />
                    )}
                    <div className="flex items-center gap-2">
                        <Button variant="ghost" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button variant="primary" onClick={handleSave} disabled={saving}>
                            {note ? 'Save' : 'Add flag'}
                        </Button>
                    </div>
                </div>
            }
        >
            <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                        Colour
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {FITNESS_FLAG_COLORS.map((c) => {
                            const active = c === color
                            return (
                                <button
                                    key={c}
                                    type="button"
                                    aria-label={FLAG_TONE[c].name}
                                    title={FLAG_TONE[c].name}
                                    onClick={() => setColor(c)}
                                    className={`grid h-8 w-8 place-items-center rounded-full ${FLAG_TONE[c].dot} transition-transform hover:scale-105 ${
                                        active
                                            ? 'ring-2 ring-neutral-900 ring-offset-2'
                                            : 'ring-1 ring-inset ring-neutral-900/10'
                                    }`}
                                >
                                    {active && (
                                        <i
                                            className="fa-solid fa-check text-[11px] text-white"
                                            aria-hidden="true"
                                        />
                                    )}
                                </button>
                            )
                        })}
                    </div>
                </div>

                <div className="flex flex-col gap-2">
                    <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                        Label
                    </p>
                    <Input
                        placeholder={scope === 'week' ? 'e.g. Deload week' : 'e.g. Key session'}
                        value={label}
                        maxLength={80}
                        onChange={(e) => setLabel(e.target.value)}
                    />
                    <div className="flex flex-wrap gap-1.5">
                        {FLAG_SUGGESTIONS[scope].map((s) => (
                            <button
                                key={s}
                                type="button"
                                onClick={() => setLabel(s)}
                                className="rounded-full border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-50"
                            >
                                {s}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </Drawer>
    )
}

// ─── AdminLife 3: the week as a grid ──────────────────────────────────────────

/** Minutes a planned item takes, for the day headers and the chart. */
function entryMinutes(entry: FitnessPlanEntry): number {
    if (entry.kind === 'workout' && entry.workout) return entry.workout.duration || estimateWorkoutMinutes(entry.workout) || 0
    if (entry.kind === 'conditioning' && entry.session) return entry.session.duration || 0
    return 0
}


/** Problems with the week, each with a way to sort it, above the grid. */
function ToSort({
    clashesByDate,
    overloadsByDate,
    onShowClashes,
    onShowOverloads,
    onIgnoreClash,
    onAcceptOverload,
}: {
    clashesByDate: Map<string, Clash[]>
    overloadsByDate: Map<string, SlotOverload[]>
    onShowClashes: (date: string) => void
    onShowOverloads: (date: string) => void
    /** Accept a clash where it stands, silencing it without opening the dialog. */
    onIgnoreClash: (id: string) => void
    /** Accept a slot's load where it stands, across every session sharing it. */
    onAcceptOverload: (ids: string[]) => void
}) {
    const items: { key: string; text: string; onSort: () => void; onIgnore?: () => void }[] = []
    for (const [date, list] of [...clashesByDate].sort(([a], [b]) => a.localeCompare(b)))
        for (const c of list.filter((c) => !c.acknowledged))
            items.push({
                key: `c-${c.entry._id}`,
                text: `${planItemName(c.entry) ?? KIND_META[c.entry.kind].noun} on ${shortDayLabel(date)} ${PART_META[partOf(c.entry)].label.toLowerCase()} clashes with ${c.events.map((e) => e.title).join(', ')}.`,
                onSort: () => onShowClashes(date),
                onIgnore: () => onIgnoreClash(c.entry._id),
            })
    for (const [date, list] of [...overloadsByDate].sort(([a], [b]) => a.localeCompare(b)))
        for (const o of list.filter((o) => !o.acknowledged))
            items.push({
                key: `o-${date}-${o.part}`,
                text: `${o.entries.length} hard sessions share ${shortDayLabel(date)} ${PART_META[o.part].label.toLowerCase()}: ${o.entries.map((e) => planItemName(e) ?? KIND_META[e.kind].noun).join(' and ')}.`,
                onSort: () => onShowOverloads(date),
                onIgnore: () => onAcceptOverload(o.entries.map((e) => e._id)),
            })
    if (items.length === 0) return null
    return (
        <section aria-label="To sort" className="border-b border-hairline border-t border-t-neutral-900">
            {items.map((it, i) => (
                <div
                    key={it.key}
                    className={`grid grid-cols-1 items-center gap-x-4 gap-y-2 py-3 sm:min-h-[52px] sm:grid-cols-[120px_minmax(0,1fr)_auto] ${
 i > 0 ? 'border-t border-hairline' : ''
 }`}
                >
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em]">
                        {i === 0 ? `${items.length} to sort` : ''}
                    </span>
                    <span>{it.text}</span>
                    <span className="flex gap-2 whitespace-nowrap">
                        {it.onIgnore && (
                            <BarButton
                                onClick={it.onIgnore}
                                className="!h-9 !px-3"
                            >
                                Ignore
                            </BarButton>
                        )}
                        <BarButton solid onClick={it.onSort} className="!h-9 !px-3">
                            Sort it
                        </BarButton>
                    </span>
                </div>
            ))}
        </section>
    )
}




// ─── AdminLife 3.0: the week as day panels, the phone's day strip ─────────────

/** An entry's area colour for bars and card edges: strength purple, conditioning by its type. */
function hexOf(entry: FitnessPlanEntry): string {
    if (entry.kind === 'workout') return '#a08cb5'
    const c = entry.session?.category
    if (c === 'Recovery' || c === 'Mobility') return '#8fa79a'
    if (c === 'HIIT') return '#b58c93'
    return '#8c9bb5'
}

/** "85 min", "1 h 30 min". */
function minsLabel(m: number): string {
    if (m < 60) return `${m} min`
    const h = Math.floor(m / 60)
    const r = m % 60
    return r ? `${h} h ${r} min` : `${h} h`
}

/** Day order: morning, afternoon, evening, then each slot's own order. */
function dayOrder(a: FitnessPlanEntry, b: FitnessPlanEntry): number {
    const pa = FITNESS_PLAN_PARTS.indexOf(partOf(a))
    const pb = FITNESS_PLAN_PARTS.indexOf(partOf(b))
    return pa !== pb ? pa - pb : a.order - b.order
}

/** The load bar's parts for a day: each live session's minutes against two hours. */
function loadParts(dayEntries: FitnessPlanEntry[], isDone: (e: FitnessPlanEntry) => boolean) {
    return dayEntries
        .filter((e) => !(e.skipped && !isDone(e)))
        .sort(dayOrder)
        .map((e) => ({ pct: (entryMinutes(e) / 120) * 100, color: hexOf(e) }))
}

function liveMinutes(dayEntries: FitnessPlanEntry[], isDone: (e: FitnessPlanEntry) => boolean): number {
    return dayEntries.filter((e) => !(e.skipped && !isDone(e))).reduce((s, e) => s + entryMinutes(e), 0)
}

/** The page head: the week's flag, how much is done, and its actions. The week itself is in the bar above. */
function PlannerHead({
    weekNote,
    menu,
    onAdd,
    onIdeas,
    onEditFlag,
}: {
    weekNote: FitnessPlanNote | null
    menu: MenuEntry[]
    onAdd: () => void
    onIdeas?: () => void
    onEditFlag: () => void
}) {
    const flag = weekNote && (
        <button type="button" onClick={onEditFlag} className="inline-flex items-center gap-2 hover:text-neutral-900">
            <span className={`h-2.5 w-2.5 ${FLAG_TONE[weekNote.color].dot}`} aria-hidden="true" />
            {weekNote.label || 'Flagged week'}
        </button>
    )
    return (
        <div>
            <div className="flex items-center justify-between gap-3 sm:block">
                <PageHero
                    className="min-w-0"
                    eyebrow={flag ?? 'Training'}
                    title="Planner"
                    actions={
                        <>
                            {onIdeas && <BarButton onClick={onIdeas}>Coach’s ideas</BarButton>}
                            <HeroMenu items={menu} />
                            <BarButton solid onClick={onAdd}>
                                <span aria-hidden="true" className="text-[15px] leading-none">+</span> Add session
                            </BarButton>
                        </>
                    }
                />
                {/* Phones: the hero's buttons are hidden, so these go beside the title. */}
                <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
                    {onIdeas && <BarButton onClick={onIdeas}>Coach’s ideas</BarButton>}
                    <HeroMenu items={menu} />
                </div>
            </div>
            {/* Phones hide the line over the title, so the week's flag goes under it. */}
            {flag && <p className="mt-1 flex min-h-10 items-center text-[14px] text-neutral-600 sm:hidden">{flag}</p>}
        </div>
    )
}

/** The next session in black: on today, the first one not yet done. */
function NextSession({
    entry,
    label,
    onOpen,
    onTick,
    onMove,
}: {
    entry: FitnessPlanEntry
    label?: string
    onOpen: (e: FitnessPlanEntry) => void
    onTick: (e: FitnessPlanEntry) => void
    onMove: (e: FitnessPlanEntry) => void
}) {
    const group = useEntryGroup(entry)
    const location = findLocation(useFitnessLocations(), entry.location)
    const mins = entryMinutes(entry)
    const what =
        entry.kind === 'workout' && entry.workout
            ? `${entry.workout.main.length} exercises`
            : entry.kind === 'conditioning'
              ? sessionKind(entry, group)
              : ''
    return (
        <NextBlock
            label={label ?? `Next · ${PART_META[partOf(entry)].label}`}
            meta={[KIND_META[entry.kind].label, mins ? `${mins} min` : null, location?.name].filter(Boolean).join(' · ')}
            title={planItemName(entry) ?? KIND_META[entry.kind].noun}
            body={what || undefined}
            actions={
                <>
                    <NextAction primary onClick={() => onOpen(entry)}>
                        Start <span aria-hidden="true">→</span>
                    </NextAction>
                    <NextAction onClick={() => onMove(entry)}>Move</NextAction>
                    <span className="hidden sm:block">
                        <NextAction onClick={() => onTick(entry)}>Mark done</NextAction>
                    </span>
                </>
            }
        />
    )
}

/** One session card inside a day panel. */
function SessionCard({
    entry,
    done,
    flag,
    flagNote,
    dragProps,
    settled = false,
    onOpen,
    onTick,
    onContextMenu,
}: {
    entry: FitnessPlanEntry
    done: boolean
    flag: string | null
    flagNote?: string
    /** From usePlanDrag's itemProps: makes the card a drag handle. */
    dragProps?: ReturnType<ReturnType<typeof usePlanDrag>['itemProps']>
    /** Just dropped here — a brief outline. */
    settled?: boolean
    onOpen: () => void
    onTick: () => void
    onContextMenu: (ev: MouseEvent) => void
}) {
    const name = planItemName(entry) ?? KIND_META[entry.kind].noun
    const skipped = !done && entry.skipped === true
    const mins = entryMinutes(entry)
    return (
        <div
            {...dragProps}
            onContextMenu={onContextMenu}
            className={`relative bg-white ${dragProps && !dragProps['data-drag-locked'] ? 'cursor-grab' : ''} ${settled ? 'plan-drop-settle' : ''} ${skipped || done ? 'text-neutral-600' : ''}`}
            style={{ boxShadow: `inset 3px 0 0 ${skipped ? '#dce3de' : hexOf(entry)}` }}
        >
            <button
                type="button"
                onClick={onOpen}
                title={skipped && entry.skipReason ? `Skipped — ${entry.skipReason}` : flagNote ? `${name} — ${flagNote}` : name}
                className="flex w-full flex-col py-2.5 pl-3 pr-2.5 text-left"
            >
                <span className="flex justify-between gap-1.5 text-[12px] text-neutral-600">
                    <span className="font-medium text-neutral-900">{PART_META[partOf(entry)].label}</span>
                    <span>{mins > 0 ? `${mins} min` : ''}</span>
                </span>
                <span className={`mt-1 truncate pr-5 font-medium leading-[1.25] ${skipped || done ? 'line-through decoration-neutral-400' : ''}`}>{name}</span>
                {skipped && <span className="mt-1 text-[11px] font-medium uppercase tracking-[0.1em]">Skipped</span>}
                {/* Clear of the tick box, bottom right. */}
                <span className="mt-2 flex max-w-full flex-wrap items-center gap-1.5 pr-6 empty:hidden">
                    <LevelBadge level={entryLevel(entry)} muted={skipped || done} />
                    <EntryLocation id={entry.location} muted={skipped || done} />
                </span>
                {flag && (
                    <span className="mt-2 self-start">
                        <Tag tone="clash">{flag === 'Clash' ? 'Clash' : flag}</Tag>
                    </span>
                )}
            </button>
            {!skipped && (
                <button
                    type="button"
                    onClick={onTick}
                    aria-label={done ? `Mark ${name} as not done` : `Mark ${name} as done`}
                    title={done ? 'Done' : 'Mark as done'}
                    className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center"
                >
                    {done ? <DoneTick size={16} /> : <span className="block h-4 w-4 bg-white shadow-[inset_0_0_0_1px_#9e9e9e] hover:shadow-[inset_0_0_0_1px_#111111]" />}
                </button>
            )}
        </div>
    )
}

/**
 * The week as seven day panels: date, load bar, the day's sessions in order,
 * and Add. While a session is dragged, each day opens out into Morning,
 * Afternoon and Evening bands — empty ones too — so it can be dropped into any
 * part of any day. The cards sit in those bands all the time (headers hidden),
 * so the dragged card is never remounted mid-drag.
 */
/**
 * A small calendar icon beside a day's name: opens what's on the calendar that
 * day. Shows the count when there's something on, and fades when there isn't.
 */
function DayEventsButton({
    date,
    count,
    dark = false,
    onShow,
}: {
    date: string
    count: number
    dark?: boolean
    onShow: (date: string) => void
}) {
    const tone = dark
        ? count ? 'text-white hover:bg-white/15' : 'text-[#8a8a8a] hover:bg-white/15 hover:text-white'
        : count ? 'text-neutral-900 hover:bg-black/5' : 'text-neutral-400 hover:bg-black/5 hover:text-neutral-700'
    return (
        <button
            type="button"
            onClick={(e) => {
                e.stopPropagation()
                onShow(date)
            }}
            aria-label={`${count ? `${count} event${count === 1 ? '' : 's'}` : 'No events'} on ${shortDayLabel(date)}`}
            title={count ? `${count} on the calendar` : 'Nothing on the calendar'}
            className={`-my-1 inline-flex h-6 items-center gap-1 rounded px-1 text-[11px] font-medium ${tone}`}
        >
            <i aria-hidden="true" className="fa-regular fa-calendar text-[11px]" />
            {count > 0 && <span className="nums">{count}</span>}
        </button>
    )
}

function DayPanels({
    weekStart,
    today,
    entries,
    isDone,
    clashesByDate,
    overloadsByDate,
    onAdd,
    onOpen,
    onTick,
    onRowMenu,
    onDayMenu,
    onReorder,
    eventsByDate,
    onShowEvents,
    readOnly = false,
}: {
    weekStart: string
    today: string
    entries: FitnessPlanEntry[]
    isDone: (entry: FitnessPlanEntry) => boolean
    clashesByDate: Map<string, Clash[]>
    overloadsByDate: Map<string, SlotOverload[]>
    onAdd: (date: string, part: FitnessPlanPart) => void
    onOpen: (entry: FitnessPlanEntry) => void
    onTick: (entry: FitnessPlanEntry) => void
    onRowMenu: (ev: { clientX: number; clientY: number }, entry: FitnessPlanEntry) => void
    /** Right-click on a day's empty space (paste / add). Left out on last week's copy. */
    onDayMenu?: (ev: { clientX: number; clientY: number }, date: string) => void
    onReorder: (date: string, part: FitnessPlanPart, ids: string[]) => void
    eventsByDate: Map<string, Event[]>
    onShowEvents: (date: string) => void
    /** Last week's shadow copy: no Add buttons, no events icon, a shorter day. */
    readOnly?: boolean
}) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    const zoneKey = (date: string, part: FitnessPlanPart) => `${date}|${part}`
    const parseZone = (zone: string) => {
        const [date, part] = zone.split('|')
        return { date, part: part as FitnessPlanPart }
    }
    const drag = usePlanDrag({
        disabled: readOnly,
        describe: (zone) => {
            const { date, part } = parseZone(zone)
            return `${shortDayLabel(date)} · ${PART_META[part].label}`
        },
        onDrop: (id, to) => {
            const { date, part } = parseZone(to.zone)
            onReorder(date, part, placeAt(slotItems(date, part).map((e) => e._id), id, to.index))
        },
    })
    const dragging = drag.dragging
    const dragged = drag.active ? entries.find((e) => e._id === drag.active!.id) : undefined

    const dayItems = (date: string) => entries.filter((e) => e.date === date).sort(dayOrder)
    const slotItems = (date: string, part: FitnessPlanPart) =>
        entries.filter((e) => e.date === date && partOf(e) === part).sort((a, b) => a.order - b.order)

    const flagFor = (entry: FitnessPlanEntry): { flag: string | null; note?: string } => {
        const clash = (clashesByDate.get(entry.date) ?? []).find((c) => c.entry._id === entry._id && !c.acknowledged)
        if (clash) return { flag: 'Clash', note: `clashes with ${clash.events.map((e) => e.title).join(', ')}` }
        const over = (overloadsByDate.get(entry.date) ?? []).find((o) => !o.acknowledged && o.entries.some((e) => e._id === entry._id))
        return { flag: over ? 'Three hard sessions' : null }
    }

    return (
        <WeekBoardScroller weekStart={days[0]}>
        <div {...drag.boardProps} className={WEEK_BOARD_GRID}>
            {days.map((date) => {
                const isToday = date === today
                const items = dayItems(date)
                const mins = liveMinutes(items, isDone)
                const live = items.filter((e) => !(e.skipped && !isDone(e)))
                const d = new Date(`${date}T00:00:00`)
                return (
                    <section
                        key={date}
                        data-today={isToday || undefined}
                        {...drag.dayProps(date)}
                        aria-label={d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
                        onContextMenu={
                            onDayMenu && !readOnly
                                ? (ev) => {
                                      ev.preventDefault()
                                      onDayMenu(ev, date)
                                  }
                                : undefined
                        }
                        className={`flex ${readOnly ? 'min-h-[200px]' : 'min-h-[340px]'} min-w-[320px] flex-col ${isToday ? 'bg-[#f4f4f4]' : 'bg-[#f7f7f7]'}`}
                    >
                        <div className={`px-3.5 pb-3.5 pt-3.5 ${isToday ? 'bg-neutral-900 text-white' : ''}`}>
                            <p className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-1">
                                    <span className="label-caps">{d.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
                                    {!readOnly && <DayEventsButton date={date} count={eventsByDate.get(date)?.length ?? 0} dark={isToday} onShow={onShowEvents} />}
                                </span>
                                {isToday && <span className="label-caps text-[10px] text-[#bdbdbd]">Today</span>}
                            </p>
                            <p className="mt-1.5 text-[36px] font-light leading-none tracking-[-0.04em]">{d.getDate()}</p>
                            <div className="mt-3.5">
                                <LoadBar
                                    parts={loadParts(items, isDone)}
                                    track={isToday ? '#444444' : '#e2e2e2'}
                                    label={`${mins} minutes planned`}
                                />
                            </div>
                            <p className={`mt-1.5 text-[12px] ${isToday ? 'text-[#bdbdbd]' : 'text-neutral-600'}`}>
                                {items.length === 0 ? 'Rest' : `${minsLabel(mins)} · ${live.length} session${live.length === 1 ? '' : 's'}`}
                            </p>
                        </div>
                        <div className="flex flex-1 flex-col">
                            {FITNESS_PLAN_PARTS.map((part, i) => {
                                const zone = zoneKey(date, part)
                                const band = slotItems(date, part)
                                const laid = drag.arrange(zone, band, (e) => e._id)
                                const isTarget = drag.active?.over.zone === zone
                                return (
                                    <div
                                        key={part}
                                        role="group"
                                        aria-label={`${shortDayLabel(date)} ${PART_META[part].label.toLowerCase()}`}
                                        {...drag.zoneProps(zone)}
                                        className={
                                            dragging
                                                ? `flex flex-1 flex-col gap-1.5 px-2 pb-2 transition-colors duration-150 ${i === 0 ? 'pt-2.5' : 'pt-1.5'} ${
                                                      isTarget ? 'bg-white/80' : ''
                                                  }`
                                                : band.length
                                                  ? `flex flex-col gap-1.5 px-2 ${i === 0 ? 'pt-2' : 'pt-1.5'}`
                                                  : 'hidden'
                                        }
                                    >
                                        {dragging && (
                                            <h4
                                                className={`flex items-center gap-1.5 pl-1 text-[11px] font-medium uppercase tracking-[0.08em] transition-colors ${
                                                    isTarget ? 'text-neutral-900' : laid.length ? 'text-neutral-600' : 'text-neutral-400'
                                                }`}
                                            >
                                                <i aria-hidden="true" className={`${PART_META[part].icon} text-[10px]`} />
                                                {PART_META[part].label}
                                            </h4>
                                        )}
                                        {laid.map((slot) => {
                                            if (slot.kind === 'gap') {
                                                return <DropGap key="gap" height={drag.active!.height} color={dragged ? hexOf(dragged) : undefined} />
                                            }
                                            const entry = slot.item
                                            const f = flagFor(entry)
                                            return (
                                                <SessionCard
                                                    key={entry._id}
                                                    entry={entry}
                                                    done={isDone(entry)}
                                                    flag={f.flag}
                                                    flagNote={f.note}
                                                    dragProps={drag.itemProps(entry._id)}
                                                    settled={drag.settledId === entry._id}
                                                    onOpen={() => onOpen(entry)}
                                                    onTick={() => onTick(entry)}
                                                    onContextMenu={(ev) => {
                                                        ev.preventDefault()
                                                        ev.stopPropagation()
                                                        onRowMenu(ev, entry)
                                                    }}
                                                />
                                            )
                                        })}
                                        {dragging && laid.length === 0 && (
                                            <span aria-hidden="true" className="min-h-10 flex-1" />
                                        )}
                                    </div>
                                )
                            })}
                            {!dragging && !readOnly && (
                                <div className="mt-auto p-2 pt-1.5">
                                    <button
                                        type="button"
                                        onClick={() => onAdd(date, items.length ? partOf(items[items.length - 1]) : DEFAULT_PART)}
                                        aria-label={`Add to ${shortDayLabel(date)}`}
                                        className="flex h-10 w-full items-center justify-center gap-1.5 text-[13px] text-neutral-600 hover:bg-white/70 hover:text-neutral-900"
                                    >
                                        <span aria-hidden="true" className="text-[15px] leading-none">+</span> Add
                                    </button>
                                </div>
                            )}
                        </div>
                    </section>
                )
            })}
        </div>
        </WeekBoardScroller>
    )
}

/** Phones and tablets: a strip of the seven days, then the chosen day (or the whole week as a list). */
function DayFeed({
    weekStart,
    selected,
    today,
    entries,
    isDone,
    clashesByDate,
    onSelect,
    onAdd,
    onOpen,
    onTick,
    onMove,
    eventsByDate,
    onShowEvents,
    totals,
}: {
    weekStart: string
    selected: string
    today: string
    entries: FitnessPlanEntry[]
    isDone: (entry: FitnessPlanEntry) => boolean
    clashesByDate: Map<string, Clash[]>
    onSelect: (date: string) => void
    onAdd: (date: string, part: FitnessPlanPart) => void
    onOpen: (entry: FitnessPlanEntry) => void
    onTick: (entry: FitnessPlanEntry) => void
    onMove: (entry: FitnessPlanEntry) => void
    eventsByDate: Map<string, Event[]>
    onShowEvents: (date: string) => void
    totals: ReactNode
}) {
    const [list, setList] = useState(false)
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    const dayItems = (date: string) => entries.filter((e) => e.date === date).sort(dayOrder)
    const clashed = (e: FitnessPlanEntry) => (clashesByDate.get(e.date) ?? []).some((c) => c.entry._id === e._id && !c.acknowledged)

    const row = (entry: FitnessPlanEntry) => {
        const done = isDone(entry)
        const skipped = !done && !!entry.skipped
        const mins = entryMinutes(entry)
        return (
            <AreaRow
                key={entry._id}
                color={skipped || done ? '#dce3de' : hexOf(entry)}
                muted={skipped || done}
                cols="grid-cols-[5px_minmax(0,1fr)_auto_44px] pr-0"
            >
                <button type="button" onClick={() => onOpen(entry)} className="min-w-0 py-2.5 text-left">
                    <RowText
                        title={planItemName(entry) ?? KIND_META[entry.kind].noun}
                        meta={
                            <>
                                {PART_META[partOf(entry)].label} · {KIND_META[entry.kind].label}
                                {/* Phones: minutes ride on this line, leaving the name room. */}
                                {mins > 0 && <span className="sm:hidden"> · {mins} min</span>}
                                {skipped ? ' · skipped' : ''}
                            </>
                        }
                        strike={skipped || done}
                    />
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
                        <EntryLocation id={entry.location} muted={skipped || done} />
                        {/* Phones: the level sits down here, leaving the name the row's width. */}
                        <span className="flex empty:hidden sm:hidden">
                            <LevelBadge level={entryLevel(entry)} muted={skipped || done} compact />
                        </span>
                    </span>
                </button>
                <span className="flex items-center gap-2 text-[13px] text-neutral-600">
                    {clashed(entry) && <Tag tone="clash">Clash</Tag>}
                    <span className="hidden empty:hidden sm:flex">
                        <LevelBadge level={entryLevel(entry)} muted={skipped || done} compact />
                    </span>
                    {mins > 0 && <span className="hidden sm:inline">{mins} min</span>}
                </span>
                {skipped ? <span /> : <TickBox done={done} label={done ? `Mark ${planItemName(entry)} as not done` : `Mark ${planItemName(entry)} as done`} onToggle={() => onTick(entry)} />}
            </AreaRow>
        )
    }

    const sel = dayItems(selected)
    const live = sel.filter((e) => !(e.skipped && !isDone(e)))
    const next = selected === today ? sel.find((e) => !isDone(e) && !e.skipped) : undefined
    const rest = sel.filter((e) => e !== next)
    const dayName = selected === today ? 'Today' : new Date(`${selected}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })
    const tomorrow = addDays(selected, 1)
    const tomorrowFirst = tomorrow <= days[6] ? dayItems(tomorrow)[0] : undefined

    return (
        <div className="flex flex-col gap-3">
            <div role="tablist" aria-label="Day" className="grid grid-cols-7 gap-1">
                {days.map((date) => {
                    const on = date === selected && !list
                    const items = dayItems(date)
                    const d = new Date(`${date}T00:00:00`)
                    return (
                        <button
                            key={date}
                            type="button"
                            role="tab"
                            aria-selected={on}
                            aria-label={d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })}
                            onClick={() => {
                                setList(false)
                                onSelect(date)
                            }}
                            className={`relative flex h-[62px] flex-col px-1.5 pb-[7px] pt-1.5 text-left sm:h-[76px] sm:pt-2 ${on ? 'bg-neutral-900 text-white' : 'bg-[#f4f4f4]'}`}
                        >
                            <span className={`text-[11px] font-medium ${on ? 'text-[#bdbdbd]' : 'text-neutral-600'}`}>
                                {d.toLocaleDateString('en-GB', { weekday: 'narrow' })}
                            </span>
                            <span className="mt-0.5 text-[19px] font-light leading-none tracking-[-0.04em] sm:text-[22px]">{d.getDate()}</span>
                            <span className="mt-auto">
                                <LoadBar parts={loadParts(items, isDone)} track={on ? '#444444' : '#e2e2e2'} height={4} gap={1} />
                            </span>
                            {date === today && !on && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-[5px] w-[5px] bg-neutral-900" />}
                        </button>
                    )
                })}
            </div>

            <div className="mt-1 flex items-center justify-between">
                <p className="flex min-w-0 items-center gap-1.5 text-[14px] text-neutral-600">
                    {list ? (
                        <span className="font-medium text-neutral-900">The whole week</span>
                    ) : (
                        <>
                            <span className="font-medium text-neutral-900">{dayName}</span>
                            <span className="truncate">
                                {live.length} session{live.length === 1 ? '' : 's'}
                                {liveMinutes(sel, isDone) ? ` · ${minsLabel(liveMinutes(sel, isDone))}` : ''}
                            </span>
                        </>
                    )}
                    {!list && <DayEventsButton date={selected} count={eventsByDate.get(selected)?.length ?? 0} onShow={onShowEvents} />}
                </p>
                <button type="button" onClick={() => setList((v) => !v)} className="-mr-2 shrink-0 px-2 py-3 text-[14px] text-neutral-900">
                    {list ? 'One day' : 'Week list'}
                </button>
            </div>

            {list ? (
                <div className="flex flex-col gap-4">
                    {days.map((date) => {
                        const items = dayItems(date)
                        if (!items.length) return null
                        const d = new Date(`${date}T00:00:00`)
                        return (
                            <section key={date}>
                                <p className="mb-1.5 flex items-center justify-between text-[13px]">
                                    <span className="flex items-center gap-1 font-semibold">
                                        {date === today ? 'Today' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric' })}
                                        <DayEventsButton date={date} count={eventsByDate.get(date)?.length ?? 0} onShow={onShowEvents} />
                                    </span>
                                    <span className="text-neutral-600">{minsLabel(liveMinutes(items, isDone))}</span>
                                </p>
                                <div className="flex flex-col gap-1">{items.map(row)}</div>
                            </section>
                        )
                    })}
                    {entries.length === 0 && <p className="bg-[#f7f7f7] p-5 text-neutral-600">Nothing planned this week.</p>}
                </div>
            ) : (
                <>
                    {next && <NextSession entry={next} onOpen={onOpen} onTick={onTick} onMove={onMove} />}
                    {rest.length > 0 && <div className="flex flex-col gap-1">{rest.map(row)}</div>}
                    {sel.length === 0 && (
                        <div className="bg-[#f7f7f7] p-5">
                            <p className="text-[17px] font-medium">Nothing planned</p>
                            <p className="mt-1 text-neutral-600">A rest day, or add a session.</p>
                        </div>
                    )}
                    <button
                        type="button"
                        onClick={() => onAdd(selected, sel.length ? partOf(sel[sel.length - 1]) : 'evening')}
                        className="flex min-h-11 items-center gap-2 text-[14px] text-neutral-600"
                    >
                        <span aria-hidden="true" className="text-[18px] leading-none">+</span> Add to {dayName === 'Today' ? 'today' : dayName}
                    </button>
                    <div className="mt-1">{totals}</div>
                    {tomorrowFirst && (
                        <>
                            <p className="label-caps mt-2 text-[10px] text-neutral-600">
                                {selected === today ? 'Tomorrow' : new Date(`${tomorrow}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}
                            </p>
                            {row(tomorrowFirst)}
                        </>
                    )}
                </>
            )}
        </div>
    )
}


/** Move a session: pick a day this week and a part of it, warned about clashes and doubles first. */
function MoveSheet({
    entry,
    weekStart,
    today,
    entries,
    events,
    onMove,
    onSkip,
    onClose,
}: {
    entry: FitnessPlanEntry | null
    weekStart: string
    today: string
    entries: FitnessPlanEntry[]
    events: Event[]
    onMove: (entry: FitnessPlanEntry, date: string, part: FitnessPlanPart) => void
    onSkip: (entry: FitnessPlanEntry) => void
    onClose: () => void
}) {
    const [view, setView] = useState(entry)
    const [date, setDate] = useState(entry?.date ?? today)
    const [part, setPart] = useState<FitnessPlanPart>(entry ? partOf(entry) : 'evening')
    if (entry && entry !== view) {
        setView(entry)
        const next = addDays(entry.date, 1)
        setDate(next <= addDays(weekStart, 6) ? next : entry.date)
        setPart(partOf(entry))
    }
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
    const moved = view ? { ...view, date, part } : null
    const clashes = moved ? eventsClashingWith(moved, events) : []
    const dayClash = (d: string) => (view ? FITNESS_PLAN_PARTS.some((p) => eventsClashingWith({ ...view, date: d, part: p }, events).length > 0) : false)
    const already = view ? entries.filter((e) => e.date === date && e._id !== view._id && !e.skipped) : []
    const wd = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', opts)
    const notes = [
        clashes.length ? `${wd(date, { weekday: 'long' })} ${PART_META[part].label.toLowerCase()} clashes with ${clashes.map((c) => c.title).join(', ')}.` : null,
        already.length
            ? `${wd(date, { weekday: 'long' })} already has ${already.map((e) => planItemName(e) ?? 'a session').join(' and ')}, so this makes it a ${already.length === 1 ? 'double' : 'busy day'}.`
            : null,
    ].filter(Boolean)
    const same = !!view && view.date === date && partOf(view) === part
    return (
        <BottomSheet
            open={!!entry}
            onClose={onClose}
            eyebrow="Move"
            title={view ? (planItemName(view) ?? KIND_META[view.kind].noun) : ''}
            footer={
                view && (
                    <>
                        <Button variant="secondary" onClick={() => onSkip(view)}>
                            Skip it
                        </Button>
                        <Button disabled={same} onClick={() => onMove(view, date, part)}>
                            {same ? 'Pick a new day' : `Move to ${wd(date, { weekday: 'short' })} ${PART_META[part].label.toLowerCase()}`}
                        </Button>
                    </>
                )
            }
        >
            {view && (
                <div className="flex flex-col gap-3">
                    <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
                        {days.map((d) => {
                            const past = d < today
                            const on = d === date
                            const clash = !on && dayClash(d)
                            return (
                                <button
                                    key={d}
                                    type="button"
                                    disabled={past}
                                    aria-pressed={on}
                                    aria-label={wd(d, { weekday: 'long', day: 'numeric' })}
                                    onClick={() => setDate(d)}
                                    className={`flex h-14 flex-col items-center justify-center ${
                                        on ? 'bg-neutral-900 text-white' : clash ? 'bg-[#f3e1d9] text-[#8a3b1e]' : 'bg-[#f4f4f4]'
                                    } disabled:text-neutral-400`}
                                >
                                    <span className={`text-[11px] ${on ? 'text-[#bdbdbd]' : ''}`}>{wd(d, { weekday: 'narrow' })}</span>
                                    <span className="text-[17px]">{new Date(`${d}T00:00:00`).getDate()}</span>
                                </button>
                            )
                        })}
                    </div>
                    {notes.length > 0 && <p className="text-[13px] text-neutral-600">{notes.join(' ')}</p>}
                    <div role="group" aria-label="Part of day" className="grid grid-cols-3 gap-1">
                        {FITNESS_PLAN_PARTS.map((p) => (
                            <button
                                key={p}
                                type="button"
                                aria-pressed={part === p}
                                onClick={() => setPart(p)}
                                className={`h-11 ${part === p ? 'bg-neutral-900 font-medium text-white' : 'bg-[#f4f4f4] hover:bg-[#ebebeb]'}`}
                            >
                                {PART_META[p].label}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </BottomSheet>
    )
}
