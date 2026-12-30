import { useMemo, useState } from 'react'
import { Segmented } from '../Blok'
import Button from '../Button'
import ConfirmModal from '../ConfirmModal'
import Drawer from '../Drawer'
import Input from '../Input'
import PhaseHeading from '../PhaseHeading'
import Select from '../Select'
import Textarea from '../Textarea'
import { FIELD_LABEL } from '../fieldStyles'
import { LevelInput } from '../WorkoutLevel'
import { findGroup, useConditioningGroups } from '../../lib/conditioningGroups'
import { stepDuration } from '../../lib/repSteps'
import {
    copySection,
    moveSection,
    newSection,
    readPlan,
    schedule,
    sectionName,
    sectionSeconds,
    writePlan,
    type Plan,
    type Section,
} from '../../lib/sessionEdit'
import type { ConditioningInput } from '../../services/conditioning'
import {
    CONDITIONING_CATEGORIES,
    SESSION_PHASES,
    type ConditioningCategory,
    type ConditioningSession,
    type SessionDayRole,
    type SessionPhase,
    type WorkoutLevel,
} from '../../types'
import { DecimalInput, SUGGEST_DO, SUGGEST_EFFORT } from './EffortFields'
import SectionEditor from './SectionEditor'

const EMPTY_PHASE_HINT: Record<SessionPhase, string> = {
    warmUp: 'No warm-up yet.',
    main: 'Nothing here yet. Add the run, intervals or circuit itself.',
    coolDown: 'No cool-down yet.',
}

const COMMON_DO = ['Run', 'Walk', 'Jog', 'Sprint', 'Bike', 'Row', 'Rest']
const COMMON_EFFORT = ['Very easy', 'Easy', 'Conversational', 'Steady', 'Comfortably hard', 'Hard']

/** Everything typed into the form. */
interface Draft {
    name: string
    category: ConditioningCategory
    group: string
    purpose: string
    level: WorkoutLevel | null
    dayRole: SessionDayRole | null
    howToUse: string
    helpers: string
    plan: Plan
    /** A length set by hand. Absent: what the sections add up to. */
    duration?: number
}

function readDraft(s?: ConditioningSession): Draft {
    const plan = readPlan(s)
    const total = schedule(plan).total
    const addsUp = total !== undefined && Math.abs(total / 60 - (s?.duration ?? 0)) < 1
    return {
        name: s?.name ?? '',
        category: s?.category ?? 'HIIT',
        group: s?.group ?? '',
        purpose: s?.purpose ?? '',
        level: s?.level ?? null,
        dayRole: s?.dayRole ?? null,
        howToUse: s?.howToUse ?? '',
        helpers: (s?.helpers ?? []).join('\n'),
        plan,
        ...(s?.duration && !addsUp ? { duration: s.duration } : {}),
    }
}

function writeDraft(d: Draft): ConditioningInput {
    const total = schedule(d.plan).total
    return {
        name: d.name.trim(),
        duration: d.duration ?? (total ? Math.max(1, Math.round(total / 60)) : 0),
        category: d.category,
        group: d.group || null,
        // Sent even when empty, so clearing one clears it.
        purpose: d.purpose.trim(),
        level: d.level,
        dayRole: d.dayRole,
        howToUse: d.howToUse.trim(),
        helpers: d.helpers
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        ...writePlan(d.plan),
    }
}

/** What's been written in the library before, most used first, for suggestions. */
function useSuggestions(sessions: ConditioningSession[]) {
    return useMemo(() => {
        const names = new Map<string, number>()
        const efforts = new Map<string, number>()
        const add = (m: Map<string, number>, v?: string) => v && m.set(v, (m.get(v) ?? 0) + 1)
        for (const s of sessions)
            for (const phase of SESSION_PHASES)
                for (const part of s[phase] ?? [])
                    for (const rep of part.reps ?? [])
                        for (const e of rep.rest ? [rep, rep.rest] : [rep]) {
                            add(names, e.do)
                            add(efforts, e.effort)
                        }
        const ranked = (m: Map<string, number>, common: string[]) => [
            ...new Set([...[...m].sort((a, b) => b[1] - a[1]).map(([v]) => v), ...common]),
        ]
        return { names: ranked(names, COMMON_DO), efforts: ranked(efforts, COMMON_EFFORT) }
    }, [sessions])
}

/**
 * Add or edit a conditioning session. The sections come first, since they're
 * what gets changed; what the session is filed under sits behind Details.
 * Mount it with a `key` per session: it reads its fields once.
 */
