import { useEffect, useState } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import DatePicker from '../DatePicker'
import { FIELD_LABEL } from '../fieldStyles'
import Textarea from '../Textarea'
import Alert from '../Alert'
import ConfirmModal from '../ConfirmModal'
import { blankForm, formFrom, inputFrom, readNumber, type FormState } from './planForm'
import { createNutritionPhase, deleteNutritionPhase, updateNutritionPhase } from '../../services/nutritionPhases'
import { useToast } from '../../context/ToastContext'
import { addDays, formatDateShort } from '../../lib/calendar'
import { NUTRITION_PHASE_KINDS, NUTRITION_PHASE_LABELS, type NutritionPhase } from '../../types'

const LENGTHS = [4, 8, 12, 16]

/**
 * A plan: name, dates, direction and daily targets — a guide, nothing more.
 * The planner shows its targets for each day and adds them up for the week;
 * meals are filled in by hand. Opens blank for a new plan, or with `plan` to
 * edit (anything set on it elsewhere — a goal, cycling — is kept).
 */
export default function PlanDrawer({
    open,
    plan,
    onClose,
    onSaved,
    onDeleted,
}: {
    open: boolean
    /** The plan to edit; none for a new one. */
    plan?: NutritionPhase | null
    onClose: () => void
    onSaved: (plan: NutritionPhase) => void
    onDeleted?: (id: string) => void
}) {
    const toast = useToast()
    const [form, setForm] = useState<FormState>(blankForm)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [deleting, setDeleting] = useState(false)
    // Each opening starts from the plan (or blank).
    useEffect(() => {
        if (!open) return
        setForm(plan ? formFrom(plan) : blankForm())
        setError(null)
    }, [open, plan])
    const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

    const datesOk = form.startDate !== '' && form.endDate !== '' && form.startDate <= form.endDate
    const ok = form.name.trim() !== '' && datesOk && readNumber(form.calories) !== undefined

    function close() {
        if (saving) return
        setForm(blankForm())
        setError(null)
        onClose()
    }

    async function save() {
        if (!ok) return
        setSaving(true)
        setError(null)
        try {
            const input = inputFrom({ ...form, name: form.name.trim() })
            const saved = plan ? await updateNutritionPhase(plan._id, input) : await createNutritionPhase(input)
            toast.show(plan ? `Saved ${saved.name}` : `Created ${saved.name}`, 'success')
            onSaved(saved)
            onClose()
        } catch (err) {
            const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message
            setError(message ?? 'Couldn’t save the plan. Try again.')
        } finally {
            setSaving(false)
        }
    }

    async function remove() {
        if (!plan) return
        setDeleting(false)
        setSaving(true)
        try {
            await deleteNutritionPhase(plan._id)
            toast.show(`Deleted ${plan.name}`, 'success')
            onDeleted?.(plan._id)
            onClose()
        } catch {
            setError('Couldn’t delete the plan. Try again.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            open={open}
            onClose={close}
            title={plan ? 'Edit plan' : 'New plan'}
            footer={
                <>
                    {plan && (
                        <Button variant="ghost" onClick={() => setDeleting(true)} disabled={saving} className="mr-auto text-red-700">
                            Delete
                        </Button>
                    )}
                    <Button variant="ghost" onClick={close} disabled={saving}>
                        Cancel
                    </Button>
                    <Button onClick={() => void save()} disabled={!ok || saving}>
                        {saving ? 'Saving…' : plan ? 'Save' : 'Create plan'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-6">
                <p className="text-[14px] leading-6 text-neutral-600">
                    Dates and daily targets to aim for. The planner shows them for each day and adds them up for the
                    week — you fill in the meals yourself.
                </p>
                {error && <Alert variant="danger">{error}</Alert>}

                <Input
                    label="Name"
                    placeholder="Winter cut"
                    value={form.name}
                    autoFocus
                    onChange={(e) => set('name', e.target.value)}
                />

                <div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Starts</span>
                            <DatePicker
                                value={form.startDate || null}
                                displayLabel={form.startDate ? formatDateShort(form.startDate) : undefined}
                                clearable={false}
                                onChange={(v) => typeof v === 'string' && set('startDate', v)}
                            />
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <span className={FIELD_LABEL}>Ends</span>
                            <DatePicker
                                value={form.endDate || null}
                                displayLabel={form.endDate ? formatDateShort(form.endDate) : undefined}
                                minDate={form.startDate || undefined}
                                clearable={false}
                                onChange={(v) => typeof v === 'string' && set('endDate', v)}
                            />
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {LENGTHS.map((w) => {
                            const end = form.startDate ? addDays(form.startDate, w * 7 - 1) : ''
                            const on = end !== '' && form.endDate === end
                            return (
                                <button
                                    key={w}
                                    type="button"
                                    disabled={!form.startDate}
                                    onClick={() => set('endDate', end)}
                                    className={`h-9 rounded-lg border px-3 text-[13px] transition-colors ${
                                        on ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 hover:border-neutral-900'
                                    }`}
                                >
                                    {w} weeks
                                </button>
                            )
                        })}
                    </div>
                    {form.startDate && form.endDate && form.startDate > form.endDate && (
                        <p className="mt-2 text-[13px] text-red-700">The end is before the start.</p>
                    )}
                </div>

                <div>
                    <p className="mb-2 text-[13px] font-medium text-neutral-700">Direction</p>
                    <div role="radiogroup" aria-label="Direction" className="grid grid-cols-3 gap-2">
                        {NUTRITION_PHASE_KINDS.map((kind) => {
                            const on = form.kind === kind
                            return (
                                <button
                                    key={kind}
                                    type="button"
                                    role="radio"
                                    aria-checked={on}
                                    onClick={() => set('kind', kind)}
                                    className={`h-11 rounded-lg border text-[14px] font-medium transition-colors ${
                                        on ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 text-neutral-800 hover:border-neutral-900'
                                    }`}
                                >
                                    {NUTRITION_PHASE_LABELS[kind]}
                                </button>
                            )
                        })}
                    </div>
                </div>

                <div>
                    <p className="mb-2 text-[13px] font-medium text-neutral-700">Daily targets</p>
                    <div className="grid grid-cols-2 gap-3">
                        <Input label="Calories" type="number" min={0} placeholder="2200" value={form.calories} onChange={(e) => set('calories', e.target.value)} />
                        <Input label="Protein (g)" type="number" min={0} placeholder="180" value={form.protein} onChange={(e) => set('protein', e.target.value)} />
                        <Input label="Carbs (g)" type="number" min={0} placeholder="Optional" value={form.carbs} onChange={(e) => set('carbs', e.target.value)} />
                        <Input label="Fat (g)" type="number" min={0} placeholder="Optional" value={form.fat} onChange={(e) => set('fat', e.target.value)} />
                    </div>
                </div>

                <Textarea label="Notes" rows={3} placeholder="Anything to steer by — e.g. two batch cooks a week" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
            </div>
            <ConfirmModal
                open={deleting}
                title="Delete this plan?"
                message="The plan and its targets go. Meals you’ve planned yourself stay on the planner."
                confirmLabel="Delete"
                danger
                onConfirm={() => void remove()}
                onClose={() => setDeleting(false)}
            />
        </Drawer>
    )
}
