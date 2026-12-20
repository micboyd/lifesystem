import type { Tier } from '../../lib/fitnessCoach'

/** Each level's tag tone and colour, shared by the Coach page and its report. */
export const TIER_STYLE: Record<Tier | 'none', { tone: 'good' | 'warn' | 'bad' | 'grey' | 'done'; label: string; color: string }> = {
    Poor: { tone: 'bad', label: 'Poor', color: '#8e3b46' },
    Fair: { tone: 'warn', label: 'Fair', color: '#b07a2a' },
    Good: { tone: 'good', label: 'Good', color: '#2f5a44' },
    Excellent: { tone: 'done', label: 'Excellent', color: '#111111' },
    none: { tone: 'grey', label: 'Not enough data', color: '#bdbdbd' },
}
