import { useEffect, useState } from 'react'
import { GOAL_TIERS, TIER_LABEL, readTier, tierWarning, type GoalTier } from '@adminlife/shared/goals/tiers'
import type { GoalView } from '@adminlife/shared/goals/read'
import Select from '../Select'
import { listAllGoals } from '../../services/goals'

const OPTIONS = [
    { value: '', label: TIER_LABEL.supporting },
    ...GOAL_TIERS.map((t) => ({ value: t as string, label: TIER_LABEL[t] })),
]

/**
 * Picks a goal's tier. When that puts more active goals in the tier than it
 * aims for, across life and fitness, a gentle note says so; it never stops a save.
 */
export default function TierField({
    value,
    onChange,
    goal,
    className,
}: {
    value: GoalTier | null
    onChange: (tier: GoalTier | null) => void
    /** The goal being tiered. No id for a new one; one that isn't active never warns. */
    goal: { id?: string; name: string; active: boolean }
    className?: string
}) {
    const [goals, setGoals] = useState<GoalView[]>([])
    useEffect(() => {
        let live = true
        // Without the list there's just no note.
        listAllGoals()
            .then((v) => live && setGoals(v.goals))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [])

    const others = goals.filter((g) => g.status === 'active' && g.tier === value && g.id !== goal.id)
    const warning = goal.active ? tierWarning(value, [...others.map((g) => g.name), goal.name]) : null

    return (
        <div className={className}>
            <Select label="Tier" options={OPTIONS} value={value ?? ''} onChange={(v) => onChange(readTier(v))} />
            {warning && (
                <p role="status" className="mt-2 bg-[#f4f4f4] px-3 py-2.5 text-[13px] leading-snug text-neutral-700">
                    {warning}
                </p>
            )}
        </div>
    )
}
