import type { Tier } from '../../lib/fitnessCoach'

/** Each level's tag tone and colour, shared by the Coach page and its report. Show `label`, not the tier itself: Poor reads as Building. */
export const TIER_STYLE: Record<Tier | 'none', { tone: 'good' | 'warn' | 'bad' | 'grey' | 'done'; label: string; color: string }> = {
    Poor: { tone: 'warn', label: 'Building', color: '#b07a2a' },
    Fair: { tone: 'grey', label: 'Fair', color: '#7d8f5a' },
    Good: { tone: 'good', label: 'Good', color: '#2f5a44' },
    Excellent: { tone: 'done', label: 'Excellent', color: '#111111' },
    none: { tone: 'grey', label: 'Not enough data', color: '#bdbdbd' },
}
