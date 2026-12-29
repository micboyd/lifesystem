import { useEffect, useMemo, useState } from 'react'
import { AreaRow, Bar, BarButton, FigureStrip, RowText, SectionTitle, Segmented, Tag } from '../Blok'
import Drawer from '../Drawer'
import Spinner from '../Spinner'
import EffortPicker from './EffortPicker'
import { useToast } from '../../context/ToastContext'
import { listLogs, updateLog } from '../../services/conditioningLogs'
import { listSessions } from '../../services/conditioning'
import { checkGarminRunsQuietly, listGarminRuns } from '../../services/garmin'
import { addDays, formatDateShort, todayKey } from '../../lib/calendar'
import { GROUP_HEX, useConditioningGroups } from '../../lib/conditioningGroups'
import {
    comparisons,
    effortsByGroup,
    hardest,
    kmText,
    NO_GROUP,
    recordsOf,
    speedText,
    type Comparison,
    type Effort,
    type RecordRun,
    type Verdict,
} from '../../lib/conditioningRecords'
import type { ConditioningLog, ConditioningSession } from '../../types'

const PLAIN = '#B5B5B5'
/** How far back to look for runs the watch hadn't synced when they were logged: the most one check covers. */
const LOOK_BACK_DAYS = 14
/** Hardest sessions shown before "Show all". */
const TOP = 5

const VERDICT: Record<Verdict, { label: string; tone: 'good' | 'grey' }> = {
    better: { label: 'Better', tone: 'good' },
    worse: { label: 'Tougher day', tone: 'grey' },
    same: { label: 'Same', tone: 'grey' },
    unclear: { label: 'Mixed', tone: 'grey' },
    unknown: { label: 'Can’t tell', tone: 'grey' },
}

/** "6:10/km · 152 bpm · score 84", with whatever is known. */
function figures(e: Effort): string {
    return [
        e.speed ? speedText(e.speed, e.sport) : null,
        e.avgHr ? `${Math.round(e.avgHr)} bpm` : null,
        e.score ? `score ${e.score.from === 'effort' ? '~' : ''}${Math.round(e.score.total)}` : null,
        `${Math.round(e.minutes)} min`,
    ]
        .filter(Boolean)
        .join(' · ')
}

/**
 * Fitness → History → Conditioning records. One conditioning category at a time: how repeated sessions
 * compare with last time, the records, and the hardest sessions ranked.
 */
