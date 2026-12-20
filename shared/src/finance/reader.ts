import { z } from 'zod'

/**
 * Reading a finance plan document, with Zod.
 *
 * Ported from the hand-written readers in the server's planner. The messages
 * and the order they come in are part of the contract (the paste UI shows
 * them, and the golden tests in test/golden/finance pin them), so the
 * schemas here are lenient parsers that report problems rather than strict
 * shape checks: each one turns raw JSON into a typed value or into the same
 * sentence the old reader produced.
 *
 * What depends on the sheet already in the app (whether a group exists, its
 * type, clashing names) isn't reading; that stays in the planner.
 */

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export type GroupType = 'income' | 'expense' | 'savings'
export type BudgetType = 'daily' | 'weekly'

const round2 = (n: number) => Math.round(n * 100) / 100

/** A non-blank string, trimmed; null otherwise. */
export function trimmed(v: unknown): string | null {
    return typeof v === 'string' && v.trim() ? v.trim() : null
}

// ── Field parsers ────────────────────────────────────────────────────────────

/** A required, non-blank name. */
const Name = z.unknown().transform(trimmed).pipe(z.string())

/** `true` only when the value is exactly true. */
const Flag = z.unknown().transform((v) => v === true)

/** Pounds: absent → null; a finite number ≥ 0 → rounded to the penny; anything else is an issue. */
const Money = z.unknown().transform((v, ctx) => {
    if (v === undefined || v === null) return null
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
        ctx.addIssue({ code: 'custom', message: 'money' })
        return z.NEVER
    }
    return round2(v)
})

/** A budget setting: 'daily', 'weekly', false, absent — or 'invalid' (reported by the row rules). */
const BudgetSetting = z
    .unknown()
    .transform((v): BudgetType | false | undefined | 'invalid' =>
        v === 'daily' || v === 'weekly' ? v : v === false ? false : v === undefined ? undefined : 'invalid'
    )

const GroupTypeSetting = z
    .unknown()
    .transform((v): GroupType | undefined | 'invalid' =>
        v === 'income' || v === 'expense' || v === 'savings' ? v : v === undefined ? undefined : 'invalid'
    )

/**
 * The named keys of `raw`, each present even when missing from it. Zod 4
 * treats an absent key as "required but missing" for a transforming
 * schema; a present `undefined` runs the transform, which is what's meant.
 */
function fields(raw: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
    return Object.fromEntries(keys.map((k) => [k, raw[k]]))
}

/** A plain object (not null, not an array). */
const PlainObject = z.custom<Record<string, unknown>>((v) => !!v && typeof v === 'object' && !Array.isArray(v))

// ── The document ─────────────────────────────────────────────────────────────

const MONTH_MSG = '"month" is required, as "YYYY-MM" — the first month the plan applies to.'
const GROUPS_MSG = '"groups" must be a list with at least one group.'

const PlanRoot = z.object({
    month: z
        .unknown()
        .transform((v) => trimmed(v) ?? '')
        .pipe(z.string().regex(MONTH_RE, { message: MONTH_MSG })),
    groups: z.array(z.unknown(), { error: GROUPS_MSG }).min(1, { message: GROUPS_MSG }),
})

export type RootRead =
    | { ok: true; month: string; groups: unknown[] }
    | { ok: false; month: string; errors: string[] }

/** The document's top level: a month and a non-empty list of groups. */
export function readPlanRoot(doc: unknown): RootRead {
    const asObject = PlainObject.safeParse(doc)
    if (!asObject.success) return { ok: false, month: '', errors: ['Expected a plan object.'] }
    const month = trimmed(asObject.data.month) ?? ''
    const parsed = PlanRoot.safeParse(fields(asObject.data, ['month', 'groups']))
    if (!parsed.success) return { ok: false, month, errors: parsed.error.issues.map((i) => i.message) }
    return { ok: true, month: parsed.data.month, groups: parsed.data.groups }
}

// ── Groups ───────────────────────────────────────────────────────────────────

export type GroupHeadRead =
    | { ok: true; raw: Record<string, unknown>; name: string; type: GroupType | null; typeError: string | null }
    | { ok: false; error: string }

/** A group's name and type. `index` is 0-based. */
export function readGroupHead(raw: unknown, index: number): GroupHeadRead {
    const asObject = PlainObject.safeParse(raw)
    const name = asObject.success ? Name.safeParse(asObject.data.name) : null
    if (!asObject.success || !name?.success) return { ok: false, error: `Group ${index + 1}: "name" is required.` }
    const type = GroupTypeSetting.parse(asObject.data.type)
    return {
        ok: true,
        raw: asObject.data,
        name: name.data,
        type: type === 'invalid' || type === undefined ? null : type,
        typeError: type === 'invalid' ? `Group "${name.data}": "type" must be income, expense or savings.` : null,
    }
}

/** A savings group's amount (it has no rows). */
export function readSavingsGroup(g: Record<string, unknown>, label: string): { ok: true; amount: number } | { ok: false; error: string } {
    if (g.rows !== undefined) return { ok: false, error: `${label} is a savings group — give it an "amount", not "rows".` }
    const amount = Money.safeParse(g.amount)
    if (!amount.success || amount.data === null)
        return { ok: false, error: `${label}: "amount" must be a number of pounds, 0 or more.` }
    return { ok: true, amount: amount.data }
}

