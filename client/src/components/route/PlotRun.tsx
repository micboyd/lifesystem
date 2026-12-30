import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { BarButton, Segmented } from '../Blok'
import ConfirmModal from '../ConfirmModal'
import Input from '../Input'
import { FIELD_LABEL } from '../fieldStyles'
import RouteMap, { type MapWaypoint } from './RouteMap'
import type { ConditioningSession } from '../../types'
import { findGroup, useConditioningGroups } from '../../lib/conditioningGroups'
import {
    addLap,
    addPoint,
    canLap,
    EMPTY_PLOT,
    movePoint,
    runPoints,
    undoPlot,
    lineLength, plottedKind, plottedKm, plottedLine, runMinutes, type PlotMode } from '../../lib/plotRun'
import { currentPosition } from '../../lib/routeLocation'
import { formatDuration, type LatLng } from '../../lib/routeTrack'
import { createPlottedRun, getRouteSettings, routeFailure } from '../../services/routes'

/**
 * "Plot a run": the whole screen is the map. Tap to add points, drag one to move
 * it; they're joined by straight lines, never snapped to a path. Plot back to the
 * start and Lap appears: each press runs the loop once more. Next asks for a
 * name and time, and saves an ordinary session whose one part is the run, with
 * the map attached.
 */

/** As the server's shortest run. */
const MIN_RUN_M = 50

const mapButton =
    'grid h-11 w-11 place-items-center rounded-xl bg-white text-neutral-800 shadow-md ring-1 ring-neutral-900/10 hover:bg-neutral-50'

