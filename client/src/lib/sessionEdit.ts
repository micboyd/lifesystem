/**
 * Editing a conditioning session: the form's working copy of its sections, and
 * the way back to what's saved.
 *
 * Two things differ from the stored shape. Identical reps in a row are one
 * block with a `times`, so "10 × run / walk" is edited once, not ten times. And
 * nobody types start and end minutes: a section is as long as its reps add up
 * to (or the length it's given, when they can't be added up), and the sections
 * run one after another.
 */
import { SESSION_PHASES, type Phased, type RepEffort, type SessionPart, type SessionPhase, type SessionRep } from '../types'
import { mapPhases } from './phases'
import { partReps, repGroups, repSeconds } from './sessionReps'

/** The most reps one section can hold — the server's cap (sessionReps.ts MAX_REPS). */
export const MAX_SECTION_REPS = 100

/** One row of a section: a rep, and how many times it's done. */
export interface Block {
    key: string
    times: number
    rep: SessionRep
}

export interface Section {
    key: string
    name: string
    detail: string
    blocks: Block[]
    /** A length set by hand, in minutes. Absent: worked out from the reps. */
    minutes?: number
    /** What was saved, for the fields the form doesn't show. */
    source?: SessionPart
}

export type Plan = Phased<Section>

let seq = 0
const nextKey = () => `edit-${seq++}`

export function newBlock(rep: SessionRep = { do: '' }, times = 1): Block {
    return { key: nextKey(), times, rep }
}

/** A starting point for an interval set, to change the numbers of. */
export function newIntervals(): Block {
    return newBlock({ do: 'Run', seconds: 60, rest: { do: 'Walk', seconds: 60 } }, 6)
}

export function newSection(): Section {
    return { key: nextKey(), name: '', detail: '', blocks: [newBlock()] }
}

export function copyBlock(b: Block): Block {
    return { ...b, key: nextKey() }
}

export function copySection(s: Section): Section {
    return { ...s, key: nextKey(), blocks: s.blocks.map(copyBlock) }
}

// ─── Reading ────────────────────────────────────────────────────────────────────

function readSection(part: SessionPart): Section {
    const section: Section = {
        key: nextKey(),
        name: part.name,
        detail: part.detail ?? '',
        blocks: repGroups(partReps(part)).map((g) => newBlock(g.rep, g.times)),
        source: part,
    }
    if (part.startMin === undefined || part.endMin === undefined) return section
    // A saved length the reps don't add up to was set on purpose: keep it.
    const slot = (part.endMin - part.startMin) * 60
    const reps = repsSeconds(section)
    return reps !== undefined && Math.abs(reps - slot) <= 1
        ? section
        : { ...section, minutes: Math.round((slot / 60) * 100) / 100 }
}

export function readPlan(session?: Phased<SessionPart>): Plan {
    return session
        ? mapPhases(session, (list) => list.map(readSection))
        : { warmUp: [], main: [], coolDown: [] }
}

// ─── Times ──────────────────────────────────────────────────────────────────────

/** What the reps add up to — undefined unless every one is timed. */
export function repsSeconds(section: Section): number | undefined {
    const blocks = section.blocks.filter((b) => !isBlank(b.rep))
    if (blocks.length === 0) return undefined
    let total = 0
    for (const b of blocks) {
        const one = repSeconds(b.rep)
        if (one === undefined) return undefined
        total += one * b.times
    }
    return total
}

/** How long the section lasts: the length it was given, else its reps. */
export function sectionSeconds(section: Section): number | undefined {
    return section.minutes ? Math.round(section.minutes * 60) : repsSeconds(section)
}

/** A section's place in the session, in seconds from the start. */
export interface Span {
    start?: number
    end?: number
}

/**
 * Every section's span, by key, and the whole session's length. After a section
 * with no length nothing can be placed, so the times stop there.
 */
export function schedule(plan: Plan): { spans: Record<string, Span>; total?: number } {
    const spans: Record<string, Span> = {}
    let t: number | undefined = 0
    let any = false
    for (const phase of SESSION_PHASES) {
        for (const s of plan[phase]) {
            if (isEmptySection(s)) {
                spans[s.key] = { start: t }
                continue
            }
            any = true
            const length = sectionSeconds(s)
            const end: number | undefined = t !== undefined && length ? t + length : undefined
            spans[s.key] = { start: t, end }
            t = end
        }
    }
    return { spans, total: any ? t : undefined }
}

// ─── Moving ─────────────────────────────────────────────────────────────────────

