import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { listStarlingFlow } from '../../services/finances'
import { addDays, todayKey } from '../../lib/calendar'
import { monthOf } from '../../lib/budget'
import { categoryLabel, shiftMonth } from '../../lib/monthStatement'
import { splitSpend } from '../../lib/spendSplit'
import { formatMoney } from '../../lib/money'
import { useMoneyHidden } from '../useMoneyHidden'
import type { StarlingSpendItem } from '../../types'

/** How many of the month's spends the column lists. */
const SHOW = 14

/** "Today", "Yesterday", "Mon", or "12 Nov" further back. */
function whenLabel(date: string, today: string): string {
    if (date === today) return 'Today'
    if (date === addDays(today, -1)) return 'Yesterday'
    const d = new Date(`${date}T00:00:00`)
    if (date > addDays(today, -7)) return d.toLocaleDateString('en-GB', { weekday: 'short' })
    return `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`
}

/**
 * The money module's right-hand column: this month's payments straight from
 * the bank, newest first, with the month's total so far.
 */
export default function RecentSpends() {
    useMoneyHidden() // re-render when money is hidden/shown
    const today = todayKey()
    const month = monthOf(today)
    const [state, setState] = useState<StarlingSpendItem[] | 'error' | null>(null)

    useEffect(() => {
        let active = true
        // The same range the Statement asks for, so the two share one read of the bank.
        listStarlingFlow(`${shiftMonth(month, -1)}-01`, today)
            .then((flow) => active && setState(flow.out.filter((t) => t.date.startsWith(month))))
            .catch(() => active && setState('error'))
        return () => {
            active = false
        }
    }, [month, today])

    const spends = useMemo(() => (Array.isArray(state) ? state : []), [state])
    const recent = useMemo(() => [...spends].sort((a, b) => b.time.localeCompare(a.time)).slice(0, SHOW), [spends])
    const [everyday, bills, other] = useMemo(() => splitSpend(spends), [spends])

    return (
        <section aria-labelledby="recent-h" className="flex min-h-0 flex-col">
            <div className="flex items-baseline justify-between gap-3">
                <h2 id="recent-h" className="text-sm font-semibold text-neutral-900">
                    Recent spending
                </h2>
                <Link to="/finances/statement" className="-my-3 inline-flex min-h-10 items-center text-[12px] font-medium text-neutral-500 hover:text-neutral-900">
                    Statement
                </Link>
            </div>
            {Array.isArray(state) && (
                <p className="mt-1 text-[12px] text-neutral-500">
                    <span className="tabular-nums text-neutral-900">{formatMoney(everyday.total)}</span> everyday this month, plus{' '}
                    <span className="tabular-nums text-neutral-900">{formatMoney(bills.total)}</span> bills
                    {other.total > 0 && (
                        <>
                            {' '}
                            and <span className="tabular-nums text-neutral-900">{formatMoney(other.total)}</span> transfers and one-offs
                        </>
                    )}
                </p>
            )}

            {state === null ? (
                <p className="mt-4 text-[13px] text-neutral-500">Loading…</p>
            ) : state === 'error' ? (
                <p className="mt-4 text-[13px] text-neutral-500">Couldn’t load your payments. Try again in a minute.</p>
            ) : recent.length === 0 ? (
                <p className="mt-4 border-t border-hairline py-4 text-[13px] text-neutral-500">Nothing spent this month yet.</p>
            ) : (
                <ul className="mt-4">
                    {recent.map((s) => (
                        <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-t border-hairline py-2.5">
                            <span className="truncate text-[13px] font-medium text-neutral-900">
                                {s.merchant ?? 'Payment'}
                            </span>
                            <span className="text-right text-[13px] tabular-nums text-neutral-900">{formatMoney(s.amount)}</span>
                            <span className="truncate text-[12px] text-neutral-500">{categoryLabel(s.category)}</span>
                            <span className="nums text-right text-[12px] text-neutral-500">{whenLabel(s.date, today)}</span>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}