export default function PlotRun({
    onClose,
    onSaved,
}: {
    onClose: () => void
    onSaved: (session: ConditioningSession) => void
}) {
    const [plot, setPlot] = useState(EMPTY_PLOT)
    const { points, laps } = plot
    const [mode, setMode] = useState<PlotMode>('manual')
    const [centre, setCentre] = useState<LatLng | null>(null)
    const [naming, setNaming] = useState(false)
    const [confirmLeave, setConfirmLeave] = useState(false)

    const groups = useConditioningGroups()
    const [name, setName] = useState('')
    // Null until typed or picked: the time follows the distance, the category starts on Running.
    const [minutes, setMinutes] = useState<string | null>(null)
    const [pickedGroup, setGroup] = useState<string | null>(null)
    const group = pickedGroup ?? groups.find((g) => /^run/i.test(g.name))?._id ?? ''
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    // Open on home if it's saved, else wherever you are.
    useEffect(() => {
        let live = true
        getRouteSettings()
            .then((s) => s.home ?? currentPosition())
            .catch(() => currentPosition())
            .then((p) => live && setCentre(p))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [])

    const coords = useMemo(() => plottedLine(runPoints(plot)), [plot])
    const kind = plottedKind(points, mode)
    const distanceM = lineLength(coords)
    const drawn = distanceM >= MIN_RUN_M
    const suggestedName = `${(distanceM / 1000).toFixed(1)} km run${laps > 1 ? `, ${laps} laps` : ''}`
    const time = minutes ?? String(runMinutes(distanceM))
    const validTime = Number(time) >= 1

    const waypoints = useMemo(
        (): MapWaypoint[] =>
            points.slice(1).map((p, i, rest) => {
                const last = mode === 'oneway' && i === rest.length - 1
                return { ...p, mark: last ? 'F' : '', small: !last, label: last ? 'Finish' : `Point ${i + 2}` }
            }),
        [points, mode]
    )

    const leave = useCallback(() => {
        if (points.length > 1) setConfirmLeave(true)
        else onClose()
    }, [points.length, onClose])

    const undo = useCallback(() => setPlot(undoPlot), [])

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (confirmLeave || saving) return
            if (e.key === 'Escape') {
                if (naming) setNaming(false)
                else leave()
            } else if (!naming && e.key === 'z' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                undo()
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [confirmLeave, saving, naming, leave, undo])

    const add = (p: LatLng) => setPlot((x) => addPoint(x, p))

    const move = (index: number, p: LatLng) => setPlot((x) => movePoint(x, index, p))

    async function save() {
        if (!drawn || !validTime || saving) return
        setSaving(true)
        setError('')
        try {
            onSaved(
                await createPlottedRun({
                    name: name.trim() || suggestedName,
                    duration: Math.round(Number(time)),
                    group: findGroup(groups, group)?._id ?? null,
                    kind,
                    coords,
                })
            )
        } catch (err) {
            setError(routeFailure(err).message)
            setSaving(false)
        }
    }

    return createPortal(
        <div className="fixed inset-0 z-50 flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Plot a run">
            <div className="relative isolate min-h-0 flex-1">
                <RouteMap
                    fill
                    coords={coords.length > 1 ? coords : null}
                    loop={kind === 'loop'}
                    start={points[0] ?? null}
                    waypoints={waypoints}
                    hoverM={null}
                    fitKey={0}
                    centre={centre}
                    quickTaps
                    pickLabel="Map — tap to add a point to your run"
                    onPick={naming ? undefined : add}
                    onMoveStart={naming ? undefined : (p) => move(0, p)}
                    onMoveWaypoint={naming ? undefined : (i, p) => move(i + 1, p)}
                />
                <button
                    type="button"
                    onClick={leave}
                    aria-label="Close without saving"
                    className={`${mapButton} absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[1001]`}
                >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
                {points.length < 2 && (
                    <p className="pointer-events-none absolute bottom-4 left-1/2 z-[1001] -translate-x-1/2 whitespace-nowrap bg-neutral-900/90 px-4 py-2 text-[13px] font-medium text-white">
                        {points.length === 0 ? 'Tap the map where you start' : 'Now tap your way along the run'}
                    </p>
                )}
            </div>

            <div className="shrink-0 border-t border-neutral-200 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
                {naming ? (
                    <form
                        className="mx-auto flex w-full max-w-3xl flex-col gap-4"
                        onSubmit={(e) => {
                            e.preventDefault()
                            void save()
                        }}
                    >
                        <div className="flex gap-3">
                            <Input
                                label="Name"
                                autoFocus
                                maxLength={80}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={suggestedName}
                                wrapperClassName="min-w-0 flex-1"
                            />
                            <Input
                                label="Time (min)"
                                type="number"
                                inputMode="numeric"
                                min={1}
                                value={time}
                                onChange={(e) => setMinutes(e.target.value)}
                                wrapperClassName="w-28 shrink-0"
                            />
                        </div>
                        {groups.length > 0 && (
                            <div className="flex flex-col items-start gap-1.5">
                                <span className={FIELD_LABEL}>Category</span>
                                <Segmented
                                    label="Category"
                                    value={group}
                                    onChange={setGroup}
                                    options={[
                                        ...groups.map((g) => ({ value: g._id, label: g.name })),
                                        { value: '', label: 'None' },
                                    ]}
                                />
                            </div>
                        )}
                        {error && (
                            <p role="alert" className="text-sm text-red-700">
                                {error}
                            </p>
                        )}
                        <div className="flex items-center justify-between gap-3">
                            <BarButton onClick={() => setNaming(false)} disabled={saving}>
                                Back to map
                            </BarButton>
                            <BarButton solid type="submit" disabled={saving || !validTime}>
                                {saving ? 'Saving…' : 'Save run'}
                            </BarButton>
                        </div>
                    </form>
                ) : (
                    <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-6 gap-y-3">
                        <p className="tabular-nums" aria-live="polite">
                            <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] text-neutral-950">
                                {plottedKm(distanceM)}
                            </span>
                            {drawn && (
                                <span className="ml-2.5 text-sm text-neutral-500">
                                    {laps > 1 && `${laps} laps · `}about {formatDuration(runMinutes(distanceM) * 60)}
                                </span>
                            )}
                        </p>
                        <Segmented
                            label="How to plot"
                            value={mode}
                            onChange={setMode}
                            options={[
                                { value: 'manual', label: 'Manual' },
                                { value: 'oneway', label: 'One way' },
                            ]}
                        />
                        <div className="flex w-full items-center gap-2 sm:w-auto">
                            <BarButton onClick={undo} disabled={points.length === 0}>
                                Undo
                            </BarButton>
                            <BarButton onClick={() => setPlot(EMPTY_PLOT)} disabled={points.length === 0}>
                                Clear
                            </BarButton>
                            {mode === 'manual' && canLap(plot) && (
                                <BarButton line onClick={() => setPlot(addLap)}>
                                    Lap
                                </BarButton>
                            )}
                            <BarButton solid onClick={() => setNaming(true)} disabled={!drawn} className="ml-auto">
                                Next
                            </BarButton>
                        </div>
                    </div>
                )}
            </div>

            <ConfirmModal
                open={confirmLeave}
                title="Leave without saving?"
                message="The run you’ve plotted will be lost."
                confirmLabel="Leave"
                danger
                onConfirm={onClose}
                onClose={() => setConfirmLeave(false)}
            />
        </div>,
        document.body
    )
}
