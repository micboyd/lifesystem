import { Segmented } from '../planner/PlannerParts'
import { useState, type FormEvent } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import PillToggle from '../PillToggle'
import DatePicker, { type DateRange, type DatePickerValue } from '../DatePicker'
import { FIELD_LABEL } from '../fieldStyles'
import { formatMoney } from '../../lib/money'
import type { AddScope } from '../../services/finances'
import type { FinanceGroup, FinanceRow, StarlingSpace } from '../../types'
import type { GroupType } from './MonthlySheet'

/**
 * Every create/edit form on the Monthly sheet, each in a Drawer. A drawer stays
 * mounted so it can slide out, so each one remembers what it last showed and
 * keys its form on it to start fresh next time.
 */

function useLast<T>(value: T | null): T | null {
    const [last, setLast] = useState(value)
    if (value !== null && value !== last) setLast(value)
    return value ?? last
}

function parseAmount(s: string): number | undefined {
    const n = parseFloat(s.replace(/,/g, '').trim())
    return Number.isNaN(n) ? undefined : n
}

// ── Edit row ──────────────────────────────────────────────────────────────────

export interface RowDrawerTarget {
    row: FinanceRow
    /** The amount the field starts with: this month's for one-time, the monthly default otherwise. */
    amount: number | undefined
    canDelete: boolean
}

export function RowDrawer({
    target,
    monthLabel,
    onClose,
    onSave,
    onDelete,
    onBreakdown,
}: {
    target: RowDrawerTarget | null
    monthLabel: string
    onClose: () => void
    onSave: (row: FinanceRow, name: string, amount: string, budgeted: boolean) => void
    onDelete: (row: FinanceRow) => void
    onBreakdown: (row: FinanceRow) => void
}) {
    const shown = useLast(target)
    return (
        <Drawer open={!!target} onClose={onClose} title={shown?.row.name ?? 'Row'} eyebrow={`${monthLabel} plan · ${shown?.row.recurring === false ? 'one-time' : 'monthly'}`}
            footer={shown && (
                <div className="flex w-full items-center gap-3">
                    {shown.canDelete && (
                        <Button variant="danger" onClick={() => onDelete(shown.row)} aria-label="Delete row">
                            Delete
                        </Button>
                    )}
                    <span className="flex-1" />
                    <Button variant="secondary" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="finance-row-form">Save</Button>
                </div>
            )}
        >
            {shown && (
                <RowForm key={shown.row._id + String(!!target)} target={shown} monthLabel={monthLabel} onSave={onSave} onBreakdown={onBreakdown} />
            )}
        </Drawer>
    )
}

function RowForm({
    target,
    monthLabel,
    onSave,
    onBreakdown,
}: {
    target: RowDrawerTarget
    monthLabel: string
    onSave: (row: FinanceRow, name: string, amount: string, budgeted: boolean) => void
    onBreakdown: (row: FinanceRow) => void
}) {
    const { row } = target
    const [name, setName] = useState(row.name)
    const [amount, setAmount] = useState(target.amount !== undefined ? String(target.amount) : '')
    const [budgeted, setBudgeted] = useState(!!row.budgeted)
    const oneTime = row.recurring === false

    function submit(e: FormEvent) {
        e.preventDefault()
        if (!name.trim()) return
        onSave(row, name, amount, budgeted)
    }

    return (
        <form id="finance-row-form" onSubmit={submit} className="flex flex-col gap-5">
            <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <Input
                label={oneTime ? `Amount for ${monthLabel}` : 'Monthly amount'}
                type="number"
                step="0.01"
                inputMode="decimal"
                icon="fa-solid fa-sterling-sign"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                hint={oneTime ? `Only counts in ${monthLabel}.` : 'Used every month. To change one month only, tap its amount on the sheet.'}
            />
            <div>
                <span className="mb-1.5 block text-[13px] text-neutral-600">Type</span>
                <Segmented
                    value={budgeted ? 'budget' : 'bill'}
                    options={[
                        ['bill', 'Bill or fixed'],
                        ['budget', 'Day-to-day budget'],
                    ]}
                    onChange={(v) => setBudgeted(v === 'budget')}
                />
                <p className="mt-1.5 text-[13px] text-neutral-600">
                    {budgeted ? 'Tracked on Budgets, with a daily allowance and the bank spends against it.' : 'Paid once, ticked off on the sheet.'}
                </p>
            </div>
            {(() => {
                const before = target.amount ?? 0
                const after = Number(amount) || 0
                const delta = after - before
                if (!amount || Math.abs(delta) < 0.005) return null
                return (
                    <div className="bg-[#f7f7f7] px-4 py-3.5">
                        <p className="text-[13px] text-neutral-600">What changes</p>
                        <p className="mt-1">
                            {oneTime ? monthLabel : 'Every month'}, left over goes {delta > 0 ? 'down' : 'up'} by{' '}
                            <span className="font-medium tabular-nums">£{Math.abs(delta).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>.
                        </p>
                    </div>
                )
            })()}
            <Button type="button" variant="secondary" onClick={() => onBreakdown(row)} fullWidth>
                View breakdown
            </Button>
        </form>
    )
}

// ── Add row ───────────────────────────────────────────────────────────────────

export interface AddRowTarget {
    groupId: string
    potId?: string
    /** Where it's going, e.g. "Bills" or "Bills · Car". */
    where: string
}

export function AddRowDrawer({
    target,
    monthLabel,
    onClose,
    onSave,
}: {
    target: AddRowTarget | null
    monthLabel: string
    onClose: () => void
    onSave: (target: AddRowTarget, name: string, amount: number | undefined, recurring: boolean) => Promise<void>
}) {
    const shown = useLast(target)
    const [saving, setSaving] = useState(false)
    return (
        <Drawer open={!!target} onClose={onClose} title="Add row" badge={shown?.where}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="finance-add-row-form" disabled={saving}>{saving ? 'Adding…' : 'Add row'}</Button>
                </>
            }
        >
            {shown && (
                <AddRowForm
                    key={`${shown.groupId}-${shown.potId ?? ''}-${!!target}`}
                    monthLabel={monthLabel}
                    onSave={async (name, amount, recurring) => {
                        setSaving(true)
                        try { await onSave(shown, name, amount, recurring) } finally { setSaving(false) }
                    }}
                />
            )}
        </Drawer>
    )
}

