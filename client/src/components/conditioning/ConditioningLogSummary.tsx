import { useMemo } from 'react'
import { ConditioningSummary } from '../ConditioningLogDrawer'
import { todayKey } from '../../lib/calendar'
import { formatLogDate } from '../../lib/logFilters'
import { allInPhases } from '../../lib/phases'
import type { Checkpoint, ConditioningCategory, ConditioningLog, ConditioningSession, RoundProgress } from '../../types'

const CATEGORY_META: Record<ConditioningCategory, string> = {
    HIIT: 'bg-rose-50 text-rose-700 ring-rose-600/20',
    Cardio: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    Endurance: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
    Mobility: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    Recovery: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
}

function CategoryChip({ category }: { category: ConditioningCategory }) {
    return (
        <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${CATEGORY_META[category]}`}
        >
            {category}
        </span>
    )
}

/**
 * Completed-round tallies as chips — green once a part was finished. `hidden`
 * trails a "+N more" marker for the rounds a collapsed row is holding back.
 */
function RoundChips({
    rounds,
    hidden = 0,
    className = '',
}: {
    rounds: RoundProgress[]
    hidden?: number
    className?: string
}) {
    return (
        <div className={`flex flex-wrap gap-1.5 ${className}`}>
            {rounds.map((r, i) => {
                const done = r.done >= r.target
                return (
                    <span
                        key={i}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                            done
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                                : 'bg-neutral-50 text-neutral-600 ring-neutral-300'
                        }`}
                    >
                        <i
                            className={`fa-solid ${done ? 'fa-check' : 'fa-repeat'} text-[9px]`}
                            aria-hidden="true"
                        />
                        {r.name} {r.done}/{r.target}
                    </span>
                )
            })}
            {hidden > 0 && (
                <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium text-neutral-500">
                    +{hidden} more
                </span>
            )}
        </div>
    )
}

/**
 * The body of a logged session's recap — the day, minutes, effort and notes,
 * then the library session it came from with what was ticked off. Shared by
 * the Sessions log and the planner's drawer for a done session.
 */
export function ConditioningLogSummary({
    log,
    session: source,
    showDate = true,
}: {
    log: ConditioningLog
    /** The library session behind the log, or null once it's been deleted. */
    session: ConditioningSession | null
    /** The day as a heading. Off where the drawer already says the day. */
    showDate?: boolean
}) {
    // Map the snapshotted tallies back onto the session's parts by name, so the
    // recap shows which reps were ticked off against each part.
    const counts = useMemo(() => {
        const out: Record<number, number> = {}
        if (!source || !log.rounds) return out
        allInPhases(source).forEach((part, i) => {
            const hit = log.rounds!.find((r) => r.name === part.name)
            if (hit) out[i] = hit.done
        })
        return out
    }, [source, log])

    const completedAt = source ? checkpointTimes(source, log.checkpoints) : undefined

    return (
        <div className="flex flex-col gap-7">
            {/* Parts and minutes are in the summary's strip when the session is known;
                the header adds only what the strip doesn't. */}
            {(() => {
                const sub = [
                    ...(source ? [] : [`${log.duration} min`]),
                    ...(log.rpe != null ? [`RPE ${log.rpe}`] : []),
                ].join(' · ')
                if (!showDate && !sub) return null
                return (
                    <header>
                        {showDate && (
                            <h3 className="text-2xl font-semibold tracking-[-0.02em] text-neutral-900">
                                {formatLogDate(log.date, todayKey())}
                            </h3>
                        )}
                        {sub && (
                            <p className={`${showDate ? 'mt-1 ' : ''}text-sm text-neutral-500`}>{sub}</p>
                        )}
                    </header>
                )
            })()}

            {source ? (
                <ConditioningSummary
                    session={source}
                    completedAt={completedAt ?? {}}
                    counts={counts}
                    duration={log.duration}
                    // A quick "Mark as done", or a watch run matched to it — the run
                    // covers the whole plan, so every part counts as done.
                    allDone={
                        !!log.garminActivity ||
                        !completedAt ||
                        Object.keys(completedAt).length === 0
                    }
                />
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        <CategoryChip category={log.category} />
                    </div>
                    {log.rounds && log.rounds.length > 0 && (
                        <section>
                            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">
                                Rounds completed
                            </p>
                            <RoundChips rounds={log.rounds} />
                        </section>
                    )}
                    <p className="text-sm text-neutral-500">
                        This session is no longer in your Session Library, so its parts,
                        reps and pacing can&apos;t be shown.
                    </p>
                </div>
            )}

            {log.notes && (
                <div className="flex flex-col gap-1.5">
                    <p className="text-[13px] font-medium text-neutral-700">Notes</p>
                    <p className="whitespace-pre-wrap rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-700">
                        {log.notes}
                    </p>
                </div>
            )}
        </div>
    )
}

/**
 * When each of the session's parts was completed (ms), by part index — read
 * from the log's snapshot, keeping only entries whose part still sits at the
 * same place under the same name (the session may have been edited since).
 */
function checkpointTimes(
    session: ConditioningSession,
    checkpoints: Checkpoint[] | undefined
): Record<number, number> | undefined {
    if (!checkpoints?.length) return undefined
    const parts = allInPhases(session)
    const out: Record<number, number> = {}
    checkpoints.forEach((c, i) => {
        if (c.completedAt && parts[i]?.name === c.name) out[i] = Date.parse(c.completedAt)
    })
    return out
}