export default function SessionEditor({
    open,
    session,
    library,
    onClose,
    onSave,
}: {
    open: boolean
    /** The session being edited; absent for a new one. */
    session?: ConditioningSession
    /** Every session, for suggestions. */
    library: ConditioningSession[]
    onClose: () => void
    onSave: (fields: ConditioningInput) => Promise<void>
}) {
    const groups = useConditioningGroups()
    const suggest = useSuggestions(library)

    const [draft, setDraft] = useState(() => readDraft(session))
    const [saved] = useState(() => JSON.stringify(writeDraft(draft)))
    const [savedPlan] = useState(() => JSON.stringify(writePlan(draft.plan)))
    const [tab, setTab] = useState<'plan' | 'details'>('plan')
    const [openKey, setOpenKey] = useState<string | null>(null)
    /** The plan before the last removal, until something else changes. */
    const [undo, setUndo] = useState<{ label: string; plan: Plan } | null>(null)
    const [saving, setSaving] = useState(false)
    const [failed, setFailed] = useState(false)
    const [confirming, setConfirming] = useState(false)

    const fields = writeDraft(draft)
    const dirty = JSON.stringify(fields) !== saved
    const { spans, total } = schedule(draft.plan)
    const order = SESSION_PHASES.flatMap((p) => draft.plan[p])

    function set(patch: Partial<Draft>) {
        setDraft((d) => ({ ...d, ...patch }))
        setFailed(false)
        if (patch.plan) setUndo(null)
    }
    const setSections = (phase: SessionPhase, list: Section[]) => set({ plan: { ...draft.plan, [phase]: list } })

    function addSection(phase: SessionPhase) {
        const section = newSection()
        setSections(phase, [...draft.plan[phase], section])
        setOpenKey(section.key)
    }

    function remove(label: string, phase: SessionPhase, list: Section[]) {
        const before = draft.plan
        setSections(phase, list)
        setUndo({ label, plan: before })
    }

    function requestClose() {
        if (saving || confirming) return
        if (dirty) setConfirming(true)
        else onClose()
    }

    async function submit() {
        if (!fields.name || saving) return
        const { warmUp, main, coolDown, ...details } = fields
        // Untouched sections aren't sent, so a new name can't alter their times.
        const planChanged = !session || JSON.stringify({ warmUp, main, coolDown }) !== savedPlan
        setSaving(true)
        setFailed(false)
        try {
            await onSave(planChanged ? fields : details)
        } catch {
            setFailed(true)
            setSaving(false)
        }
    }

    return (
        <>
            <Drawer
                open={open}
                onClose={requestClose}
                size="3xl"
                title={session ? 'Edit session' : 'New session'}
                footer={
                    <>
                        <div aria-live="polite" className="mr-auto text-[13px] text-neutral-600">
                            {failed ? (
                                <span className="text-red-600">Couldn’t save. Your changes are still here, try again.</span>
                            ) : undo ? (
                                <>
                                    Removed {undo.label}.{' '}
                                    <button
                                        type="button"
                                        onClick={() => set({ plan: undo.plan })}
                                        className="min-h-9 font-medium text-neutral-900 underline"
                                    >
                                        Undo
                                    </button>
                                </>
                            ) : !draft.name.trim() && dirty ? (
                                'Give it a name to save it.'
                            ) : session && dirty ? (
                                'Unsaved changes'
                            ) : null}
                        </div>
                        <Button variant="ghost" onClick={requestClose}>
                            Cancel
                        </Button>
                        <Button onClick={submit} disabled={saving || !dirty || !draft.name.trim()}>
                            {saving ? 'Saving…' : session ? 'Save' : 'Add'}
                        </Button>
                    </>
                }
            >
                <div className="flex flex-col gap-6">
                    <Input
                        id="session-name"
                        label="Name"
                        autoFocus={!session}
                        placeholder="Extensive tempo runs"
                        value={draft.name}
                        onChange={(e) => set({ name: e.target.value })}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                        <Segmented
                            label="Show"
                            value={tab}
                            onChange={setTab}
                            options={[
                                { value: 'plan', label: 'Session' },
                                { value: 'details', label: 'Details' },
                            ]}
                        />
                        <TotalLength total={total} duration={draft.duration} onChange={(duration) => set({ duration })} />
                    </div>

                    {tab === 'plan' ? (
                        SESSION_PHASES.map((phase) => {
                            const list = draft.plan[phase]
                            const lengths = list.map(sectionSeconds)
                            const sum = lengths.every((n) => n !== undefined) ? lengths.reduce<number>((n, x) => n + (x ?? 0), 0) : 0
                            return (
                                <section key={phase} className="flex flex-col gap-3">
                                    <PhaseHeading
                                        phase={phase}
                                        meta={sum ? stepDuration(sum) : undefined}
                                        right={
                                            <Button variant="secondary" size="sm" onClick={() => addSection(phase)}>
                                                Add section
                                            </Button>
                                        }
                                    />
                                    {list.length === 0 ? (
                                        <p className="text-[13px] text-neutral-500">{EMPTY_PHASE_HINT[phase]}</p>
                                    ) : (
                                        <ol className="flex flex-col gap-2">
                                            {list.map((s) => (
                                                <SectionEditor
                                                    key={s.key}
                                                    section={s}
                                                    span={spans[s.key]}
                                                    open={openKey === s.key}
                                                    canMoveUp={phase !== 'warmUp' || order[0].key !== s.key}
                                                    canMoveDown={phase !== 'coolDown' || order[order.length - 1].key !== s.key}
                                                    onToggle={() => setOpenKey((k) => (k === s.key ? null : s.key))}
                                                    onChange={(next) => setSections(phase, list.map((x) => (x.key === s.key ? next : x)))}
                                                    onMove={(by) => set({ plan: moveSection(draft.plan, s.key, by) })}
                                                    onCopy={() => {
                                                        const copy = copySection(s)
                                                        setSections(phase, list.flatMap((x) => (x.key === s.key ? [x, copy] : [x])))
                                                        setOpenKey(copy.key)
                                                    }}
                                                    onRemove={() => remove(sectionName(s), phase, list.filter((x) => x.key !== s.key))}
                                                    onRemoveBlock={(key) =>
                                                        remove(
                                                            s.blocks.find((b) => b.key === key)?.rep.do || 'the step',
                                                            phase,
                                                            list.map((x) => (x.key === s.key ? { ...x, blocks: x.blocks.filter((b) => b.key !== key) } : x))
                                                        )
                                                    }
                                                />
                                            ))}
                                        </ol>
                                    )}
                                </section>
                            )
                        })
                    ) : (
                        <Details draft={draft} groups={groups} onChange={set} />
                    )}
                </div>

                <datalist id={SUGGEST_DO}>
                    {suggest.names.map((v) => (
                        <option key={v} value={v} />
                    ))}
                </datalist>
                <datalist id={SUGGEST_EFFORT}>
                    {suggest.efforts.map((v) => (
                        <option key={v} value={v} />
                    ))}
                </datalist>
            </Drawer>

            <ConfirmModal
                open={open && confirming}
                title="Discard your changes?"
                message={session ? 'The session stays as it was before you started editing.' : 'This session hasn’t been added yet.'}
                confirmLabel="Discard"
                cancelLabel="Keep editing"
                danger
                onConfirm={onClose}
                onClose={() => setConfirming(false)}
            />
        </>
    )
}