/** `list` with the item at `i` one place earlier (-1) or later (1). */
export function shift<T>(list: T[], i: number, by: -1 | 1): T[] {
    const j = i + by
    if (i < 0 || j < 0 || j >= list.length) return list
    const out = [...list]
    ;[out[i], out[j]] = [out[j], out[i]]
    return out
}

/**
 * The section one place earlier or later. At the edge of its phase it steps into
 * the next one along, so the same two buttons move it anywhere. The same plan
 * back when there's nowhere to go.
 */
export function moveSection(plan: Plan, key: string, by: -1 | 1): Plan {
    const p = SESSION_PHASES.findIndex((phase) => plan[phase].some((s) => s.key === key))
    if (p < 0) return plan
    const phase = SESSION_PHASES[p]
    const list = plan[phase]
    const i = list.findIndex((s) => s.key === key)
    if (i + by >= 0 && i + by < list.length) return { ...plan, [phase]: shift(list, i, by) }
    const to: SessionPhase | undefined = SESSION_PHASES[p + by]
    if (!to) return plan
    return {
        ...plan,
        [phase]: list.filter((s) => s.key !== key),
        [to]: by === 1 ? [list[i], ...plan[to]] : [...plan[to], list[i]],
    }
}

// ─── Saving ─────────────────────────────────────────────────────────────────────

const TEXT_FIELDS = ['speed', 'pace', 'incline', 'effort', 'note'] as const
const NUMBER_FIELDS = ['seconds', 'metres', 'count'] as const

/** Nothing written in it at all, recovery included. */
export function isBlank(rep: SessionRep): boolean {
    return !rep.rest && !rep.do.trim() && !NUMBER_FIELDS.some((k) => rep[k]) && !TEXT_FIELDS.some((k) => rep[k]?.trim())
}

export function isEmptySection(s: Section): boolean {
    return !s.name.trim() && !s.detail.trim() && s.blocks.every((b) => isBlank(b.rep))
}

/** An effort without its blank fields; `fallback` names one left unnamed. */
function cleanEffort(e: RepEffort, fallback: string): RepEffort {
    const out: RepEffort = { do: e.do.trim() || fallback }
    for (const k of NUMBER_FIELDS) if (e[k]) out[k] = e[k]
    for (const k of TEXT_FIELDS) if (e[k]?.trim()) out[k] = e[k]?.trim()
    return out
}

/** The section's reps as they're saved: blank ones out, blocks unrolled. */
export function sectionReps(s: Section): SessionRep[] {
    return s.blocks
        .filter((b) => !isBlank(b.rep))
        .flatMap((b) => {
            const rep: SessionRep = cleanEffort(b.rep, 'Rep')
            if (b.rep.rest) rep.rest = cleanEffort(b.rep.rest, 'Rest')
            return Array.from({ length: b.times }, () => rep)
        })
        .slice(0, MAX_SECTION_REPS)
}

/** Its name, or — left blank — what it starts with. */
export function sectionName(s: Section): string {
    return s.name.trim() || sectionReps(s)[0]?.do || 'Section'
}

/** Same reps, whatever order their fields were written in. */
function sameReps(a: SessionRep[], b: SessionRep[]): boolean {
    const plain = (reps: SessionRep[]) =>
        JSON.stringify(
            reps.map((r) => [cleanEffort(r, ''), r.rest ? cleanEffort(r.rest, '') : null])
        )
    return plain(a) === plain(b)
}

/** The plan as the sections to save, each with its slot. Empty ones are left out. */
export function writePlan(plan: Plan): Phased<SessionPart> {
    const { spans } = schedule(plan)
    return mapPhases(plan, (list) =>
        list
            .filter((s) => !isEmptySection(s))
            .map((s) => {
                const { start, end } = spans[s.key]
                const reps = sectionReps(s)
                const part: SessionPart = { name: sectionName(s) }
                if (s.detail.trim()) part.detail = s.detail.trim()
                if (reps.length) part.reps = reps
                if (start !== undefined && end !== undefined) {
                    part.startMin = start / 60
                    part.endMin = end / 60
                }
                // The counter's wording and timings describe the reps they were
                // written for; new reps get theirs worked out on the server.
                const src = s.source
                if (src && reps.length && sameReps(reps, partReps(src))) {
                    if (src.roundLabel) part.roundLabel = src.roundLabel
                    if (src.roundSeconds?.length) part.roundSeconds = src.roundSeconds
                    if (src.startAtSec !== undefined && src.startMin === part.startMin)
                        part.startAtSec = src.startAtSec
                }
                return part
            })
    )
}
