import { useEffect, useState } from 'react'
import Drawer from '../Drawer'
import Button from '../Button'
import Input from '../Input'
import Library, { type LibraryCategory, type LibraryColumn, type LibraryExtraSort } from '../Library'
import { bulkDeleteMeals } from '../../services/bulkDelete'
import Textarea from '../Textarea'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import LineIcon from '../LineIcon'
import ConfirmModal from '../ConfirmModal'
import JsonImportPanel from '../JsonImportPanel'
import { StatStrip, NoteBlock } from '../session/SessionUI'
import { FIELD_LABEL } from '../fieldStyles'
import { BackLink, BarButton, PageHero } from '../Blok'
import { BoxParts, CATEGORY, MacroBar, MacroLegend, caloriesFromMacros } from './mealUi'
import { fmt, kcal } from './format'
import { basePortions, scaleIngredients } from '../../lib/recipe'
import { PortionCounter, recipeAmount } from './recipeParts'
import CookMode from './CookMode'
import { createMeal, deleteMeal, importMeals, updateMeal } from '../../services/meals'
import { MEAL_TYPES, type Macros, type BoxPart, type Meal, type MealIngredient, type MealInput, type MealType } from '../../types'

/** A tray: cooked in one go and split into `batchOf` boxes. */
const isTray = (m: Pick<Meal, 'batchOf'>) => (m.batchOf ?? 0) > 1

const MEAL_SORTS: LibraryExtraSort<Meal>[] = [
    { value: 'protein', label: 'Most protein', compare: (a, b) => b.macros.protein - a.macros.protein },
    { value: 'lightest', label: 'Lightest', compare: (a, b) => a.macros.calories - b.macros.calories },
]

/** Meals by meal of the day, then trays. */
const MEAL_CATEGORIES: LibraryCategory<Meal>[] = [
    ...(['breakfast', 'lunch', 'snack', 'dinner'] as const).map((t) => ({ value: t, label: CATEGORY[t].label, match: (m: Meal) => m.types.includes(t) })),
    { value: 'trays', label: 'Trays', match: isTray },
]

const MEAL_COLUMNS: LibraryColumn<Meal>[] = [
    { head: 'kcal', width: '76px', align: 'right', phone: true, render: (m) => kcal(m.macros.calories) },
    { head: 'Protein', width: '76px', align: 'right', render: (m) => `${fmt(Math.round(m.macros.protein))} g` },
    { head: 'Carbs', width: '76px', align: 'right', render: (m) => `${fmt(Math.round(m.macros.carbs))} g` },
    { head: 'Fat', width: '76px', align: 'right', render: (m) => `${fmt(Math.round(m.macros.fat))} g` },
]

const mealKind = (meal: Meal) =>
    [meal.types.map((t) => CATEGORY[t].label).join(', ') || 'Any meal', isTray(meal) ? `batch of ${meal.batchOf}` : null].filter(Boolean).join(' · ')

/** Drawer state: viewing a meal, adding a new one, or editing an existing one. */
type Drawered =
    | { mode: 'view'; meal: Meal; portions?: number }
    | { mode: 'create'; type: MealType | null }
    | { mode: 'edit'; meal: Meal }
    | null

/**
 * The meal library, laid out like the Fitness libraries: search and actions
 * above a paged grid of cards. A card opens the meal; its menu edits,
 * duplicates or deletes it.
 */
