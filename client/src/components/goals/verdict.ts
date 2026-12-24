import type { GoalVerdict } from '@adminlife/shared/goals/read'

/** How each verdict reads on a tag: the same words the MCP uses, said plainly. */
export const VERDICT: Record<GoalVerdict, { label: string; tone: 'done' | 'good' | 'warn' | 'bad' | 'grey' }> = {
    done: { label: 'Done', tone: 'done' },
    on_track: { label: 'On track', tone: 'good' },
    at_risk: { label: 'At risk', tone: 'warn' },
    missed: { label: 'Missed', tone: 'bad' },
    no_data: { label: 'Not enough data', tone: 'grey' },
}
