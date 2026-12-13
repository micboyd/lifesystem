import { BarButton, PageHero } from '../components/Blok'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Container from '../components/Container'
import { Card } from '../components/Card'
import Input from '../components/Input'
import Textarea from '../components/Textarea'
import Button from '../components/Button'
import Modal from '../components/Modal'
import Drawer from '../components/Drawer'
import Spinner from '../components/Spinner'
import ConfirmModal from '../components/ConfirmModal'
import DatePicker, { type DatePickerValue } from '../components/DatePicker'
import DropdownMenu from '../components/DropdownMenu'
import Rating from '../components/Rating'
import {
    DAYS_SINCE_COLORS,
    DAYS_SINCE_COLOR_CLASSES,
    type DaysSinceItem,
    type DaysSinceColor,
    type DaysSinceCheckIn,
} from '../types'
import {
    listDaysSince,
    createDaysSince,
    updateDaysSince,
    deleteDaysSince,
    resetDaysSince,
    listCheckIns,
    upsertCheckIn,
} from '../services/daysSince'
import { todayKey, addDays } from '../lib/calendar'
import {
    daysBetween,
    bestDays,
    nextMilestone,
    milestoneLabel,
    milestoneProgress,
    isMilestoneDay,
    formatStartDate,
} from '../lib/daysSince'

const CHECK_IN_WINDOW = 14

const INTENSITY_CLASS: Record<number, string> = {
    1: 'bg-emerald-400',
    2: 'bg-lime-400',
    3: 'bg-amber-400',
    4: 'bg-orange-400',
    5: 'bg-red-500',
}

const ICON_CHOICES = [
    'fa-solid fa-fire',
    'fa-solid fa-ban-smoking',
    'fa-solid fa-beer-mug-empty',
    'fa-solid fa-wine-glass',
    'fa-solid fa-dumbbell',
    'fa-solid fa-person-praying',
    'fa-solid fa-droplet',
    'fa-solid fa-mobile-screen',
    'fa-solid fa-cookie-bite',
    'fa-solid fa-mug-hot',
    'fa-solid fa-hand-fist',
    'fa-solid fa-seedling',
    'fa-solid fa-heart',
    'fa-solid fa-bed',
    'fa-solid fa-sack-dollar',
    'fa-solid fa-bullseye',
]

interface EditorState {
    id: string | null
    label: string
    icon: string
    color: DaysSinceColor
    startDate: string
}

function blankEditor(): EditorState {
    return { id: null, label: '', icon: 'fa-solid fa-fire', color: 'emerald', startDate: todayKey() }
}