export default function MealLibrary({
    meals,
    onChanged,
    openMealId,
    openPortions,
    onOpened,
    back,
}: {
    meals: Meal[]
    onChanged: () => Promise<void>
    /** A meal to open on arrival — set when coming from the Planner. */
    openMealId?: string | null
    /** The handed-over meal's recipe opens at this many portions (the Shopping list's count). */
    openPortions?: number
    onOpened?: () => void
    /** Where you came from (the Shopping list or Cook), shown as "← Back to …" on the page and in the drawer. */
    back?: { label: string; onClick: () => void }
}) {
    // The tab mounts afresh when the Planner hands a meal over, so open it straight away.
    const [drawer, setDrawer] = useState<Drawered>(() => {
        const meal = openMealId ? meals.find((m) => m._id === openMealId) : undefined
        return meal ? { mode: 'view', meal, portions: openPortions } : null
    })
    useEffect(() => {
        if (openMealId) onOpened?.()
    }, [openMealId, onOpened])
    const [importing, setImporting] = useState(false)
    const [deleting, setDeleting] = useState<Meal | null>(null)

    async function handleAdd(fields: MealInput) {
        await createMeal(fields)
        await onChanged()
    }

    async function handleSave(id: string, fields: MealInput) {
        const updated = await updateMeal(id, fields)
        setDrawer((d) => (d?.mode === 'view' && d.meal._id === id ? { mode: 'view', meal: updated } : d))
        await onChanged()
    }

    async function handleDuplicate(meal: Meal) {
        await createMeal({
            name: `${meal.name} (copy)`,
            types: meal.types,
            macros: meal.macros,
            ingredients: meal.ingredients,
            batchOf: meal.batchOf,
            batchCook: meal.batchCook,
            box: meal.box,
            method: meal.method,
            notes: meal.notes,
        })
        await onChanged()
    }

    async function handleDelete(meal: Meal) {
        setDrawer((d) => (d && d.mode !== 'create' && d.meal._id === meal._id ? null : d))
        await deleteMeal(meal._id)
        await onChanged()
    }

    async function handleBulkDelete(ids: string[]) {
        setDrawer((d) => (d && d.mode !== 'create' && ids.includes(d.meal._id) ? null : d))
        await bulkDeleteMeals(ids)
        await onChanged()
    }

    if (importing) {
        return (
            <JsonImportPanel
                heading="Import meals"
                description="Copy the template, fill it in with your meals (or ask an AI to), then paste the JSON below to add them all to your library at once."
                template={MEAL_TEMPLATE}
                notes={<ImportNotes />}
                itemNoun="meal"
                onBack={() => setImporting(false)}
                doImport={importMeals}
                resource="meals"
                existingItems={meals}
                onLibraryChanged={() => void onChanged()}
                onImported={async () => {
                    await onChanged()
                    setImporting(false)
                }}
            />
        )
    }

    const newMeal = () => setDrawer({ mode: 'create', type: null })

    const moreMenu = (items: MenuEntry[]) => meals.length > 0 && (
        <DropdownMenu
            align="right"
            trigger={
                <span aria-label="More library actions" className="grid h-11 w-11 place-items-center bg-[#f4f4f4] text-neutral-900 hover:bg-[#ebebeb] lg:h-10 lg:w-10">
                    <LineIcon name="more" className="h-4 w-4" />
                </span>
            }
            items={[
                ...items,
                { label: 'Export as JSON', icon: 'fa-solid fa-file-export', onClick: () => downloadMealsJson(meals) },
            ]}
        />
    )
    const trays = meals.filter(isTray).length

    return (
        <>
            {back && (
                <BackLink onClick={back.onClick} className="mb-4">
                    {back.label}
                </BackLink>
            )}
            <PageHero
                eyebrow={`${meals.length} ${meals.length === 1 ? 'meal' : 'meals'}${trays ? ` · ${trays} batch ${trays === 1 ? 'tray' : 'trays'}` : ''}`}
                title="Meals"
                // Phones: the buttons below are hidden, so Import joins the menu and New meal sits by the search box.
                meta={moreMenu([{ label: 'Import', icon: 'fa-solid fa-file-import', onClick: () => setImporting(true) }])}
                actions={
                    <>
                        {moreMenu([])}
                        <BarButton onClick={() => setImporting(true)}>Import</BarButton>
                        <BarButton solid onClick={newMeal}>
                            New meal
                        </BarButton>
                    </>
                }
            />

            <div className="mt-6 sm:mt-8">
                <Library
                    id="meals"
                    noun="meal"
                    items={meals}
                    searchText={(m) => `${m.name} ${m.notes ?? ''} ${(m.ingredients ?? []).map((i) => i.name).join(' ')}`}
                    categories={MEAL_CATEGORIES}
                    categoryLabel="Meal of the day"
                    extraSorts={MEAL_SORTS}
                    color={(m) => MEAL_HEX[m.types[0] ?? 'dinner']}
                    meta={mealKind}
                    columns={MEAL_COLUMNS}
                    onOpen={(meal) => setDrawer({ mode: 'view', meal })}
                    onDelete={handleBulkDelete}
                    action={
                        <BarButton solid onClick={newMeal} className="sm:hidden">
                            New meal
                        </BarButton>
                    }
                    deleteNote="They come off any days where they’re only planned. Days you’ve already eaten them keep them."
                    empty={{
                        title: 'No meals yet',
                        body: 'Add the meals you eat: a name and its macros is all it takes.',
                        actions: (
                            <>
                                <BarButton solid onClick={newMeal}>
                                    New meal
                                </BarButton>
                            </>
                        ),
                    }}
                />
            </div>

            <MealViewDrawer
                meal={drawer?.mode === 'view' ? drawer.meal : null}
                portions={drawer?.mode === 'view' ? drawer.portions : undefined}
                onClose={() => setDrawer(null)}
                onEdit={(meal) => setDrawer({ mode: 'edit', meal })}
                onDuplicate={async (meal) => {
                    await handleDuplicate(meal)
                    setDrawer(null)
                }}
                onDelete={setDeleting}
                back={back}
            />



            <MealFormDrawer
                form={drawer?.mode === 'create' || drawer?.mode === 'edit' ? drawer : null}
                onClose={() => setDrawer(null)}
                onAdd={handleAdd}
                onSave={handleSave}
            />

            <ConfirmModal
                open={!!deleting}
                title="Delete this meal?"
                message={
                    <>
                        Delete <span className="font-semibold">{deleting?.name}</span>? It comes off any days
                        where it’s only planned. Days you’ve already eaten it keep it.
                    </>
                }
                confirmLabel="Delete"
                danger
                onConfirm={() => {
                    if (deleting) void handleDelete(deleting)
                    setDeleting(null)
                }}
                onClose={() => setDeleting(null)}
            />

        </>
    )
}