/** Any other group's raw rows. */
export function readRowList(g: Record<string, unknown>, label: string): { ok: true; rows: unknown[] } | { ok: false; error: string } {
    if (g.amount !== undefined) return { ok: false, error: `${label}: only savings groups take an "amount" — list "rows" instead.` }
    const rows = z.array(z.unknown()).safeParse(g.rows)
    if (!rows.success) return { ok: false, error: `${label}: "rows" must be a list.` }
    return { ok: true, rows: rows.data }
}

// ── Rows ─────────────────────────────────────────────────────────────────────

/** A row as the planner uses it. */
export interface DocRow {
    name: string
    amount: number | null
    weekly: number | null
    budget: BudgetType | false | undefined
    oneOff: boolean
    end: boolean
    pot: string | null
}

const RowHead = z.object({ name: Name, oneOff: Flag })

/** A row's name and whether it's a one-off — enough to spot duplicates. Null when it has no name. */
export function readRowHead(raw: unknown): { raw: Record<string, unknown>; name: string; oneOff: boolean } | null {
    const asObject = PlainObject.safeParse(raw)
    if (!asObject.success) return null
    const head = RowHead.safeParse(fields(asObject.data, ['name', 'oneOff']))
    return head.success ? { raw: asObject.data, ...head.data } : null
}

const RowAmounts = z.object({ amount: Money, weekly: Money })

const RowValues = z.object({
    amount: z.number().nullable(),
    weekly: z.number().nullable(),
    budget: BudgetSetting,
    oneOff: Flag,
    end: Flag,
    pot: z.unknown().transform(trimmed),
})

const RowRules = RowValues.superRefine((r, ctx) => {
        const budget = r.budget === 'invalid' ? undefined : r.budget
        if (r.budget === 'invalid') ctx.addIssue({ code: 'custom', message: 'budget' })
        const rule =
            r.end && (r.amount !== null || r.weekly !== null || r.oneOff)
                ? 'end'
                : !r.end && r.amount === null && r.weekly === null
                  ? 'needAmount'
                  : r.amount !== null && r.weekly !== null
                    ? 'both'
                    : r.weekly !== null && budget !== undefined && budget !== 'weekly'
                      ? 'weeklyBudget'
                      : budget === 'weekly' && r.weekly === null && r.amount === null
                        ? 'weeklyNeedsAmount'
                        : r.oneOff && (budget || r.weekly !== null)
                          ? 'oneOffBudget'
                          : null
        if (rule) ctx.addIssue({ code: 'custom', message: rule })
    })

const ROW_MESSAGES: Record<string, string> = {
    amount: '"amount" must be a number of pounds, 0 or more.',
    weekly: '"weekly" must be a number of pounds, 0 or more.',
    budget: '"budget" must be "daily", "weekly" or false.',
    end: 'a row with "end": true takes no amount and can\'t be a one-off.',
    needAmount: 'give an "amount" (per month) or a "weekly" budget, or "end": true to stop it.',
    both: 'give "amount" or "weekly", not both.',
    weeklyBudget: 'a "weekly" amount is a weekly budget — drop "budget" or set it to "weekly".',
    weeklyNeedsAmount: 'a weekly budget needs a "weekly" amount (£ per week) or a monthly "amount".',
    oneOffBudget: "a one-off can't be a budget.",
}

/**
 * The rest of a row, once its name is known. `label` is `"Group → Row"`.
 * Returns the row (as the planner reads it) and any problems with it; a row
 * with bad amounts stops there, like the original reader.
 */
export function readRowBody(raw: Record<string, unknown>, label: string): { row: DocRow | null; errors: string[] } {
    const amounts = RowAmounts.safeParse(fields(raw, ['amount', 'weekly']))
    if (!amounts.success) {
        return { row: null, errors: amounts.error.issues.map((i) => `${label}: ${ROW_MESSAGES[String(i.path[0])]}`) }
    }
    const merged = { ...fields(raw, ['budget', 'oneOff', 'end', 'pot']), ...amounts.data }
    const rules = RowRules.safeParse(merged)
    const errors = rules.success ? [] : rules.error.issues.map((i) => `${label}: ${ROW_MESSAGES[i.message]}`)
    // The rules only add issues; the values parse either way.
    const r = RowValues.parse(merged)
    const budget = r.budget === 'invalid' ? undefined : r.budget
    // A monthly "amount" on a weekly budget keeps the month exact; the
    // weekly figure is derived from it (rounded to the penny).
    const weeklyFromAmount =
        budget === 'weekly' && r.weekly === null && typeof r.amount === 'number' ? round2((r.amount * 12) / 52) : null
    return {
        row: {
            name: String(raw.name).trim(),
            amount: r.amount,
            weekly: weeklyFromAmount ?? r.weekly,
            budget,
            oneOff: r.oneOff,
            end: r.end,
            pot: r.pot,
        },
        errors,
    }
}
