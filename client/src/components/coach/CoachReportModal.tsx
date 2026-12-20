import { useState } from 'react'
import Modal from '../Modal'
import { BarButton, CAPS, Segmented, Tag } from '../Blok'
import { TIER_STYLE } from './tierStyle'
import { TIERS, eta, type Consistency, type OverallReport } from '../../lib/fitnessCoach'

const CONSISTENCY: { value: Consistency; label: string }[] = [
    { value: 'full', label: 'If you do it all' },
    { value: 'half', label: 'If you do half' },
]

/**
 * The Coach report: where you stand overall, how each area rates, and how long
 * each level would take, at full consistency or about half. Read-only; every
 * figure comes from buildOverallReport.
 */
export default function CoachReportModal({
    open,
    onClose,
    report: r,
}: {
    open: boolean
    onClose: () => void
    report: OverallReport
}) {
    const [by, setBy] = useState<Consistency>('full')
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0)
    const fa = r.fitnessAge

    return (
        <Modal
            open={open}
            onClose={onClose}
            title="Your fitness report"
            size="xl"
            footer={
                <div className="flex w-full justify-end">
                    <BarButton onClick={onClose}>Close</BarButton>
                </div>
            }
        >
            <div className="flex flex-col gap-9 pb-2">
                {/* Where you are */}
                <section>
                    <p className={`${CAPS} text-neutral-600`}>Today</p>
                    <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-2">
                        <span className="text-[40px] leading-none tracking-[-0.03em] sm:text-[48px]">{r.level}</span>
                        <span className="text-[15px] text-neutral-600">Score: {r.score} out of 100</span>
                    </div>
                    <p className="mt-3 max-w-[60ch] text-[16px] leading-snug">{r.headline}</p>

                    <div className="mt-5 flex h-3 w-full overflow-hidden" aria-label="Areas by level">
                        {TIERS.map((t) =>
                            r.counts[t] ? (
                                <span
                                    key={t}
                                    style={{ width: `${(100 * r.counts[t]) / total}%`, background: TIER_STYLE[t].color }}
                                    title={`${t}: ${r.counts[t]}`}
                                />
                            ) : null
                        )}
                    </div>
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-neutral-600">
                        {TIERS.map((t) => (
                            <span key={t} className="flex items-center gap-1.5">
                                <span className="h-2.5 w-2.5" style={{ background: TIER_STYLE[t].color }} aria-hidden="true" />
                                {t} {r.counts[t]}
                            </span>
                        ))}
                    </p>

                    <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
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
                                <p className={`${CAPS} text-neutral-600`}>Needs work</p>
                                <p className="mt-2 text-[15px] leading-snug">{r.weakest.join(', ')}</p>
                            </div>
                        )}
                    </section>
                )}

                {/* Over time */}
                <section>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className={`${CAPS} text-neutral-600`}>Where you could be</p>
                        <Segmented<Consistency> label="How much of the plan you do" value={by} onChange={setBy} options={CONSISTENCY} />
                    </div>
                    <ol className="mt-4 flex flex-col divide-y divide-hairline border-y border-hairline">
                        {r.projection[by].map((cp) => (
                            <li key={cp.label} className="grid grid-cols-[88px_1fr] gap-3 py-3 sm:grid-cols-[110px_120px_1fr]">
                                <span className="text-[14px] font-medium">{cp.label}</span>
                                <span className="flex items-center gap-2">
                                    <Tag tone={TIER_STYLE[cp.level].tone}>{cp.level}</Tag>
                                </span>
                                <span className="col-span-2 text-[13px] leading-snug text-neutral-700 sm:col-span-1">
                                    {cp.weeks === 0
                                        ? 'Today'
                                        : cp.gains.length
                                          ? cp.gains.join(' · ')
                                          : 'No change'}
                                </span>
                            </li>
                        ))}
                    </ol>
                </section>

                {/* Each area */}
                <section>
                    <p className={`${CAPS} text-neutral-600`}>
                        How long each area takes ({by === 'full' ? 'if you do it all' : 'if you do half'})
                    </p>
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
                                                <Tag tone={TIER_STYLE[row.tier].tone}>{row.tier}</Tag>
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
                </section>

                {r.assumptions.length > 0 && (
                    <section>
                        <p className={`${CAPS} text-neutral-600`}>About these times</p>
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
                    </section>
                )}
            </div>
        </Modal>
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