// ─── Meal card ──────────────────────────────────────────────────────────────────

/** A meal-of-the-day chip in its own colour. */
function TypeChip({ type }: { type: MealType }) {
    const c = CATEGORY[type]
    return (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.tile} ${c.text}`}>
            <i className={`${c.icon} text-[10px]`} aria-hidden="true" />
            {c.label}
        </span>
    )
}


/** "Tray · 5 boxes". */
function TrayChip({ boxes }: { boxes: number }) {
    return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
            <i className="fa-solid fa-box text-[10px]" aria-hidden="true" />
            Tray · {boxes} boxes
        </span>
    )
}


// ─── View drawer ────────────────────────────────────────────────────────────────

function MealViewDrawer({
    meal,
    onClose,
    onEdit,
    onDuplicate,
    onDelete,
    back,
    portions,
}: {
    meal: Meal | null
    onClose: () => void
    onEdit: (meal: Meal) => void
    onDuplicate: (meal: Meal) => Promise<void>
    onDelete: (meal: Meal) => void
    back?: { label: string; onClick: () => void }
    portions?: number
}) {
    // Retain the last meal while the drawer animates closed.
    const [view, setView] = useState<Meal | null>(meal)
    useEffect(() => {
        if (meal) setView(meal)
    }, [meal])

    const m = view
    return (
        <Drawer
            open={!!meal}
            onClose={onClose}
            size="xl"
            title={m?.name ?? 'Meal'}
            footer={
                m && (
                    <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:gap-3">
                        {/* Icon-only on phones, so all three fit on one line. */}
                        <Button variant="ghost" icon="fa-solid fa-trash-can" className="mr-auto" aria-label="Delete" onClick={() => onDelete(m)}>
                            <span className="hidden sm:inline">Delete</span>
                        </Button>
                        <Button variant="secondary" onClick={() => void onDuplicate(m)}>
                            Duplicate
                        </Button>
                        <Button icon="fa-solid fa-pen" onClick={() => onEdit(m)}>
                            Edit
                        </Button>
                    </div>
                )
            }
        >
            {back && (
                <BackLink onClick={back.onClick} className="mb-5">
                    {back.label}
                </BackLink>
            )}
            {m && <MealDetail meal={m} startPortions={portions} />}
        </Drawer>
    )
}

/**
 * A meal as a recipe: chips, one portion's numbers, then the ingredients and
 * method with a portion counter. The counter starts at what the saved
 * ingredients make (one serving, or a tray's boxes) and scales every amount.
 * "Start cooking" opens the recipe full screen, at the portions set here.
 */
export function MealDetail({
    meal,
    startPortions,
}: {
    meal: Pick<Meal, 'name' | 'types' | 'macros' | 'ingredients' | 'batchOf' | 'box' | 'method' | 'notes'>
    /** Where the counter starts, if not at the batch size — opened from the Shopping list, its count. */
    startPortions?: number
}) {
    const tray = isTray(meal) ? meal.batchOf! : null
    const base = basePortions(meal)
    const start = startPortions ?? base
    const [portions, setPortions] = useState(start)
    // A different meal in the same drawer starts again from its own batch size.
    useEffect(() => setPortions(start), [start, meal])
    const [cooking, setCooking] = useState(false)
    const ingredients = scaleIngredients(meal.ingredients ?? [], base, portions)
    const method = meal.method ?? []
    const { macros } = meal
    const hasRecipe = ingredients.length > 0 || method.length > 0
    return (
        <div className="flex flex-col gap-6">
            {(meal.types.length > 0 || tray) && (
                <div className="flex flex-wrap gap-1.5">
                    {tray && <TrayChip boxes={tray} />}
                    {meal.types.map((t) => (
                        <TypeChip key={t} type={t} />
                    ))}
                </div>
            )}
            {tray && (meal.box?.length ?? 0) > 0 && <BoxParts parts={meal.box!} />}
            <StatStrip
                stats={[
                    { icon: 'fa-solid fa-fire', label: 'Calories', value: `${kcal(macros.calories)} kcal` },
                    { icon: 'fa-solid fa-drumstick-bite', label: 'Protein', value: `${fmt(macros.protein)} g` },
                    { icon: 'fa-solid fa-wheat-awn', label: 'Carbs', value: `${fmt(macros.carbs)} g` },
                    { icon: 'fa-solid fa-droplet', label: 'Fat', value: `${fmt(macros.fat)} g` },
                ]}
            />
            <div className="flex flex-col gap-2">
                <MacroBar macros={macros} thick />
                <MacroLegend macros={macros} />
            </div>
            <p className="-mt-3 text-xs text-neutral-500">Figures are for one {tray ? 'box' : 'portion'}.</p>

            {hasRecipe && (
                <section className="flex flex-col gap-4 border-t border-hairline pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                            <p className="text-[15px] font-medium text-neutral-900">Recipe</p>
                            <p className="mt-0.5 text-[13px] text-neutral-600">
                                {portions} {portions === 1 ? 'portion' : 'portions'} · {kcal(macros.calories * portions)} kcal ·{' '}
                                {fmt(Math.round(macros.protein * portions))} g protein
                            </p>
                        </div>
                        <PortionCounter value={portions} onChange={setPortions} />
                    </div>

                    <Button icon="fa-solid fa-utensils" fullWidth onClick={() => setCooking(true)}>
                        Start cooking
                    </Button>
                    <CookMode
                        open={cooking}
                        onClose={() => setCooking(false)}
                        name={meal.name}
                        ingredients={meal.ingredients ?? []}
                        method={method}
                        base={base}
                        initialPortions={portions}
                        unit={tray ? 'box' : 'portion'}
                    />

                    {ingredients.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">Ingredients</p>
                            <ul className="divide-y divide-[#ededed] rounded-xl border border-neutral-200">
                                {ingredients.map((i, n) => (
                                    <li key={n} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                                        <span className="min-w-0 truncate text-neutral-800">{i.name}</span>
                                        <span className="shrink-0 tabular-nums text-neutral-500">{recipeAmount(i)}</span>
                                    </li>
                                ))}
                            </ul>
                            {portions !== base && (
                                <button
                                    type="button"
                                    onClick={() => setPortions(base)}
                                    className="self-start text-xs font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline"
                                >
                                    Back to {base} {base === 1 ? 'portion' : tray ? 'boxes (the whole tray)' : 'portions'}
                                </button>
                            )}
                        </div>
                    )}

                    {method.length > 0 && (
                        <div className="flex flex-col gap-2">
                            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-neutral-600">Method</p>
                            <ol className="flex flex-col gap-3">
                                {method.map((step, n) => (
                                    <li key={n} className="flex gap-3 text-sm leading-relaxed text-neutral-800">
                                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-neutral-100 text-xs font-semibold tabular-nums text-neutral-700">
                                            {n + 1}
                                        </span>
                                        <span className="min-w-0 pt-0.5">{step}</span>
                                    </li>
                                ))}
                            </ol>
                            {portions !== base && (
                                <p className="text-xs text-neutral-500">
                                    Any amounts written in the steps are for {base} {base === 1 ? 'portion' : 'portions'}.
                                </p>
                            )}
                        </div>
                    )}
                </section>
            )}

            {meal.notes && (
                <NoteBlock icon="fa-regular fa-note-sticky" title="Notes">
                    {meal.notes}
                </NoteBlock>
            )}
        </div>
    )
}

// ─── Add / edit drawer ──────────────────────────────────────────────────────────

type FormState = { mode: 'create'; type: MealType | null } | { mode: 'edit'; meal: Meal }

const num = (v: string) => Math.max(0, Number(v) || 0)

type IngredientDraft = { name: string; grams: string; items: string }
const blankIngredient = (): IngredientDraft => ({ name: '', grams: '', items: '' })
const toDraft = (i: MealIngredient): IngredientDraft => ({
    name: i.name,
    grams: i.grams ? String(i.grams) : '',
    items: i.items ? String(i.items) : '',
})

type PartDraft = { name: string; grams: string; approx?: boolean }
const blankPart = (): PartDraft => ({ name: '', grams: '' })
const toPartDraft = (p: BoxPart): PartDraft => ({ name: p.name, grams: String(p.grams), approx: p.approx })

function MealFormDrawer({
    form,
    onClose,
    onAdd,
    onSave,
}: {
    form: FormState | null
    onClose: () => void
    onAdd: (fields: MealInput) => Promise<void>
    onSave: (id: string, fields: MealInput) => Promise<void>
}) {
    const [view, setView] = useState<FormState | null>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])

    const editing = view?.mode === 'edit' ? view.meal : undefined

    const [name, setName] = useState('')
    const [types, setTypes] = useState<MealType[]>([])
    const [calories, setCalories] = useState('')
    const [protein, setProtein] = useState('')
    const [carbs, setCarbs] = useState('')
    const [fat, setFat] = useState('')
    const [rows, setRows] = useState<IngredientDraft[]>([])
    const [boxes, setBoxes] = useState('')
    const [parts, setParts] = useState<PartDraft[]>([])
    const [method, setMethod] = useState('')
    const [notes, setNotes] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    // Reset the fields whenever the drawer opens for a different meal.
    useEffect(() => {
        setName(editing?.name ?? '')
        setTypes(editing?.types ?? (view?.mode === 'create' && view.type ? [view.type] : []))
        setCalories(editing ? String(editing.macros.calories) : '')
        setProtein(editing ? String(editing.macros.protein) : '')
        setCarbs(editing ? String(editing.macros.carbs) : '')
        setFat(editing ? String(editing.macros.fat) : '')
        setRows(editing?.ingredients?.length ? editing.ingredients.map(toDraft) : [blankIngredient()])
        setBoxes(editing?.batchOf ? String(editing.batchOf) : '')
        setParts(editing?.box?.length ? editing.box.map(toPartDraft) : [blankPart()])
        setMethod((editing?.method ?? []).join('\n'))
        setNotes(editing?.notes ?? '')
        setSaving(false)
        setError('')
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view])

    const macros: Macros = { calories: num(calories), protein: num(protein), carbs: num(carbs), fat: num(fat) }
    const implied = caloriesFromMacros(macros)
    // Offer the macro-derived figure when calories are blank or clearly off.
    const offerImplied =
        implied > 0 && (macros.calories === 0 || Math.abs(implied - macros.calories) > Math.max(25, macros.calories * 0.15))

    const ingredients: MealIngredient[] = rows
        .filter((r) => r.name.trim())
        .map((r) => ({ name: r.name.trim(), grams: num(r.grams), items: num(r.items) || undefined }))
    const valid = name.trim() !== ''
    // Two boxes or more makes it a tray; blank (or 1) is a single meal.
    const batchOf = Math.round(num(boxes)) >= 2 ? Math.min(20, Math.round(num(boxes))) : null

    const box: BoxPart[] = parts
        .filter((p) => p.name.trim() && num(p.grams) > 0)
        .map((p) => ({ name: p.name.trim(), grams: Math.round(num(p.grams)), ...(p.approx ? { approx: true } : {}) }))

    function patchRow(i: number, patch: Partial<IngredientDraft>) {
        setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
    }

    // Typing a new weight means it's been weighed, so it stops being an estimate.
    function patchPart(i: number, patch: Partial<PartDraft>) {
        setParts((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch, approx: 'grams' in patch ? false : p.approx } : p)))
    }

    function toggleType(t: MealType) {
        setTypes((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : MEAL_TYPES.filter((x) => x === t || prev.includes(x))))
    }

    async function submit() {
        if (!view || !valid) return
        const fields: MealInput = {
            name: name.trim(),
            types,
            macros,
            ingredients,
            batchOf: batchOf ?? null,
            box: batchOf ? box : [],
            method: method
                .split('\n')
                .map((l) => l.trim())
                .filter(Boolean),
            notes: notes.trim() || undefined,
        }
        setSaving(true)
        setError('')
        try {
            if (view.mode === 'create') await onAdd(fields)
            else await onSave(view.meal._id, fields)
            onClose()
        } catch {
            setError('Could not save — try again.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <Drawer
            open={!!form}
            onClose={onClose}
            size="xl"
            title={view?.mode === 'edit' ? 'Edit meal' : 'New meal'}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={submit} disabled={saving || !valid}>
                        {saving ? 'Saving…' : view?.mode === 'edit' ? 'Save' : 'Add'}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                <Input
                    label="Meal name *"
                    autoFocus
                    placeholder="e.g. Chicken, rice & veg"
                    value={name}
                    error={error || undefined}
                    onChange={(e) => setName(e.target.value)}
                />

                <div className="flex flex-col gap-1.5">
                    <p className={FIELD_LABEL}>Meal of the day</p>
                    <div className="flex flex-wrap gap-2">
                        {MEAL_TYPES.map((t) => {
                            const on = types.includes(t)
                            const c = CATEGORY[t]
                            return (
                                <button
                                    key={t}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => toggleType(t)}
                                    className={`inline-flex h-10 items-center gap-1.5 sm:h-8 rounded-full px-3 text-[13px] font-medium transition-colors ${
                                        on ? `${c.tile} ${c.text} ring-1 ring-inset ${c.ring}` : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
                                    }`}
                                >
                                    <i className={`${c.icon} text-[11px]`} aria-hidden="true" />
                                    {c.label}
                                </button>
                            )
                        })}
                    </div>
                </div>

                <div className="w-full sm:w-56">
                    <Input
                        label="Boxes per tray"
                        type="number"
                        min={0}
                        max={20}
                        step={1}
                        inputMode="numeric"
                        placeholder="Single meal"
                        hint={
                            batchOf
                                ? 'A tray: macros below are one box, ingredients the whole tray.'
                                : 'Batch-cooked? Put how many boxes one tray makes.'
                        }
                        value={boxes}
                        onChange={(e) => setBoxes(e.target.value)}
                    />
                </div>

                {batchOf && (
                    <div className="flex flex-col gap-3">
                        <div>
                            <p className={FIELD_LABEL}>In each box</p>
                            <p className="mt-0.5 text-xs text-neutral-500">
                                What to weigh into a box when you fill them — e.g. 330 g of the tray, 250 g rice.
                            </p>
                        </div>
                        {parts.map((p, i) => (
                            <div key={i} className="flex items-end gap-2">
                                <div className="min-w-0 flex-1">
                                    <Input
                                        aria-label="Part of the box"
                                        placeholder="e.g. Rice (cooked)"
                                        value={p.name}
                                        onChange={(e) => patchPart(i, { name: e.target.value })}
                                    />
                                </div>
                                <div className="w-24 shrink-0">
                                    <Input
                                        aria-label="Grams in each box"
                                        type="number"
                                        min={0}
                                        step="any"
                                        inputMode="decimal"
                                        placeholder={p.approx ? '~g' : 'g'}
                                        value={p.grams}
                                        onChange={(e) => patchPart(i, { grams: e.target.value })}
                                    />
                                </div>
                                {parts.length > 1 && (
                                    <button
                                        type="button"
                                        aria-label="Remove part"
                                        onClick={() => setParts((prev) => prev.filter((_, j) => j !== i))}
                                        className="grid h-11 w-9 shrink-0 place-items-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
                                    >
                                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        ))}
                        <button
                            type="button"
                            onClick={() => setParts((prev) => [...prev, blankPart()])}
                            className="inline-flex h-10 items-center gap-1.5 self-start rounded-[10px] px-3 text-sm font-semibold text-coral-600 transition-colors hover:bg-coral-50"
                        >
                            <i className="fa-solid fa-plus text-xs" aria-hidden="true" />
                            Add part
                        </button>
                    </div>
                )}

                <div className="flex flex-col gap-2">
                    {batchOf && <p className={FIELD_LABEL}>One box</p>}
                    <div className="grid grid-cols-2 gap-3">
                        <Input label="Protein (g)" type="number" min={0} step="any" inputMode="decimal" placeholder="0" value={protein} onChange={(e) => setProtein(e.target.value)} />
                        <Input label="Carbs (g)" type="number" min={0} step="any" inputMode="decimal" placeholder="0" value={carbs} onChange={(e) => setCarbs(e.target.value)} />
                        <Input label="Fat (g)" type="number" min={0} step="any" inputMode="decimal" placeholder="0" value={fat} onChange={(e) => setFat(e.target.value)} />
                        <Input label="Calories (kcal)" type="number" min={0} step="any" inputMode="decimal" placeholder="0" value={calories} onChange={(e) => setCalories(e.target.value)} />
                    </div>
                    {offerImplied && (
                        <button
                            type="button"
                            onClick={() => setCalories(String(implied))}
                            className="inline-flex items-center gap-1.5 self-start rounded-full bg-neutral-100 px-3 py-1.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-200"
                        >
                            <i className="fa-solid fa-wand-magic-sparkles text-[11px]" aria-hidden="true" />
                            Macros add up to {kcal(implied)} kcal — use that
                        </button>
                    )}
                    <div className="flex flex-col gap-2 rounded-xl bg-neutral-50 px-3.5 py-3">
                        <MacroBar macros={macros} thick />
                        <MacroLegend macros={macros} compact />
                    </div>
                </div>

                <div className="flex flex-col gap-3">
                    <div>
                        <p className={FIELD_LABEL}>
                            {batchOf ? `Ingredients for the whole tray (${batchOf} boxes)` : 'Ingredients for one serving'}
                        </p>
                        <p className="mt-0.5 text-xs text-neutral-500">
                            Optional. With these, the shopping list buys the ingredients instead of the meal. Use
                            items for things you buy by count — 2 eggs, not 120 g.
                        </p>
                    </div>
                    {rows.map((r, i) => (
                        <div key={i} className="flex items-end gap-2">
                            <div className="min-w-0 flex-1">
                                <Input
                                    aria-label="Ingredient"
                                    placeholder="Ingredient, e.g. Chicken breast"
                                    value={r.name}
                                    onChange={(e) => patchRow(i, { name: e.target.value })}
                                />
                            </div>
                            <div className="w-20 shrink-0">
                                <Input
                                    aria-label="Grams"
                                    type="number"
                                    min={0}
                                    step="any"
                                    inputMode="decimal"
                                    placeholder="g"
                                    value={r.grams}
                                    onChange={(e) => patchRow(i, { grams: e.target.value })}
                                />
                            </div>
                            <div className="w-16 shrink-0">
                                <Input
                                    aria-label="Items"
                                    type="number"
                                    min={0}
                                    step="any"
                                    inputMode="decimal"
                                    placeholder="×"
                                    value={r.items}
                                    onChange={(e) => patchRow(i, { items: e.target.value })}
                                />
                            </div>
                            {rows.length > 1 && (
                                <button
                                    type="button"
                                    aria-label="Remove ingredient"
                                    onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                                    className="grid h-11 w-9 shrink-0 place-items-center rounded-xl text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
                                >
                                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                                </button>
                            )}
                        </div>
                    ))}
                    <button
                        type="button"
                        onClick={() => setRows((prev) => [...prev, blankIngredient()])}
                        className="inline-flex h-10 items-center gap-1.5 self-start rounded-[10px] px-3 text-sm font-semibold text-coral-600 transition-colors hover:bg-coral-50"
                    >
                        <i className="fa-solid fa-plus text-xs" aria-hidden="true" />
                        Add ingredient
                    </button>
                </div>

                <Textarea
                    label="Method"
                    rows={6}
                    hint={`One step per line — they’re numbered for you. Write it for the ingredients above (${batchOf ? 'the whole tray' : 'one serving'}).`}
                    placeholder={'Cook the rice\nSeason and fry the chicken, 6–7 min a side\nSteam the broccoli and serve'}
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                />

                <Textarea
                    label="Notes"
                    rows={3}
                    placeholder="Where it’s from, swaps, tips…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                />
            </div>
        </Drawer>
    )
}

// ─── Import ─────────────────────────────────────────────────────────────────────

/**
 * Downloads the whole library as JSON in the same shape the import takes,
 * so the file can be pasted straight back into "Import meals".
 */
function downloadMealsJson(meals: Meal[]) {
    const out = [...meals]
        .sort((a, b) => a.order - b.order)
        .map((m) => ({
            name: m.name,
            types: m.types,
            macros: m.macros,
            ingredients: m.ingredients ?? [],
            ...(isTray(m) ? { batchOf: m.batchOf } : {}),
            ...(m.box?.length ? { box: m.box } : {}),
            ...(m.method?.length ? { method: m.method } : {}),
            ...(m.notes?.trim() ? { notes: m.notes } : {}),
        }))
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `meal-library-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
}