function AddRowForm({
    monthLabel,
    onSave,
}: {
    monthLabel: string
    onSave: (name: string, amount: number | undefined, recurring: boolean) => void
}) {
    const [name, setName] = useState('')
    const [amount, setAmount] = useState('')
    const [kind, setKind] = useState<'recurring' | 'once'>('recurring')
    const recurring = kind === 'recurring'

    function submit(e: FormEvent) {
        e.preventDefault()
        if (!name.trim()) return
        onSave(name.trim(), parseAmount(amount), recurring)
    }

    return (
        <form id="finance-add-row-form" onSubmit={submit} className="flex flex-col gap-5">
            <PillToggle
                label="Row type"
                value={kind}
                onChange={setKind}
                options={[
                    { value: 'recurring', label: 'Every month' },
                    { value: 'once', label: `Just ${monthLabel}` },
                ]}
            />
            <Input label="Name" autoFocus placeholder="e.g. Rent" value={name} onChange={(e) => setName(e.target.value)} />
            <Input
                label={recurring ? 'Monthly amount' : `Amount for ${monthLabel}`}
                type="number"
                step="0.01"
                inputMode="decimal"
                icon="fa-solid fa-sterling-sign"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                hint={recurring ? `Starts in ${monthLabel}. You can change single months on the sheet.` : `Only counts in ${monthLabel}.`}
            />
        </form>
    )
}

// ── New group ─────────────────────────────────────────────────────────────────

export interface NewGroupValues {
    name: string
    type: GroupType
    scope: AddScope
    range: DateRange
    monthly: number | undefined
}

export function NewGroupDrawer({
    open,
    month,
    monthLabel,
    onClose,
    onCreate,
}: {
    open: boolean
    month: string
    monthLabel: string
    onClose: () => void
    onCreate: (values: NewGroupValues) => Promise<boolean>
}) {
    const [saving, setSaving] = useState(false)
    return (
        <Drawer open={open} onClose={onClose} title="New group"
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="finance-group-form" disabled={saving}>{saving ? 'Creating…' : 'Create group'}</Button>
                </>
            }
        >
            <NewGroupForm
                key={`${month}-${open}`}
                month={month}
                monthLabel={monthLabel}
                onCreate={async (v) => {
                    setSaving(true)
                    try { await onCreate(v) } finally { setSaving(false) }
                }}
            />
        </Drawer>
    )
}

