import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Button from '../Button'
import Input from '../Input'
import DatePicker from '../DatePicker'
import Drawer from '../Drawer'
import { Segmented } from '../Blok'
import { useToast } from '../../context/ToastContext'
import { todayKey } from '../../lib/calendar'
import { saveWeightLog, updateWeightLog, type WeightLogPayload } from '../../services/weightLogs'
import { deletePhoto, uploadPhoto } from '../../services/progressPhotos'
import { MEASUREMENT_FIELDS } from '../../types'
import type { BodyFatMethod, PhotoPose, ProgressPhoto, WeightLog } from '../../types'

const FAT_METHODS: { value: BodyFatMethod; label: string }[] = [
    { value: 'scan', label: 'Scan' },
    { value: 'scale', label: 'Scales' },
    { value: 'estimate', label: 'Estimate' },
]

const POSES: { value: PhotoPose; label: string }[] = [
    { value: 'front', label: 'Front' },
    { value: 'side', label: 'Side' },
    { value: 'back', label: 'Back' },
]

/** What one save changed, so the page can update without reloading. */
export interface WeighInSaved {
    log: WeightLog
    /** The weigh-in's date before this save, when it was an edit. */
    previousDate?: string
    added: ProgressPhoto[]
    removed: string[]
}

/**
 * One weigh-in: the reading and the photos taken that morning. The photos
 * belong to it — they share its date, move when it moves and go when it's
 * deleted. Nothing is written until Save: the reading first, then photos
 * marked for removal, then new ones uploaded one at a time.
 */
