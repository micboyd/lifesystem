import { useState } from 'react'
import { CAPS, Segmented, Tag } from '../Blok'
import { TIER_STYLE } from './tierStyle'
import { TIERS, eta, type Consistency, type OverallReport, type Tier } from '../../lib/fitnessCoach'

const CONSISTENCY: { value: Consistency; label: string }[] = [
    { value: 'full', label: 'If you do it all' },
    { value: 'half', label: 'If you do half' },
]

/**
 * The Coach report, at the top of the Progress tab: where you stand overall,
 * how each area rates, and how long each level would take, at full consistency
 * or about half. Read-only; every figure comes from buildOverallReport.
 */
export default function CoachReportPanel({ report: r }: { report: OverallReport }) {
    const [by, setBy] = useState<Consistency>('full')
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0)
    const fa = r.fitnessAge

    return (
        <div className="flex flex-col gap-9">
            {/* Where you are */}
            <section aria-labelledby="coach-report">
                <h2 id="coach-report" className={`${CAPS} text-neutral-600`}>
                    Your fitness report
                </h2>
                <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-2">
                    <span className="text-[40px] leading-none tracking-[-0.03em] sm:text-[48px]">{TIER_STYLE[r.level].label}</span>
                    <span className="text-[15px] text-neutral-600">Score: {r.score} out of 100</span>
                </div>
                <p className="mt-3 max-w-[60ch] text-[16px] leading-snug">{r.headline}</p>

                <div className="mt-5 flex h-3 w-full overflow-hidden" aria-label="Areas by level">
                    {TIERS.map((t) =>
                        r.counts[t] ? (
                            <span
                                key={t}
                                style={{ width: `${(100 * r.counts[t]) / total}%`, background: TIER_STYLE[t].color }}
                                title={`${TIER_STYLE[t].label}: ${r.counts[t]}`}
                            />
                        ) : null
                    )}
                </div>
                <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-neutral-600">
                    {TIERS.map((t) => (
                        <span key={t} className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5" style={{ background: TIER_STYLE[t].color }} aria-hidden="true" />
                            {TIER_STYLE[t].label} {r.counts[t]}
                        </span>
                    ))}
                </p>

                <dl className={`mt-6 grid grid-cols-2 gap-3 ${fa ? 'max-sm:*:last:col-span-2' : ''} sm:grid-cols-3 sm:gap-4`}>
                    {fa && (
                        <Stat
                            label="Fitness age"
                            value={fa.now.toFixed(1)}
                            note={fa.achievable !== null ? `Could be ${fa.achievable.toFixed(1)}` : undefined}
                        />
                    )}
                    <Stat
                        label="Good overall in"
                        value={r.level === 'Good' || r.level === 'Excellent' ? 'Now' : eta(r.overall.Good.full)}
                        note={r.level === 'Good' || r.level === 'Excellent' ? undefined : `${eta(r.overall.Good.half)} if you do half`}
                    />
                    <Stat
                        label="Excellent overall in"
                        value={r.level === 'Excellent' ? 'Now' : eta(r.overall.Excellent.full)}
                        note={r.level === 'Excellent' ? undefined : `${eta(r.overall.Excellent.half)} if you do half`}
                    />
                </dl>
            </section>

            {(r.strengths.length > 0 || r.weakest.length > 0) && (
                <section className="grid gap-5 sm:grid-cols-2">
                    {r.strengths.length > 0 && (
                        <div>
                            <p className={`${CAPS} text-neutral-600`}>Going well</p>
                            <p className="mt-2 text-[15px] leading-snug">{r.strengths.join(', ')}</p>
                        </div>
                    )}
                    {r.weakest.length > 0 && (
                        <div>
                            <p className={`${CAPS} text-neutral-600`}>Room to grow</p>
                            <p className="mt-2 text-[15px] leading-snug">{r.weakest.join(', ')}</p>
                        </div>
                    )}
                </section>
            )}

            {/* Over time: a step per checkpoint, the overall level, then what moves up, grouped by the level it reaches */}
            <section>
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className={`${CAPS} text-neutral-600`}>Where you could be</p>
                    <Segmented<Consistency> label="How much of the plan you do" value={by} onChange={setBy} options={CONSISTENCY} />
                </div>
                <ol className="mt-5 flex flex-col">
                    {r.projection[by].map((cp, i, all) => {
                        const prev = i > 0 ? all[i - 1] : null
                        const levelUp = prev !== null && cp.level !== prev.level
                        const last = i === all.length - 1
                        const groups = ([...TIERS].reverse() as Tier[])
                            .map((t) => ({ tier: t, names: cp.moves.filter((m) => m.to === t).map((m) => m.title) }))
                            .filter((g) => g.names.length)
                        return (
                            <li key={cp.label} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-3">
                                {/* The timeline: a dot in the overall level's colour, a line down to the next */}
                                <span className="flex h-full flex-col items-center" aria-hidden="true">
                                    <span
                                        className="mt-1.5 h-3 w-3 shrink-0"
                                        style={{ background: TIER_STYLE[cp.level].color }}
                                    />
                                    {!last && <span className="mt-1 w-px flex-1 bg-neutral-300" />}
                                </span>
                                <div className={last ? '' : 'pb-6'}>
                                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <span className="text-[16px] font-medium">
                                            {cp.weeks === 0 ? 'Now' : `In ${cp.label}`}
                                        </span>
                                        <Tag tone={TIER_STYLE[cp.level].tone}>{TIER_STYLE[cp.level].label} overall</Tag>
                                        {levelUp && (
                                            <span className="text-[13px] font-medium text-[#2f5a44]">
                                                <i className="fa-solid fa-arrow-up mr-1 text-[11px]" aria-hidden="true" />
                                                Up from {TIER_STYLE[prev!.level].label}
                                            </span>
                                        )}
                                    </p>
                                    {cp.weeks === 0 ? (
                                        <p className="mt-1 text-[14px] text-neutral-600">Where you are today.</p>
                                    ) : groups.length === 0 ? (
                                        <p className="mt-1 text-[14px] text-neutral-600">No areas move up a level.</p>
                                    ) : (
                                        <dl className="mt-2.5 flex flex-col gap-2">
                                            <p className="text-[12px] text-neutral-500">Moves up to:</p>
                                            {groups.map((g) => (
                                                <div
                                                    key={g.tier}
                                                    className="grid grid-cols-[84px_minmax(0,1fr)] items-baseline gap-x-3"
                                                >
                                                    <dt>
                                                        <Tag tone={TIER_STYLE[g.tier].tone}>{g.tier}</Tag>
                                                    </dt>
                                                    <dd className="text-[14px] leading-snug text-neutral-900">
                                                        {g.names.join(', ')}
                                                    </dd>
                                                </div>
                                            ))}
                                        </dl>
                                    )}
                                </div>
                            </li>
                        )
                    })}
                </ol>
            </section>

            {/* Each area: the times at a glance; each area's own panel has the detail */}
            <details className="group">
                <summary className={`${CAPS} flex min-h-11 cursor-pointer list-none items-center gap-2 text-neutral-600`}>
                    <i className="fa-solid fa-chevron-right text-[10px] transition-transform group-open:rotate-90" aria-hidden />
                    How long each area takes ({by === 'full' ? 'if you do it all' : 'if you do half'})
                </summary>
                <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-[14px]">
                        <thead>
                            <tr className="text-[12px] text-neutral-500">
                                <th className="pb-2 font-normal">Area</th>
                                <th className="pb-2 font-normal">Now</th>
                                <th className="pb-2 text-right font-normal">Fair</th>
                                <th className="pb-2 text-right font-normal">Good</th>
                                <th className="pb-2 text-right font-normal">Excellent</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline border-t border-hairline">
                            {[...r.rows]
                                .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier))
                                .map((row) => (
                                    <tr key={row.key}>
                                        <td className="py-2.5 pr-2">
                                            {row.title}
                                            <span className="block text-[12px] text-neutral-500">
                                                {row.value}
                                                {row.unit ? ` ${row.unit}` : ''}
                                            </span>
                                        </td>
                                        <td className="py-2.5 pr-2">
                                            <Tag tone={TIER_STYLE[row.tier].tone}>{TIER_STYLE[row.tier].label}</Tag>
                                        </td>
                                        {(['Fair', 'Good', 'Excellent'] as const).map((t) => {
                                            const w = row.to[t][by]
                                            return (
                                                <td key={t} className="py-2.5 text-right">
                                                    {w === 0 ? <span className="text-[#2f5a44]">✓</span> : eta(w)}
                                                </td>
                                            )
                                        })}
                                    </tr>
                                ))}
                        </tbody>
                    </table>
                </div>
            </details>

            {r.assumptions.length > 0 && (
                <details className="group -mt-5">
                    <summary className={`${CAPS} flex min-h-11 cursor-pointer list-none items-center gap-2 text-neutral-600`}>
                        <i className="fa-solid fa-chevron-right text-[10px] transition-transform group-open:rotate-90" aria-hidden />
                        About these times
                    </summary>
                    <p className="mt-2 text-[13px] leading-relaxed text-neutral-600">
                        Rough guides, not promises. Illness, holidays and busy weeks will slow things down.
                    </p>
                    <ul className="mt-3 flex flex-col gap-1.5 text-[12px] leading-relaxed text-neutral-500">
                        {r.assumptions.map((a) => (
                            <li key={a.title}>
                                <span className="font-medium text-neutral-700">{a.title}:</span> {a.text}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </div>
    )
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
    return (
        <div className="bg-[#f7f7f7] p-4">
            <dt className="text-[13px] text-neutral-600">{label}</dt>
            <dd className="mt-1 text-[26px] leading-none tracking-[-0.02em]">{value}</dd>
            {note && <dd className="mt-1.5 text-[12px] text-neutral-600">{note}</dd>}
        </div>
    )
}