/** The whole session's length: added up when it can be, typed when it can't. */
function TotalLength({ total, duration, onChange }: { total?: number; duration?: number; onChange: (n?: number) => void }) {
    if (duration === undefined && total !== undefined)
        return (
            <p className="text-[13px] text-neutral-600">
                <span className="text-[22px] tracking-[-0.02em] text-neutral-900">{Math.max(1, Math.round(total / 60))}</span> min in total
            </p>
        )
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-neutral-600">
            <span className="flex items-center gap-1.5">
                Total
                <DecimalInput label="Total length in minutes" className="w-20" placeholder="30" value={duration} onChange={onChange} />
                min
            </span>
            {total !== undefined && (
                <button type="button" onClick={() => onChange(undefined)} className="min-h-9 underline hover:text-neutral-900">
                    Use {Math.max(1, Math.round(total / 60))} min from the sections
                </button>
            )}
        </div>
    )
}

/** What the session is filed under, and the notes that go with it. */
function Details({
    draft,
    groups,
    onChange,
}: {
    draft: Draft
    groups: ReturnType<typeof useConditioningGroups>
    onChange: (patch: Partial<Draft>) => void
}) {
    return (
        <div className="flex flex-col gap-5">
            <div className="grid gap-5 sm:grid-cols-2">
                {groups.length > 0 && (
                    <Select
                        label="Category"
                        value={findGroup(groups, draft.group) ? draft.group : ''}
                        onChange={(group) => onChange({ group })}
                        options={[{ value: '', label: 'None' }, ...groups.map((g) => ({ value: g._id, label: g.name }))]}
                    />
                )}
                <Select
                    label="Type"
                    value={draft.category}
                    onChange={(v) => onChange({ category: v as ConditioningCategory })}
                    options={CONDITIONING_CATEGORIES.map((c) => ({ label: c, value: c }))}
                />
            </div>
            <LevelInput value={draft.level} onChange={(level) => onChange({ level })} />
            <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>Day</span>
                <Segmented
                    label="Day"
                    value={draft.dayRole ?? ''}
                    onChange={(v) => onChange({ dayRole: v === '' ? null : v })}
                    options={[
                        { value: '', label: 'Training' },
                        { value: 'match', label: 'Match' },
                        { value: 'club', label: 'Club training' },
                    ]}
                />
                <p className="text-[13px] text-neutral-500">
                    A match or club training is always a hard day for a Plan that changes calories by training.
                </p>
            </div>
            <Textarea
                id="session-purpose"
                label="Purpose"
                rows={2}
                placeholder="Build an aerobic base"
                value={draft.purpose}
                onChange={(e) => onChange({ purpose: e.target.value })}
            />
            <Textarea
                id="session-how"
                label="How to use"
                rows={3}
                placeholder="When to do it, pacing, how to progress"
                value={draft.howToUse}
                onChange={(e) => onChange({ howToUse: e.target.value })}
            />
            <Textarea
                id="session-helpers"
                label="Set up first"
                hint="One per line."
                rows={3}
                placeholder={'Cones at 0, 5 and 10 m\nStart line and turn line'}
                value={draft.helpers}
                onChange={(e) => onChange({ helpers: e.target.value })}
            />
        </div>
    )
}