export default function WeighInDrawer({
    open,
    initial,
    startDate,
    photos,
    photosOn,
    onSaved,
    onDelete,
    onClose,
}: {
    open: boolean
    initial: WeightLog | null
    /** For a new weigh-in: the day to start on. */
    startDate?: string
    /** Every progress photo; the drawer shows the ones on its day. */
    photos: ProgressPhoto[]
    /** Whether photo storage is set up. */
    photosOn: boolean
    onSaved: (result: WeighInSaved) => void
    onDelete: (log: WeightLog) => void
    onClose: () => void
}) {
    const toast = useToast()
    const [date, setDate] = useState(initial?.date ?? startDate ?? todayKey())
    const [weight, setWeight] = useState(initial ? String(initial.weight) : '')
    const [waist, setWaist] = useState(initial?.waist ? String(initial.waist) : '')
    const [bodyFat, setBodyFat] = useState(initial?.bodyFat ? String(initial.bodyFat) : '')
    const [fatMethod, setFatMethod] = useState<BodyFatMethod>(initial?.bodyFatMethod ?? 'scale')
    const [files, setFiles] = useState<Partial<Record<PhotoPose, File>>>({})
    const [removing, setRemoving] = useState<Set<string>>(new Set())
    const [saving, setSaving] = useState(false)

    // An edit keeps its own photos (they move with it); a new one shows any
    // already on the chosen day, which it takes in.
    const day = initial?.date ?? date
    const own = photos.filter((p) => p.kind === 'progress' && p.date === day)
    const kept = own.filter((p) => !removing.has(p._id))
    const newCount = Object.keys(files).length

    async function submit(e?: FormEvent) {
        e?.preventDefault()
        const kg = Number(weight)
        if (!Number.isFinite(kg) || kg <= 0) {
            toast.error('Enter a weight in kg')
            return
        }
        const cm = waist.trim() ? Number(waist) : undefined
        const fat = bodyFat.trim() ? Number(bodyFat) : undefined
        if (fat !== undefined && (!Number.isFinite(fat) || fat <= 0 || fat > 100)) {
            toast.error('Body fat must be a percentage between 0 and 100')
            return
        }
        setSaving(true)
        // Carry through what this form doesn't edit — the other circumferences
        // and any note — so correcting a weight here never erases them.
        const untouched = Object.fromEntries(
            MEASUREMENT_FIELDS.filter((f) => f !== 'waist').map((f) => [f, initial?.[f]])
        )
        const payload: WeightLogPayload = {
            ...untouched,
            date,
            weight: kg,
            waist: cm !== undefined && Number.isFinite(cm) && cm > 0 ? cm : undefined,
            bodyFat: fat,
            bodyFatMethod: fat !== undefined ? fatMethod : undefined,
            notes: initial?.notes,
        }

        let log: WeightLog
        try {
            log = initial ? await updateWeightLog(initial._id, payload) : await saveWeightLog(payload)
        } catch (err) {
            const msg = (err as { response?: { data?: { message?: string } } }).response?.data?.message
            toast.error(msg ?? 'Could not save that weigh-in')
            setSaving(false)
            return
        }

        const removed: string[] = []
        const added: ProgressPhoto[] = []
        const failed: string[] = []
        for (const id of removing) {
            try {
                await deletePhoto(id)
                removed.push(id)
            } catch {
                failed.push('a removed photo')
            }
        }
        for (const { value: pose, label } of POSES) {
            const file = files[pose]
            if (!file) continue
            try {
                added.push(await uploadPhoto(file, { kind: 'progress', pose, date: log.date }))
            } catch {
                failed.push(`the ${label.toLowerCase()} photo`)
            }
        }
        setSaving(false)
        onSaved({ log, previousDate: initial?.date, added, removed })
        if (failed.length)
            toast.error(`Weigh-in saved, but ${failed.join(' and ')} didn’t go through — open it to try again`)
        else toast.show('Weigh-in saved.', 'success')
    }

    return (
        <Drawer
            size="2xl"
            open={open}
            onClose={onClose}
            title={initial ? 'Edit weigh-in' : 'Log weigh-in'}
            footer={
                <div className="flex w-full flex-wrap items-center justify-end gap-3">
                    {initial && (
                        <Button
                            variant="ghost"
                            icon="fa-solid fa-trash-can"
                            className="mr-auto"
                            onClick={() => onDelete(initial)}
                            disabled={saving}
                        >
                            Delete
                        </Button>
                    )}
                    <Button variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button icon="fa-solid fa-check" onClick={() => void submit()} disabled={saving}>
                        {saving ? (newCount ? 'Uploading…' : 'Saving…') : 'Save'}
                    </Button>
                </div>
            }
        >
            <form onSubmit={submit} className="flex flex-col gap-5">
                <p className="text-sm leading-relaxed text-neutral-500">
                    Weigh first thing, after the loo and before eating, so every reading is taken
                    the same way.
                </p>
                <div className="flex flex-col gap-1.5">
                    <label className="text-[13px] font-medium text-neutral-700">Date</label>
                    <DatePicker
                        value={date}
                        maxDate={todayKey()}
                        clearable={false}
                        onChange={(v) => setDate(typeof v === 'string' ? v : todayKey())}
                    />
                </div>
                <Input
                    label="Weight (kg)"
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    placeholder="0.0"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-3">
                    <Input
                        label="Waist (cm)"
                        type="number"
                        step="0.1"
                        inputMode="decimal"
                        placeholder="Optional"
                        value={waist}
                        onChange={(e) => setWaist(e.target.value)}
                    />
                    <Input
                        label="Body fat (%)"
                        type="number"
                        step="0.1"
                        min={0}
                        max={100}
                        inputMode="decimal"
                        placeholder="Optional"
                        value={bodyFat}
                        onChange={(e) => setBodyFat(e.target.value)}
                    />
                </div>
                {bodyFat.trim() && (
                    <div className="flex flex-col gap-1.5">
                        <span className="text-[13px] font-medium text-neutral-700">Body fat measured by</span>
                        <Segmented label="Body fat measured by" options={FAT_METHODS} value={fatMethod} onChange={setFatMethod} className="self-start" />
                        {fatMethod !== 'scan' && <span className="text-[12px] text-neutral-500">Only a scan counts for a goal that needs one.</span>}
                    </div>
                )}

                <div className="flex flex-col gap-1.5 border-t border-hairline pt-5">
                    <span className="text-[13px] font-medium text-neutral-700">Photos</span>
                    {photosOn ? (
                        <>
                            <div className="grid grid-cols-3 gap-2">
                                {POSES.map(({ value, label }) => {
                                    const here = kept.filter((p) => p.pose === value)
                                    if (here.length)
                                        return (
                                            <div key={value} className="flex min-w-0 flex-col gap-1">
                                                {here.map((p) => (
                                                    <SavedPhoto
                                                        key={p._id}
                                                        photo={p}
                                                        label={label}
                                                        disabled={saving}
                                                        onRemove={() =>
                                                            setRemoving((prev) => new Set(prev).add(p._id))
                                                        }
                                                    />
                                                ))}
                                                <span className="text-center text-[12px] font-medium text-neutral-700">
                                                    {label}
                                                </span>
                                            </div>
                                        )
                                    return (
                                        <PoseSlot
                                            key={value}
                                            label={label}
                                            file={files[value] ?? null}
                                            disabled={saving}
                                            onChange={(f) =>
                                                setFiles((prev) => {
                                                    const next = { ...prev }
                                                    if (f) next[value] = f
                                                    else delete next[value]
                                                    return next
                                                })
                                            }
                                        />
                                    )
                                })}
                            </div>
                            {removing.size > 0 ? (
                                <p className="text-[12px] text-neutral-500">
                                    {removing.size === 1 ? '1 photo' : `${removing.size} photos`} will be
                                    deleted when you save.{' '}
                                    <button
                                        type="button"
                                        onClick={() => setRemoving(new Set())}
                                        className="font-medium text-neutral-900 underline-offset-2 hover:underline"
                                    >
                                        Undo
                                    </button>
                                </p>
                            ) : (
                                <p className="text-[12px] text-neutral-500">
                                    Same light, same spot each time. They&rsquo;re part of this
                                    weigh-in: delete it and they go too.
                                </p>
                            )}
                        </>
                    ) : (
                        <p className="text-[12px] text-neutral-500">
                            Photos need Cloudinary — add <code>CLOUDINARY_URL</code> to the server.
                        </p>
                    )}
                </div>
                {/* Enter in a field saves. */}
                <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
            </form>
        </Drawer>
    )
}