const MEAL_TEMPLATE = JSON.stringify(
    [
        {
            name: 'Greek yoghurt, berries & granola',
            types: ['breakfast', 'snack'],
            macros: { calories: 380, protein: 28, carbs: 45, fat: 9 },
            ingredients: [
                { name: '0% Greek yoghurt', grams: 250 },
                { name: 'Mixed berries', grams: 80 },
                { name: 'Granola', grams: 30 },
            ],
        },
        {
            name: 'Chicken, rice & veg',
            types: ['lunch', 'dinner'],
            macros: { calories: 610, protein: 52, carbs: 70, fat: 12 },
            ingredients: [
                { name: 'Chicken breast', grams: 180 },
                { name: 'Basmati rice', grams: 75 },
                { name: 'Tenderstem broccoli', grams: 100 },
                { name: 'Olive oil', grams: 5 },
            ],
            method: [
                'Rinse the rice and simmer for 12 minutes, then leave covered for 5.',
                'Season the chicken and fry in the oil for 6–7 minutes a side.',
                'Steam the broccoli for 4 minutes and serve everything together.',
            ],
        },
        {
            name: 'Protein shake',
            types: ['snack'],
            macros: { calories: 160, protein: 30, carbs: 5, fat: 2 },
            ingredients: [{ name: 'Whey protein', grams: 35 }],
            notes: 'With water',
        },
        {
            name: 'Scrambled eggs on toast',
            types: ['breakfast'],
            macros: { calories: 420, protein: 24, carbs: 30, fat: 22 },
            ingredients: [
                { name: 'Eggs', items: 3 },
                { name: 'Sourdough', items: 1, grams: 50 },
            ],
        },
    ],
    null,
    2
)