export default function DaysSince() {
    const [items, setItems] = useState<DaysSinceItem[]>([])
    const [loading, setLoading] = useState(true)
    const [editor, setEditor] = useState<EditorState | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [checkIns, setCheckIns] = useState<DaysSinceCheckIn[]>([])
    const [resetTarget, setResetTarget] = useState<DaysSinceItem | null>(null)
    const [resetReason, setResetReason] = useState('')
    const [resetDate, setResetDate] = useState('')
    const [resetting, setResetting] = useState(false)
    const [historyTarget, setHistoryTarget] = useState<DaysSinceItem | null>(null)

    const today = todayKey()

    useEffect(() => {
        listDaysSince()
            .then(setItems)
            .finally(() => setLoading(false))
        listCheckIns(addDays(today, -(CHECK_IN_WINDOW - 1))).then(setCheckIns)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Longest-running streaks first.
    const sorted = useMemo(
        () => [...items].sort((a, b) => a.startDate.localeCompare(b.startDate)),
        [items]
    )

    const checkInsByItem = useMemo(() => {
        const map = new Map<string, DaysSinceCheckIn[]>()
        for (const c of checkIns) {
            const list = map.get(c.item) ?? []
            list.push(c)
            map.set(c.item, list)
        }
        return map
    }, [checkIns])

    const recentDays = useMemo(
        () => Array.from({ length: CHECK_IN_WINDOW }, (_, i) => addDays(today, i - (CHECK_IN_WINDOW - 1))),
        [today]
    )

    function openAdd() {
        setError(null)
        setEditor(blankEditor())
    }

    function openEdit(item: DaysSinceItem) {
        setError(null)
        setEditor({
            id: item._id,
            label: item.label,
            icon: item.icon,
            color: item.color,
            startDate: item.startDate,
        })
    }

    async function handleSave(e: FormEvent) {
        e.preventDefault()
        if (!editor) return
        const label = editor.label.trim()
        if (!label) {
            setError('Give it a name.')
            return
        }
        const payload = {
            label,
            icon: editor.icon || 'fa-solid fa-fire',
            color: editor.color,
            startDate: editor.startDate,
        }
        setSaving(true)
        setError(null)
        try {
            if (editor.id) {
                const updated = await updateDaysSince(editor.id, payload)
                setItems((prev) => prev.map((i) => (i._id === updated._id ? updated : i)))
            } else {
                const created = await createDaysSince(payload)
                setItems((prev) => [...prev, created])
            }
            setEditor(null)
        } catch {
            setError('Could not save. Try again.')
        } finally {
            setSaving(false)
        }
    }

    function openReset(item: DaysSinceItem) {
        setResetReason('')
        setResetDate(today)
        setResetTarget(item)
    }

    async function handleConfirmReset() {
        if (!resetTarget) return
        setResetting(true)
        try {
            const updated = await resetDaysSince(resetTarget._id, {
                startDate: resetDate || today,
                reason: resetReason.trim() || undefined,
            })
            setItems((prev) => prev.map((i) => (i._id === updated._id ? updated : i)))
            setResetTarget(null)
        } finally {
            setResetting(false)
        }
    }

    async function handleCheckIn(item: DaysSinceItem, intensity: number, note?: string) {
        const saved = await upsertCheckIn(item._id, { date: today, intensity, note })
        setCheckIns((prev) => [...prev.filter((c) => !(c.item === item._id && c.date === today)), saved])
    }

    const [deleteTarget, setDeleteTarget] = useState<DaysSinceItem | null>(null)

    async function handleDelete(item: DaysSinceItem) {
        await deleteDaysSince(item._id)
        setItems((prev) => prev.filter((i) => i._id !== item._id))
    }

    return (
        <Container as="main" className="py-10">
            <PageHero
                eyebrow={`${items.length} ${items.length === 1 ? 'counter' : 'counters'} · reset any time`}
                title="Days since"
                actions={items.length > 0 ? <BarButton solid onClick={openAdd}>New counter</BarButton> : undefined}
            />
            <div className="mt-4 sm:hidden">{items.length > 0 && <BarButton solid onClick={openAdd}>New counter</BarButton>}</div>
            <div className="mt-6 sm:mt-8" />

            {loading ? (
                <div className="grid place-items-center py-20">
                    <Spinner />
                </div>
            ) : sorted.length === 0 ? (
                <div className="bg-[#f4f4f4] px-5 py-8">
                    <p className="font-medium">No counters yet</p>
                    <p className="mt-1 max-w-[60ch] text-neutral-600">
                        Track a milestone like “Quit smoking” or “Started the gym” and watch the days add up.
                    </p>
                    <div className="mt-4">
                        <BarButton solid onClick={openAdd}>
                            New counter
                        </BarButton>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {sorted.map((item) => {
                        const days = daysBetween(item.startDate, today)
                        const celebrating = isMilestoneDay(days)
                        const progress = milestoneProgress(days)
                        const next = nextMilestone(days)
                        const best = bestDays(item, today)
                        const itemCheckIns = checkInsByItem.get(item._id) ?? []
                        const todayCheckIn = itemCheckIns.find((c2) => c2.date === today)
                        return (
                            <Card key={item._id} className="relative overflow-hidden">
                                <div className="relative">
                                    <div className="flex items-start gap-3">
                                        <div className="min-w-0 flex-1 pt-0.5">
                                            <p className="truncate text-[17px] font-medium text-neutral-900">
                                                {item.label}
                                            </p>
                                            <p className="text-xs text-neutral-500">
                                                since {formatStartDate(item.startDate)}
                                            </p>
                                        </div>
                                        <DropdownMenu
                                            align="right"
                                            trigger={
                                                <button
                                                    type="button"
                                                    aria-label="Options"
                                                    className="-mr-2 -mt-2 grid h-11 w-11 place-items-center text-neutral-900 transition-colors hover:bg-[#ededed]"
                                                >
                                                    <i className="fa-solid fa-ellipsis" aria-hidden="true" />
                                                </button>
                                            }
                                            items={[
                                                {
                                                    label: 'Edit',
                                                    icon: 'fa-solid fa-pen',
                                                    onClick: () => openEdit(item),
                                                },
                                                {
                                                    label: 'Reset',
                                                    icon: 'fa-solid fa-rotate-left',
                                                    onClick: () => openReset(item),
                                                },
                                                'divider',
                                                {
                                                    label: 'Delete',
                                                    icon: 'fa-solid fa-trash-can',
                                                    danger: true,
                                                    onClick: () => setDeleteTarget(item),
                                                },
                                            ]}
                                        />
                                    </div>

                                    <div className="mt-5 flex flex-wrap items-baseline gap-2">
                                        <span className="text-[56px] font-light leading-[0.9] tracking-[-0.05em]">
                                            {days}
                                        </span>
                                        <span className="text-[13px] text-neutral-600">
                                            {days === 1 ? 'day' : 'days'}
                                        </span>
                                        {celebrating && (
                                            <span className="ml-auto inline-flex items-center gap-1.5 bg-neutral-900 px-2.5 py-1 text-[12px] font-medium text-white">
                                                <i className="fa-solid fa-trophy" aria-hidden="true" />
                                                {milestoneLabel(days)}
                                            </span>
                                        )}
                                    </div>

                                    {item.history.length > 0 && (
                                        <p className="mt-1 text-xs text-neutral-500">
                                            Best: {best} {best === 1 ? 'day' : 'days'}
                                            {' · '}
                                            <button
                                                type="button"
                                                onClick={() => setHistoryTarget(item)}
                                                className="font-semibold text-neutral-500 underline-offset-2 hover:underline"
                                            >
                                                {item.history.length} past attempt
                                                {item.history.length === 1 ? '' : 's'}
                                            </button>
                                        </p>
                                    )}

                                    <div className="mt-4">
                                        <div className="h-1 w-full overflow-hidden bg-white">
                                            <div
                                                className="h-full bg-neutral-900 transition-all duration-500"
                                                style={{ width: `${Math.max(progress * 100, 3)}%` }}
                                            />
                                        </div>
                                        <p className="mt-2 text-xs text-neutral-500">
                                            {next - days} {next - days === 1 ? 'day' : 'days'} to{' '}
                                            {milestoneLabel(next)}
                                        </p>
                                    </div>

                                    <div className="mt-5 bg-white p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                                How tough was today?
                                            </span>
                                            <Rating
                                                size="sm"
                                                value={todayCheckIn?.intensity ?? 0}
                                                onChange={(v) => handleCheckIn(item, v, todayCheckIn?.note)}
                                            />
                                        </div>
                                        {todayCheckIn && (
                                            <Input
                                                type="text"
                                                defaultValue={todayCheckIn.note ?? ''}
                                                placeholder="Add a note (optional)"
                                                onBlur={(e) =>
                                                    handleCheckIn(item, todayCheckIn.intensity, e.target.value)
                                                }
                                                className="text-xs" wrapperClassName="mt-2 w-full"
                                            />
                                        )}
                                        <div className="mt-3 flex gap-1">
                                            {recentDays.map((d) => {
                                                const entry = itemCheckIns.find((c2) => c2.date === d)
                                                return (
                                                    <span
                                                        key={d}
                                                        title={
                                                            entry
                                                                ? `${d}: ${entry.intensity}/5${entry.note ? ' — ' + entry.note : ''}`
                                                                : d
                                                        }
                                                        className={`h-3 flex-1 rounded-sm ${
 entry ? INTENSITY_CLASS[entry.intensity] : 'bg-neutral-100'
 }`}
                                                    />
                                                )
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </Card>
                        )
                    })}
                </div>
            )}

            <Drawer size="lg"
                open={editor !== null}
                onClose={() => setEditor(null)}
                title={editor?.id ? 'Edit counter' : 'New counter'}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setEditor(null)}>
                            Cancel
                        </Button>
                        <Button onClick={handleSave} disabled={saving || !editor?.label.trim()}>
                            {saving ? 'Saving…' : 'Save'}
                        </Button>
                    </>
                }
            >
                {editor && (
                    <form onSubmit={handleSave} className="flex flex-col gap-5">
                        {error && (
                            <p className="rounded-xl bg-danger-bg px-4 py-3.5 text-[13px] text-red-700">{error}</p>
                        )}

                        <Input
                            label="What are you tracking?"
                            value={editor.label}
                            onChange={(e) => setEditor((s) => (s ? { ...s, label: e.target.value } : s))}
                            placeholder="e.g. Quit smoking"
                            autoFocus
                        />

                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Icon
                            </span>
                            <div className="flex flex-wrap gap-2">
                                {ICON_CHOICES.map((icon) => (
                                    <button
                                        key={icon}
                                        type="button"
                                        aria-label={icon}
                                        onClick={() => setEditor((s) => (s ? { ...s, icon } : s))}
                                        className={`grid h-10 w-10 place-items-center rounded-xl text-lg transition-colors ${
                                            editor.icon === icon
                                                ? 'bg-neutral-900 text-white'
                                                : 'bg-neutral-100 text-neutral-500 hover:bg-neutral-200'
                                        }`}
                                    >
                                        <i className={icon} aria-hidden="true" />
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Colour
                            </span>
                            <div className="flex flex-wrap gap-2.5">
                                {DAYS_SINCE_COLORS.map((color) => {
                                    const c = DAYS_SINCE_COLOR_CLASSES[color]
                                    return (
                                        <button
                                            key={color}
                                            type="button"
                                            aria-label={color}
                                            onClick={() => setEditor((s) => (s ? { ...s, color } : s))}
                                            className={`h-8 w-8 rounded-full ${c.bar} transition-transform ${
                                                editor.color === color
                                                    ? 'ring-2 ring-neutral-900 ring-offset-2'
                                                    : 'hover:scale-110'
                                            }`}
                                        />
                                    )
                                })}
                            </div>
                        </div>

                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Counting since
                            </span>
                            <DatePicker
                                value={editor.startDate}
                                maxDate={today}
                                onChange={(v: DatePickerValue) =>
                                    setEditor((s) =>
                                        s ? { ...s, startDate: typeof v === 'string' && v ? v : s.startDate } : s
                                    )
                                }
                            />
                        </div>
                    </form>
                )}
            </Drawer>

            <Modal
                open={resetTarget !== null}
                onClose={() => setResetTarget(null)}
                title={resetTarget ? `Reset "${resetTarget.label}"` : undefined}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setResetTarget(null)}>
                            Cancel
                        </Button>
                        <Button onClick={handleConfirmReset} disabled={resetting}>
                            {resetting ? 'Resetting…' : 'Reset'}
                        </Button>
                    </>
                }
            >
                {resetTarget && (
                    <div className="flex flex-col gap-4">
                        <p className="text-sm text-neutral-500">
                            This logs your run of{' '}
                            <strong className="font-semibold text-neutral-700">
                                {daysBetween(resetTarget.startDate, resetDate || today)} days
                            </strong>{' '}
                            to its history and starts counting again from{' '}
                            {resetDate && resetDate !== today ? formatStartDate(resetDate) : 'today'}.
                        </p>
                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Reset on
                            </span>
                            <DatePicker
                                value={resetDate}
                                minDate={resetTarget.startDate}
                                maxDate={today}
                                onChange={(v: DatePickerValue) =>
                                    setResetDate(typeof v === 'string' && v ? v : today)
                                }
                            />
                        </div>
                        <Textarea
                            label="What happened? (optional)"
                            placeholder="What triggered it — worth remembering for next time."
                            value={resetReason}
                            onChange={(e) => setResetReason(e.target.value)}
                            rows={3}
                        />
                    </div>
                )}
            </Modal>

            <Drawer size="lg"
                open={historyTarget !== null}
                onClose={() => setHistoryTarget(null)}
                title={historyTarget ? `${historyTarget.label} — history` : undefined}
            >
                {historyTarget && (
                    <ul className="flex flex-col gap-3">
                        {[...historyTarget.history].reverse().map((attempt, i) => (
                            <li
                                key={i}
                                className="rounded-xl border border-neutral-100 bg-neutral-50 px-4 py-3"
                            >
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-sm font-bold text-neutral-900">
                                        {attempt.days} {attempt.days === 1 ? 'day' : 'days'}
                                    </span>
                                    <span className="text-xs text-neutral-500">
                                        {formatStartDate(attempt.startDate)} – {formatStartDate(attempt.endDate)}
                                    </span>
                                </div>
                                {attempt.reason && (
                                    <p className="mt-1.5 text-xs text-neutral-500">{attempt.reason}</p>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </Drawer>
            <ConfirmModal
                open={!!deleteTarget}
                title={`Delete “${deleteTarget?.label ?? ''}”?`}
                message="Its run and past attempts go with it. This can’t be undone."
                confirmLabel="Delete"
                danger
                onConfirm={() => deleteTarget && void handleDelete(deleteTarget)}
                onClose={() => setDeleteTarget(null)}
            />
        </Container>
    )
}
