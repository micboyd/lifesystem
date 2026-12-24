import { Types } from 'mongoose'
import type { ApplyError, ApplyResult, Change } from '@adminlife/shared'
import { countChanges } from '@adminlife/shared'
import type { ZodError } from 'zod'

/** Helpers the delete and planner tools share: naming items, Zod errors, results. */

export function nameKey(s: string): string {
    return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

export interface Named {
    _id: unknown
    name: string
}

/**
 * Find the item a ref names: its id, or its name ignoring case. A name two
 * items share is refused, so the caller picks one by id.
 */
export function resolveRef<T extends Named>(items: T[], ref: string, label: string): { item?: T; error?: string } {
    const trimmed = ref.trim()
    if (Types.ObjectId.isValid(trimmed) && /^[a-f0-9]{24}$/i.test(trimmed)) {
        const item = items.find((i) => String(i._id) === trimmed.toLowerCase())
        return item ? { item } : { error: `No ${label} has the id ${trimmed}.` }
    }
    const key = nameKey(trimmed)
    const hits = items.filter((i) => nameKey(i.name) === key)
    if (hits.length === 1) return { item: hits[0] }
    if (hits.length > 1)
        return { error: `${hits.length} ${label}s are called “${hits[0].name}”: name one by id (${hits.map((h) => String(h._id)).join(', ')}).` }
    return { error: `No ${label} is called “${trimmed}”.` }
}

export function zodErrors(err: ZodError): ApplyError[] {
    return err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
}

/** Plain JSON for an audit `before`: ids as strings, no version key. */
export function plain(doc: unknown): Record<string, unknown> {
    const out = JSON.parse(JSON.stringify(doc)) as Record<string, unknown>
    delete out.__v
    return out
}

export function applyResult<S extends Record<string, unknown>>(
    p: { errors: ApplyError[]; warnings: string[]; changes: Change[]; extra?: S },
    opts: { dryRun: boolean; auditId?: string }
): ApplyResult<S> {
    const ok = p.errors.length === 0
    return {
        dryRun: opts.dryRun,
        ok,
        errors: p.errors,
        warnings: p.warnings,
        summary: { ...countChanges(ok ? p.changes : []), ...(p.extra ?? ({} as S)) },
        changes: ok ? p.changes : [],
        ...(opts.auditId ? { auditId: opts.auditId } : {}),
    }
}

/** A value with keys sorted and nulls dropped, so stored and sent forms compare equal. */
function canon(v: unknown): unknown {
    const j = JSON.parse(JSON.stringify(v ?? null)) as unknown
    const walk = (x: unknown): unknown => {
        if (Array.isArray(x)) return x.map(walk)
        if (x && typeof x === 'object')
            return Object.fromEntries(
                Object.entries(x as Record<string, unknown>)
                    .filter(([, y]) => y !== null && y !== undefined)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([k, y]) => [k, walk(y)])
            )
        return x
    }
    return walk(j)
}
/** Equal once stored and sent forms are brought to one shape (see canon). */
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b))