export default function ConditioningRecords() {
    const toast = useToast()
    const groups = useConditioningGroups()
    const [logs, setLogs] = useState<ConditioningLog[] | null>(null)
    const [sessions, setSessions] = useState<ConditioningSession[]>([])
    const [runs, setRuns] = useState<RecordRun[]>([])
    const [failed, setFailed] = useState(false)
    const [noWatch, setNoWatch] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const [picked, setPicked] = useState<string | null>(null)
    const [all, setAll] = useState(false)
    const [openLog, setOpenLog] = useState<string | null>(null)
    const [openKey, setOpenKey] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        let live = true
        Promise.all([listLogs(), listSessions(), listGarminRuns().catch(() => null)])
            .then(([l, s, r]) => {
                if (!live) return
                setSessions(s)
                setRuns(r ?? [])
                setNoWatch(r === null)
                setLogs(l)
                // Attach any runs that reached Garmin after the session was logged, then load again.
                const today = todayKey()
                const from = addDays(today, 1 - LOOK_BACK_DAYS)
                if (l.some((x) => x.date >= from && x.category !== 'Recovery' && !x.garminActivity))
                    void checkGarminRunsQuietly(from, today).then((found) => {
                        if (live && found?.linked.length) setAttempt((n) => n + 1)
                    })
            })
            .catch(() => live && setFailed(true))
        return () => {
            live = false
        }
    }, [attempt])

    const byGroup = useMemo(() => effortsByGroup(logs ?? [], sessions, groups, runs), [logs, sessions, groups, runs])
    const options = useMemo(
        () => [
            ...groups.filter((g) => byGroup.has(g._id)).map((g) => ({ value: g._id, label: g.name })),
            ...(byGroup.has(NO_GROUP) ? [{ value: NO_GROUP, label: 'No category' }] : []),
        ],
        [groups, byGroup]
    )
    const current = options.find((o) => o.value === picked)?.value ?? options[0]?.value ?? NO_GROUP
    const efforts = useMemo(() => byGroup.get(current) ?? [], [byGroup, current])
    const ranked = useMemo(() => hardest(efforts), [efforts])
    const unranked = efforts.filter((e) => !e.score)
    const records = useMemo(() => recordsOf(efforts), [efforts])
    const compared = useMemo(() => comparisons(efforts), [efforts])

    const group = groups.find((g) => g._id === current)
    const color = group ? GROUP_HEX[group.color] : PLAIN
    const opened = efforts.find((e) => e.log._id === openLog) ?? null
    const openedPair = compared.find((c) => c.key === openKey) ?? null

    async function rate(e: Effort, rpe: number | null) {
        setSaving(true)
        try {
            const saved = await updateLog(e.log._id, { rpe })
            setLogs((prev) => prev?.map((l) => (l._id === saved._id ? saved : l)) ?? prev)
        } catch {
            toast.show('Could not save that. Please try again.', 'danger')
        } finally {
            setSaving(false)
        }
    }

    if (failed)
        return (
            <>
                <p className="text-neutral-700">Your sessions didn’t load.</p>
                <BarButton
                    className="mt-4"
                    onClick={() => {
                        setFailed(false)
                        setAttempt((n) => n + 1)
                    }}
                >
                    Try again
                </BarButton>
            </>
        )
    if (!logs)
        return (
            <div className="flex justify-center py-24">
                <Spinner />
            </div>
        )

    const top = ranked[0]?.score.total ?? 0
    return (
        <>
            {options.length === 0 ? (
                <p className="max-w-[560px] text-neutral-700">
                    Nothing to rank yet. Log a conditioning session and it will show here. Recovery sessions don’t count.
                </p>
            ) : (
                <>
                    <Segmented
                        label="Category"
                        value={current}
                        onChange={(v) => {
                            setPicked(v)
                            setAll(false)
                        }}
                        options={options}
                    />
                    {current === NO_GROUP && (
                        <p className="mt-3 text-[13px] text-neutral-600">
                            These sessions have no category. Set one on the session in Library → Conditioning.
                        </p>
                    )}
                    {noWatch && (
                        <p className="mt-3 text-[13px] text-neutral-600">
                            Your watch data didn’t load, so heart rate and pace are missing here.
                        </p>
                    )}

                    <section className="mt-10 sm:mt-12">
                        <SectionTitle>Then vs now</SectionTitle>
                        {compared.length === 0 ? (
                            <p className="mt-4 max-w-[560px] text-neutral-600">
                                Do the same session twice, start to finish, and the two are compared here.
                            </p>
                        ) : (
                            <div className="mt-5 flex flex-col gap-2">
                                {compared.map((c) => (
                                    <AreaRow key={c.key} color={color} onClick={() => setOpenKey(c.key)}>
                                        <span className="min-w-0 py-3">
                                            <RowText title={c.name} />
                                            <span className="mt-1 block text-[14px]">{c.line}</span>
                                            {c.next && <span className="block text-[13px] text-neutral-600">Next time: {c.next}</span>}
                                        </span>
                                        <Tag tone={VERDICT[c.verdict].tone}>{VERDICT[c.verdict].label}</Tag>
                                    </AreaRow>
                                ))}
                            </div>
                        )}
                    </section>

                    {records.length > 0 && (
                        <section className="mt-12 sm:mt-14">
                            <SectionTitle>Records</SectionTitle>
                            <div className="mt-6">
                                <FigureStrip
                                    figures={records.map((r) => ({
                                        label: r.label,
                                        value: r.value,
                                        note: `${formatDateShort(r.date)}${r.before ? `, was ${r.before.value}` : ''}`,
                                    }))}
                                />
                            </div>
                        </section>
                    )}

                    <section className="mt-12 sm:mt-14">
                        <SectionTitle>Hardest sessions</SectionTitle>
                        <p className="mt-2 max-w-[560px] text-[13px] text-neutral-600">
                            Minutes in each heart rate zone × the zone’s number. ~ means estimated from your effort rating.
                        </p>
                        {ranked.length > 0 && (
                            <ol className="mt-5 flex flex-col gap-2">
                                {(all ? ranked : ranked.slice(0, TOP)).map((e, i) => (
                                    <li key={e.log._id}>
                                        <AreaRow color={color} onClick={() => setOpenLog(e.log._id)}>
                                            <span className="min-w-0 py-3">
                                                <RowText title={`${i + 1}. ${e.name}`} meta={`${formatDateShort(e.date)} · ${Math.round(e.minutes)} min`} />
                                                <Bar pct={top ? (e.score.total / top) * 100 : 0} color={color} className="mt-2" />
                                            </span>
                                            <span className="pl-2 text-right tabular-nums">
                                                <span className="block text-[22px] leading-none tracking-[-0.02em]">
                                                    {e.score.from === 'effort' && '~'}
                                                    {Math.round(e.score.total)}
                                                </span>
                                                <span className="mt-1 block text-[12px] text-neutral-600">{e.score.perMin.toFixed(1)} a min</span>
                                            </span>
                                        </AreaRow>
                                    </li>
                                ))}
                            </ol>
                        )}
                        {ranked.length > TOP && (
                            <BarButton className="mt-3" onClick={() => setAll((v) => !v)}>
                                {all ? 'Show fewer' : `Show all ${ranked.length}`}
                            </BarButton>
                        )}
                        {unranked.length > 0 && (
                            <div className="mt-8">
                                <h3 className="font-medium">Not ranked</h3>
                                <p className="mt-1 text-[13px] text-neutral-600">No heart rate or effort rating. Tap one to rate it.</p>
                                <div className="mt-3 flex flex-col gap-2">
                                    {unranked.map((e) => (
                                        <AreaRow key={e.log._id} color={PLAIN} onClick={() => setOpenLog(e.log._id)}>
                                            <RowText title={e.name} meta={`${formatDateShort(e.date)} · ${Math.round(e.minutes)} min`} />
                                            <span className="text-[13px] text-neutral-600">Rate</span>
                                        </AreaRow>
                                    ))}
                                </div>
                            </div>
                        )}
                    </section>
                </>
            )}

            <Drawer open={!!opened} onClose={() => setOpenLog(null)} size="xl" title={opened?.name ?? 'Session'}>
                {opened && <EffortDetail effort={opened} color={color} saving={saving} onRate={(v) => void rate(opened, v)} />}
            </Drawer>
            <Drawer open={!!openedPair} onClose={() => setOpenKey(null)} size="xl" title={openedPair?.name ?? 'Session'}>
                {openedPair && <PairDetail pair={openedPair} />}
            </Drawer>
        </>
    )
}