/** A photo already in the weigh-in: tap to see it full size, × to remove it. */
function SavedPhoto({
    photo,
    label,
    disabled,
    onRemove,
}: {
    photo: ProgressPhoto
    label: string
    disabled: boolean
    onRemove: () => void
}) {
    return (
        <div className="relative">
            <a
                href={photo.url}
                target="_blank"
                rel="noreferrer"
                className="block aspect-[3/4] w-full overflow-hidden rounded-xl bg-neutral-100"
                aria-label={`Open the ${label.toLowerCase()} photo`}
            >
                <img src={photo.thumbUrl} alt="" className="h-full w-full object-cover" />
            </a>
            {!disabled && (
                <button
                    type="button"
                    onClick={onRemove}
                    aria-label={`Remove the ${label.toLowerCase()} photo`}
                    className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-[12px] text-neutral-700 shadow-sm"
                >
                    <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
            )}
        </div>
    )
}

/** One pose's picker: empty dashed box, or the chosen photo with a remove button. */
function PoseSlot({
    label,
    file,
    disabled,
    onChange,
}: {
    label: string
    file: File | null
    disabled: boolean
    onChange: (file: File | null) => void
}) {
    const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file])
    useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])

    return (
        <div className="flex min-w-0 flex-col gap-1">
            <div className="relative">
                <label className={`block ${disabled ? 'pointer-events-none' : 'cursor-pointer'}`}>
                    <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={disabled}
                        onChange={(e) => {
                            onChange(e.target.files?.[0] ?? null)
                            e.target.value = ''
                        }}
                    />
                    {preview ? (
                        <span className="block aspect-[3/4] w-full overflow-hidden rounded-xl bg-neutral-100">
                            <img src={preview} alt="" className="h-full w-full object-cover" />
                        </span>
                    ) : (
                        <span className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-1.5 rounded-xl bg-[#f4f4f4] text-neutral-500 hover:bg-neutral-50">
                            <i className="fa-solid fa-camera" aria-hidden="true" />
                            <span className="text-[12px] font-medium">Add</span>
                        </span>
                    )}
                </label>
                {file && !disabled && (
                    <button
                        type="button"
                        onClick={() => onChange(null)}
                        aria-label={`Remove ${label.toLowerCase()} photo`}
                        className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-white/90 text-[12px] text-neutral-700 shadow-sm"
                    >
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                )}
            </div>
            <span className="text-center text-[12px] font-medium text-neutral-700">{label}</span>
        </div>
    )
}