function ImportNotes() {
    const f = (s: string) => <span className="font-semibold text-neutral-700">{s}</span>
    return (
        <>
            <p>{f('name')} is required. Everything else is optional.</p>
            <p>
                {f('types')} is a list of when you eat it:{' '}
                {MEAL_TYPES.map((t, i) => (
                    <span key={t}>
                        {i > 0 && ', '}
                        <code className="rounded bg-neutral-100 px-1">{t}</code>
                    </span>
                ))}
                . A meal can be more than one. Leave it out and it only turns up under “All” and in search, so it’s worth
                setting.
            </p>
            <p>
                {f('macros')} are per serving: {f('calories')} (kcal), {f('protein')}, {f('carbs')} and {f('fat')}{' '}
                (grams). Missing ones count as 0.
            </p>
            <p>
                {f('ingredients')} is what goes into one serving: a list of {f('name')} with {f('grams')} (raw weight,
                as bought) and/or {f('items')} — a count, for things you buy by number (3 eggs, not 180 g). With
                {' '}{f('items')} the shopping list buys the count; otherwise the grams. Plan the meal and its week’s shopping list buys these, merged with the same ingredient from other
                meals, so use the same names. Leave it out and the meal goes on the list as itself.
            </p>
            <p>
                {f('batchOf')} makes it a tray: how many boxes one cook makes. Then {f('macros')} are one box’s,{' '}
                {f('ingredients')} the whole tray’s, and {f('box')} is what to weigh into each box — a list of{' '}
                {f('name')} with {f('grams')}, like 330 g of the tray and 250 g rice.
            </p>

            <p>
                {f('method')} is the recipe&apos;s steps, in order — a list of strings, written for the amounts in{' '}
                {f('ingredients')}. Leave off the numbers; they&apos;re added for you. Opening a meal shows the recipe
                with a portion counter that scales the ingredients.
            </p>
            <p>{f('notes')} is free text — where it’s from, swaps, tips.</p>
            <p>A meal with the same name as one already in your library lets you choose to update it or keep both.</p>
        </>
    )
}

/** The meal's colour, as on the planner. */
const MEAL_HEX: Record<MealType, string> = { breakfast: '#CDB57A', lunch: '#B5A08C', snack: '#A9AA82', dinner: '#BE8F78' }