/** Why a session scored what it did. */
function EffortDetail({ effort: e, color, saving, onRate }: { effort: Effort; color: string; saving: boolean; onRate: (v: number | null) => void }) {
    const most = Math.max(...(e.zoneS ?? [0]))
    return (
        <div className="flex flex-col gap-7">
            <FigureStrip
                cols={2}
                figures={[
                    { label: 'Score', value: e.score ? `${e.score.from === 'effort' ? '~' : ''}${Math.round(e.score.total)}` : '–', note: e.score ? `${e.score.perMin.toFixed(1)} a minute` : 'Not ranked' },
                    { label: 'Time', value: Math.round(e.minutes), unit: 'min', note: formatDateShort(e.date) },
                    ...(e.distanceM ? [{ label: 'Distance', value: kmText(e.distanceM), note: e.speed ? speedText(e.speed, e.sport) : undefined }] : []),
                    ...(e.avgHr ? [{ label: 'Average heart rate', value: Math.round(e.avgHr), unit: 'bpm' }] : []),
                ]}
            />
            {e.zoneS && (
                <div>
                    <h3 className="font-medium">Where the score came from</h3>
                    <table className="mt-3 w-full text-left tabular-nums">
                        <thead className="text-[12px] text-neutral-600">
                            <tr>
                                <th className="pb-2 font-normal">Zone</th>
                                <th className="w-1/3 pb-2 font-normal" aria-hidden="true" />
                                <th className="pb-2 text-right font-normal">Minutes</th>
                                <th className="pb-2 text-right font-normal">Points</th>
                            </tr>
                        </thead>
                        <tbody>
                            {e.zoneS.map((s, i) => (
                                <tr key={i}>
                                    <td className="py-1.5">{i + 1}</td>
                                    <td className="py-1.5" aria-hidden="true">
                                        <Bar pct={most ? (s / most) * 100 : 0} color={color} />
                                    </td>
                                    <td className="py-1.5 text-right">{(s / 60).toFixed(1)}</td>
                                    <td className="py-1.5 text-right">{((s / 60) * (i + 1)).toFixed(1)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {!e.zoneS && (
                <p className="text-neutral-600">
                    {e.score
                        ? `No heart rate for this one, so it’s estimated: half your effort rating (${e.log.rpe} of 10) × ${Math.round(e.minutes)} minutes.`
                        : 'No heart rate for this one. Rate how hard it felt to give it an estimated score.'}
                </p>
            )}
            <EffortPicker value={e.log.rpe ?? null} onChange={onRate} disabled={saving} />
        </div>
    )
}

/** Every go at one session, newest first. */
function PairDetail({ pair }: { pair: Comparison }) {
    return (
        <div className="flex flex-col gap-6">
            <div>
                <p className="text-[19px] leading-snug">{pair.line}</p>
                {pair.next && <p className="mt-2 text-neutral-600">Next time: {pair.next}</p>}
            </div>
            <div className="flex flex-col gap-2">
                {pair.all.map((e) => (
                    <div key={e.log._id} className={`bg-[#f4f4f4] px-4 py-3 ${e.cutShort ? 'text-neutral-600' : ''}`}>
                        <p className="flex justify-between gap-3 font-medium">
                            {formatDateShort(e.date)}
                            <span className="text-[13px] font-normal text-neutral-600">
                                {e === pair.now ? 'Now' : e === pair.then ? 'Then' : e.cutShort ? 'Cut short, not compared' : ''}
                            </span>
                        </p>
                        <p className="mt-0.5 text-[14px] tabular-nums">{figures(e)}</p>
                    </div>
                ))}
            </div>
        </div>
    )
}
