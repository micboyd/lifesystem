import { FigureStrip, PageHero } from '../components/Blok'
import { useEffect, useState } from 'react'
import Spinner from '../components/Spinner'
import EmptyState from '../components/EmptyState'
import { Card } from '../components/Card'
import { listStarlingSpaces } from '../services/finances'
import { formatAmount } from '../lib/money'
import { useMoneyHidden } from '../components/useMoneyHidden'
import type { StarlingSpace } from '../types'

const fmt = formatAmount

function SpaceCard({ space }: { space: StarlingSpace }) {
    const isSpending = space.type === 'spending'
    return (
        // Phones: one compact row — icon, name, balance. The type badge only
        // repeats the section heading, so it waits for the wider card.
        <Card hover={false} className="flex items-center gap-4 sm:flex-col sm:items-stretch sm:gap-5">
            <div className="flex shrink-0 items-center justify-between gap-3">
                <span
                    className={[
                        'grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm',
                        isSpending ? 'bg-indigo-100 text-indigo-600' : 'bg-emerald-100 text-emerald-600',
                    ].join(' ')}
                >
                    <i className={`fa-solid ${isSpending ? 'fa-credit-card' : 'fa-piggy-bank'}`} aria-hidden="true" />
                </span>
                <span className="hidden shrink-0 rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600 sm:inline">
                    {isSpending ? 'Spending' : 'Savings'}
                </span>
            </div>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3 sm:block">
                <p className="truncate text-base font-bold tracking-tight text-neutral-900">{space.name}</p>
                <p className="shrink-0 text-lg font-bold tabular-nums tracking-tight text-neutral-900 sm:mt-1 sm:text-2xl">
                    £{fmt(space.balance)}
                </p>
            </div>
        </Card>
    )
}

/** Read-only visual overview of every Starling Space and its current balance. */
export default function Spaces() {
    useMoneyHidden() // re-render this subtree when money is hidden/shown
    const [loading, setLoading] = useState(true)
    const [spaces, setSpaces] = useState<StarlingSpace[]>([])
    const [configured, setConfigured] = useState(true)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let active = true
        listStarlingSpaces()
            .then((s) => {
                if (!active) return
                setSpaces(s)
                setConfigured(true)
                setError(null)
            })
            .catch((err) => {
                if (!active) return
                if (err?.response?.status === 501) {
                    setConfigured(false)
                } else {
                    setError(err?.response?.data?.message ?? 'Check the access token is still valid, then reload this page.')
                }
            })
            .finally(() => active && setLoading(false))
        return () => {
            active = false
        }
    }, [])

    if (loading) {
        return (
            <div className="grid place-items-center py-16">
                <Spinner />
            </div>
        )
    }

    if (!configured) {
        return (
            <EmptyState
                icon="fa-solid fa-building-columns"
                title="Starling isn't connected"
                description="Add a Starling access token on the server to see your spaces here."
            />
        )
    }

    if (error) {
        return (
            <EmptyState
                icon="fa-solid fa-triangle-exclamation"
                title="Couldn't reach Starling"
                description={error}
            />
        )
    }

    if (spaces.length === 0) {
        return (
            <EmptyState
                icon="fa-solid fa-building-columns"
                title="No spaces found"
                description="Nothing showed up on your Starling account."
            />
        )
    }

    const spending = spaces.filter((s) => s.type === 'spending')
    const savings = spaces.filter((s) => s.type === 'savings')
    const total = spaces.reduce((sum, s) => sum + s.balance, 0)

    return (
        <>
            <PageHero eyebrow={`Starling spaces · £${fmt(total)} put aside`} title="Spaces" />
            <div className="mb-10 mt-6 sm:mt-8">
                <FigureStrip
                    figures={[
                        { label: 'Put aside', value: `£${fmt(total)}`, note: `${spaces.length} space${spaces.length === 1 ? '' : 's'}` },
                        { label: 'Spending spaces', value: `£${fmt(spending.reduce((n, x) => n + x.balance, 0))}`, note: `${spending.length} space${spending.length === 1 ? '' : 's'}` },
                        { label: 'Savings spaces', value: `£${fmt(savings.reduce((n, x) => n + x.balance, 0))}`, note: `${savings.length} space${savings.length === 1 ? '' : 's'}` },
                    ]}
                    cols={3}
                />
            </div>

            {spending.length > 0 && (
                <section className="mb-8">
                    <h2 className="mb-3.5 text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]">
                        Spending spaces
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                        {spending.map((s) => (
                            <SpaceCard key={s.id} space={s} />
                        ))}
                    </div>
                </section>
            )}

            {savings.length > 0 && (
                <section>
                    <h2 className="mb-3.5 text-[24px] font-normal leading-[1.1] tracking-[-0.025em] sm:text-[30px]">
                        Savings goals
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                        {savings.map((s) => (
                            <SpaceCard key={s.id} space={s} />
                        ))}
                    </div>
                </section>
            )}
        </>
    )
}
