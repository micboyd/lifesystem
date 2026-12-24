/**
 * Training plan rules shared by the app, the importer and the MCP: which phase
 * a day falls in, which loads apply on a day, and what makes a plan's dates
 * hang together.
 */

export interface PhaseDates {
    name: string
    start?: string
    end?: string
}

export interface PlanLoad {
    /** The library exercise's id. */
    exercise: string
    label: string
    from: string
    to?: string
    weightKg?: number
    sets?: number
    reps?: number
    notes?: string
}

/** The phase a day falls in, if any dated phase covers it. */
export function phaseOn<P extends PhaseDates>(phases: readonly P[], date: string): P | null {
    return phases.find((p) => !!p.start && !!p.end && p.start <= date && date <= p.end) ?? null
}

/**
 * Each exercise's load on a day: the one with the latest `from` on or before
 * it, as long as its `to` hasn't passed. Keyed by exercise id.
 */
export function loadsOn<L extends PlanLoad>(loads: readonly L[], date: string, exercises?: readonly string[]): Map<string, L> {
    const want = exercises ? new Set(exercises) : null
    const out = new Map<string, L>()
    for (const l of loads) {
        if (want && !want.has(l.exercise)) continue
        if (l.from > date || (l.to && l.to < date)) continue
        const held = out.get(l.exercise)
        if (!held || l.from > held.from) out.set(l.exercise, l)
    }
    return out
}

/** "100 kg · 5 × 5" — a load as one line. */
export function loadText(l: Pick<PlanLoad, 'weightKg' | 'sets' | 'reps'>): string {
    const parts: string[] = []
    if (l.weightKg !== undefined) parts.push(`${Math.round(l.weightKg * 100) / 100} kg`)
    if (l.sets !== undefined && l.reps !== undefined) parts.push(`${l.sets} × ${l.reps}`)
    else if (l.sets !== undefined) parts.push(`${l.sets} sets`)
    else if (l.reps !== undefined) parts.push(`${l.reps} reps`)
    return parts.join(' · ')
}

export interface PlanShapeProblem {
    path: string
    message: string
}

/**
 * What must hold for a plan's dates: phases sit inside the plan, end on or
 * after they start and don't overlap; loads start inside the plan and don't
 * end before they start; one exercise doesn't have two loads from one day.
 */
export function checkPlanShape(plan: { start: string; end: string; phases: readonly PhaseDates[]; loads: readonly Pick<PlanLoad, 'label' | 'exercise' | 'from' | 'to'>[] }): PlanShapeProblem[] {
    const problems: PlanShapeProblem[] = []
    if (plan.end < plan.start) problems.push({ path: 'end', message: `The plan ends (${plan.end}) before it starts (${plan.start}).` })
    plan.phases.forEach((p, i) => {
        const path = `phases.${i}`
        if (!p.start !== !p.end) return problems.push({ path, message: `“${p.name}” needs both a start and an end, or neither.` })
        if (!p.start || !p.end) return
        if (p.end < p.start) return problems.push({ path, message: `“${p.name}” ends before it starts.` })
        if (p.start < plan.start || p.end > plan.end) problems.push({ path, message: `“${p.name}” (${p.start} to ${p.end}) is outside the plan (${plan.start} to ${plan.end}).` })
    })
    const dated = plan.phases.map((p, i) => ({ p, i })).filter(({ p }) => p.start && p.end && p.start <= p.end!)
    dated.sort((a, b) => a.p.start!.localeCompare(b.p.start!))
    for (let k = 1; k < dated.length; k++) {
        const prev = dated[k - 1].p
        const cur = dated[k]
        if (cur.p.start! <= prev.end!) problems.push({ path: `phases.${cur.i}`, message: `“${cur.p.name}” starts ${cur.p.start}, before “${prev.name}” ends (${prev.end}).` })
    }
    const seen = new Set<string>()
    plan.loads.forEach((l, i) => {
        const path = `loads.${i}`
        if (l.to && l.to < l.from) problems.push({ path, message: `The ${l.label} load ends before it starts.` })
        if (l.from < plan.start || l.from > plan.end) problems.push({ path, message: `The ${l.label} load starts ${l.from}, outside the plan (${plan.start} to ${plan.end}).` })
        const k = `${l.exercise}|${l.from}`
        if (seen.has(k)) problems.push({ path, message: `${l.label} has two loads from ${l.from}.` })
        seen.add(k)
    })
    return problems
}