function NewGroupForm({
    month,
    monthLabel,
    onCreate,
}: {
    month: string
    monthLabel: string
    onCreate: (values: NewGroupValues) => void
}) {
    const [name, setName] = useState('')
    const [type, setType] = useState<GroupType>('expense')
    const [scope, setScope] = useState<AddScope>('all')
    const [range, setRange] = useState<DateRange>({ start: month, end: month })
    const [monthly, setMonthly] = useState('')

    function submit(e: FormEvent) {
        e.preventDefault()
        if (!name.trim()) return
        const m = parseAmount(monthly)
        onCreate({ name: name.trim(), type, scope, range, monthly: m !== undefined && m > 0 ? m : undefined })
    }

    return (
        <form id="finance-group-form" onSubmit={submit} className="flex flex-col gap-5">
            <Input label="Name" autoFocus placeholder="e.g. Fixed expenses" value={name} onChange={(e) => setName(e.target.value)} />
            <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>Type</span>
                <PillToggle
                    label="Group type"
                    value={type}
                    onChange={setType}
                    options={[
                        { value: 'income', label: 'Income' },
                        { value: 'expense', label: 'Expenses' },
                        { value: 'savings', label: 'Savings' },
                    ]}
                />
            </div>
            {type === 'savings' && (
                <Input
                    label="Monthly amount"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    icon="fa-solid fa-sterling-sign"
                    placeholder="Optional"
                    value={monthly}
                    onChange={(e) => setMonthly(e.target.value)}
                />
            )}
            <div className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>Months</span>
                <PillToggle
                    label="Which months"
                    value={scope}
                    onChange={setScope}
                    options={[
                        { value: 'all', label: `From ${monthLabel} on` },
                        { value: 'month', label: `Just ${monthLabel}` },
                        { value: 'range', label: 'A range' },
                    ]}
                />
            </div>
            {scope === 'range' && (
                <DatePicker
                    mode="range"
                    precision="month"
                    clearable={false}
                    value={range}
                    onChange={(v: DatePickerValue) => {
                        if (v && typeof v === 'object' && 'start' in v) {
                            // Mid-selection the end comes back empty; treat it
                            // as a single month until the second click lands.
                            setRange({ start: v.start, end: v.end || v.start })
                        }
                    }}
                />
            )}
        </form>
    )
}

// ── Name only (rename group / pot, new pot) ───────────────────────────────────

export interface NameDrawerTarget {
    title: string
    label: string
    initial: string
    saveLabel: string
    onSave: (name: string) => Promise<void>
}

export function NameDrawer({ target, onClose }: { target: NameDrawerTarget | null; onClose: () => void }) {
    const shown = useLast(target)
    const [name, setName] = useState('')
    const [saving, setSaving] = useState(false)
    const [openedFor, setOpenedFor] = useState<NameDrawerTarget | null>(null)
    // Reset the field each time a new target opens.
    if (target && target !== openedFor) {
        setOpenedFor(target)
        setName(target.initial)
    }

    async function submit(e: FormEvent) {
        e.preventDefault()
        if (!shown || !name.trim()) return
        setSaving(true)
        try { await shown.onSave(name.trim()) } finally { setSaving(false) }
    }

    return (
        <Drawer open={!!target} onClose={onClose} title={shown?.title}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>Cancel</Button>
                    <Button type="submit" form="finance-name-form" disabled={saving || !name.trim()}>{shown?.saveLabel ?? 'Save'}</Button>
                </>
            }
        >
            <form id="finance-name-form" onSubmit={submit}>
                <Input label={shown?.label ?? 'Name'} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </form>
        </Drawer>
    )
}

// ── Link a space ──────────────────────────────────────────────────────────────

/** Pick the Starling space that pays a group. */
export function SpaceDrawer({
    group,
    spaces,
    error,
    onClose,
    onPick,
}: {
    group: FinanceGroup | null
    /** null while loading. */
    spaces: StarlingSpace[] | null
    error: string | null
    onClose: () => void
    /** null unlinks. */
    onPick: (group: FinanceGroup, spaceId: string | null) => void
}) {
    const shown = useLast(group)
    const linked = shown?.starlingCategoryUid ?? null
    return (
        <Drawer
            open={!!group}
            onClose={onClose}
            title="Link a space"
            footer={
                shown &&
                linked && (
                    <div className="flex w-full items-center justify-end">
                        <Button variant="ghost" icon="fa-solid fa-link-slash" onClick={() => onPick(shown, null)}>
                            Unlink
                        </Button>
                    </div>
                )
            }
        >
            {shown && (
                <div className="flex flex-col gap-4">
                    <p className="text-[13px] text-neutral-500">
                        The space that pays {shown.name}. This month, its balance is checked against the rows you haven’t ticked yet.
                    </p>
                    {error ? (
                        <p className="text-[13px] text-coral-600">{error}</p>
                    ) : spaces === null ? (
                        <p className="text-[13px] text-neutral-500">Loading your spaces…</p>
                    ) : spaces.length === 0 ? (
                        <p className="text-[13px] text-neutral-500">No spaces found.</p>
                    ) : (
                        <ul className="-mx-4 divide-y divide-[#ededed] sm:-mx-5">
                            {spaces.map((s) => {
                                const active = s.id === linked
                                return (
                                    <li key={s.id}>
                                        <button
                                            type="button"
                                            onClick={() => onPick(shown, s.id)}
                                            aria-pressed={active}
                                            className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-neutral-50 sm:px-5"
                                        >
                                            <span
                                                className={[
                                                    'grid h-5 w-5 shrink-0 place-items-center rounded-full border-[1.5px]',
                                                    active ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 text-transparent',
                                                ].join(' ')}
                                            >
                                                <i className="fa-solid fa-check text-[9px]" aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1 truncate text-[15px] text-neutral-900">{s.name}</span>
                                            <span className="shrink-0 text-[15px] tabular-nums text-neutral-700">{formatMoney(s.balance)}</span>
                                        </button>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
            )}
        </Drawer>
    )
}
