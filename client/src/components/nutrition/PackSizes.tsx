import { useState } from 'react'
import BottomSheet from '../BottomSheet'
import { BarButton, Eyebrow } from '../Blok'
import { baseName, packFor, packKey, type PackSize, type ShoppingLine } from '../../lib/shopping'

/**
 * The pack sizes sheet: how each ingredient is sold ("a head ≈ 380 g"), so a
 * weighed line can say how many to pick up. First the weighed things on this
 * list that have no size yet, then every size you've saved, to change or remove.
 */
export default function PackSizes({
    open,
    onClose,
    lines,
    sizes,
    onSave,
    onRemove,
}: {
    open: boolean
    onClose: () => void
    /** This week's lines — the weighed ones without a size are offered first. */
    lines: ShoppingLine[]
    sizes: PackSize[]
    onSave: (name: string, unit: string, grams: number) => Promise<void>
    onRemove: (size: PackSize) => Promise<void>
}) {
    // One row per ingredient, even if two lines ("Broccoli", "Broccoli, florets") share it.
    const seen = new Set<string>()
    const missing = lines.filter((l) => {
        const key = packKey(l.name)
        if (l.grams <= 0 || !key || packFor(l.name, sizes) || seen.has(key)) return false
        seen.add(key)
        return true
    })

    return (
        <BottomSheet open={open} onClose={onClose} title="Pack sizes">
            <div className="flex flex-col gap-8">
                <p className="text-[14px] leading-normal text-neutral-600">
                    Say how each thing is sold and about what one weighs. The list then tells you
                    how many to pick up: 1.2 kg of broccoli at 380 g a head is ≈ 4 heads.
                </p>

                {missing.length > 0 && (
                    <section>
                        <Eyebrow className="pb-3">
                            On this list, no size yet · {missing.length}
                        </Eyebrow>
                        <ul className="flex flex-col gap-1">
                            {missing.map((l) => (
                                <PackRow
                                    key={packKey(l.name)}
                                    name={baseName(l.name)}
                                    hint={`${Math.round(l.grams)} g needed`}
                                    onSave={onSave}
                                />
                            ))}
                        </ul>
                    </section>
                )}

                <section>
                    <Eyebrow className="pb-3">Saved · {sizes.length}</Eyebrow>
                    {sizes.length === 0 ? (
                        <p className="bg-[#f4f4f4] px-4 py-5 text-[14px] text-neutral-500">
                            None yet. Weighed things on your list show above to fill in.
                        </p>
                    ) : (
                        <ul className="flex flex-col gap-1">
                            {sizes.map((s) => (
                                <PackRow
                                    key={s._id ?? s.key}
                                    name={s.name}
                                    size={s}
                                    onSave={onSave}
                                    onRemove={() => onRemove(s)}
                                />
                            ))}
                        </ul>
                    )}
                </section>

                <AddRow onSave={onSave} />
            </div>
        </BottomSheet>
    )
}

const FIELD =
    'h-10 min-w-0 bg-white px-3 text-[15px] text-neutral-900 outline-none placeholder:text-neutral-400 focus-visible:shadow-[inset_0_-2px_0_#111111]'

/** One ingredient: what one's called and what it weighs, saved when it changes. */
function PackRow({
    name,
    size,
    hint,
    onSave,
    onRemove,
}: {
    name: string
    size?: PackSize
    hint?: string
    onSave: (name: string, unit: string, grams: number) => Promise<void>
    onRemove?: () => Promise<void>
}) {
    const [unit, setUnit] = useState(size?.unit ?? '')
    const [grams, setGrams] = useState(size ? String(size.grams) : '')
    const [busy, setBusy] = useState(false)
    const g = Number(grams)
    const valid = unit.trim() !== '' && Number.isFinite(g) && g >= 1
    const changed = !size || unit.trim().toLowerCase() !== size.unit || g !== size.grams

    async function save() {
        if (!valid || !changed || busy) return
        setBusy(true)
        try {
            await onSave(name, unit, g)
        } catch {
            // The tab has already said it didn't save; what's typed stays to try again.
        } finally {
            setBusy(false)
        }
    }

    return (
        <li className="bg-[#f4f4f4] px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px] text-neutral-900">{name}</span>
                {hint && (
                    <span className="shrink-0 text-[12px] tabular-nums text-neutral-500">
                        {hint}
                    </span>
                )}
                {onRemove && (
                    <button
                        type="button"
                        aria-label={`Remove ${name}’s size`}
                        disabled={busy}
                        onClick={() => {
                            setBusy(true)
                            onRemove().finally(() => setBusy(false))
                        }}
                        className="shrink-0 text-[13px] text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline disabled:opacity-40"
                    >
                        Remove
                    </button>
                )}
            </div>
            <form
                className="mt-2 flex items-center gap-2"
                onSubmit={(e) => {
                    e.preventDefault()
                    void save()
                }}
            >
                <span className="shrink-0 text-[13px] text-neutral-600">1</span>
                <input
                    aria-label={`What one ${name} is called`}
                    placeholder="head, bag"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className={`${FIELD} flex-1`}
                />
                <span className="shrink-0 text-[13px] text-neutral-600">≈</span>
                <input
                    aria-label={`Grams in one ${unit.trim() || 'pack'} of ${name}`}
                    inputMode="numeric"
                    placeholder="0"
                    value={grams}
                    onChange={(e) => setGrams(e.target.value.replace(/[^\d.]/g, ''))}
                    className={`${FIELD} w-16 text-right tabular-nums sm:w-20`}
                />
                <span className="shrink-0 text-[13px] text-neutral-600">g</span>
                <BarButton type="submit" solid disabled={!valid || !changed || busy}>
                    Save
                </BarButton>
            </form>
        </li>
    )
}

/** A size for something that isn't on this week's list. */
function AddRow({
    onSave,
}: {
    onSave: (name: string, unit: string, grams: number) => Promise<void>
}) {
    const [name, setName] = useState('')
    const [unit, setUnit] = useState('')
    const [grams, setGrams] = useState('')
    const g = Number(grams)
    const valid = name.trim() !== '' && unit.trim() !== '' && Number.isFinite(g) && g >= 1
    return (
        <section>
            <Eyebrow className="pb-3">Add another</Eyebrow>
            <form
                className="flex flex-wrap items-center gap-2 bg-[#f4f4f4] px-4 py-3"
                onSubmit={(e) => {
                    e.preventDefault()
                    if (!valid) return
                    void onSave(name, unit, g).then(
                        () => {
                            setName('')
                            setUnit('')
                            setGrams('')
                        },
                        () => {}
                    )
                }}
            >
                <input
                    aria-label="Ingredient"
                    placeholder="Ingredient"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={`${FIELD} w-full sm:w-auto sm:flex-1`}
                />
                <input
                    aria-label="What one is called"
                    placeholder="head, bag, tin"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className={`${FIELD} flex-1`}
                />
                <input
                    aria-label="Grams in one"
                    inputMode="numeric"
                    placeholder="g"
                    value={grams}
                    onChange={(e) => setGrams(e.target.value.replace(/[^\d.]/g, ''))}
                    className={`${FIELD} w-20 text-right tabular-nums`}
                />
                <BarButton type="submit" solid disabled={!valid}>
                    Add
                </BarButton>
            </form>
        </section>
    )
}
