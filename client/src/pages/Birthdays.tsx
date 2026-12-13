import { BarButton, NextBlock, PageHero, SectionTitle } from '../components/Blok'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import Container from '../components/Container'
import Input from '../components/Input'
import Button from '../components/Button'
import Select from '../components/Select'
import Drawer from '../components/Drawer'
import ConfirmModal from '../components/ConfirmModal'
import Library, { type LibraryCategory } from '../components/Library'
import { useToast } from '../context/ToastContext'
import type { Birthday } from '../types'
import { listBirthdays, createBirthday, updateBirthday, deleteBirthday } from '../services/birthdays'
import { bulkDeleteBirthdays } from '../services/bulkDelete'

const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
]

const MONTH_OPTIONS = MONTHS.map((m, i) => ({ label: m, value: String(i + 1).padStart(2, '0') }))

/** The birthday colour on library rows. */
const BIRTHDAY_TINT = '#B58C93'

function daysInMonth(month: number): number {
    // Use a leap year so Feb has 29 days
    return new Date(2000, month, 0).getDate()
}

function formatDate(mmdd: string): string {
    const [mm, dd] = mmdd.split('-').map(Number)
    return `${dd} ${MONTHS[mm - 1]}`
}

/** Days from today to the next time this birthday comes round (0 = today). */
function daysAway(mmdd: string, now = new Date()): number {
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const [mm, dd] = mmdd.split('-').map(Number)
    let d = new Date(now.getFullYear(), mm - 1, dd)
    if (d.getTime() < t0) d = new Date(now.getFullYear() + 1, mm - 1, dd)
    return Math.round((d.getTime() - t0) / 86_400_000)
}

function awayLabel(days: number): string {
    if (days === 0) return 'Today'
    if (days === 1) return 'Tomorrow'
    if (days < 30) return `${days} days`
    const months = Math.round(days / 30)
    return `${months} month${months !== 1 ? 's' : ''}`
}

/** Birthdays by month. */
const BIRTHDAY_CATEGORIES: LibraryCategory<Birthday>[] = MONTHS.map((m, i) => ({
    value: String(i + 1).padStart(2, '0'),
    label: m.slice(0, 3),
    match: (b: Birthday) => b.date.slice(0, 2) === String(i + 1).padStart(2, '0'),
}))

/** Library order: the next one coming up first. */
const soonestFirst = (list: Birthday[]) => [...list].sort((a, b) => daysAway(a.date) - daysAway(b.date))

type Drawered = { mode: 'create' } | { mode: 'edit'; birthday: Birthday } | null

export default function Birthdays() {
    const toast = useToast()
    const [birthdays, setBirthdays] = useState<Birthday[]>([])
    const [loading, setLoading] = useState(true)
    const [drawer, setDrawer] = useState<Drawered>(null)

    useEffect(() => {
        listBirthdays()
            .then(setBirthdays)
            .catch(() => toast.show('Could not load your birthdays.'))
            .finally(() => setLoading(false))
    }, [toast])

    const next = useMemo(() => soonestFirst(birthdays)[0] ?? null, [birthdays])
    const thisMonth = useMemo(() => {
        const mm = String(new Date().getMonth() + 1).padStart(2, '0')
        return birthdays.filter((b) => b.date.slice(0, 2) === mm).length
    }, [birthdays])

    function upsert(b: Birthday) {
        setBirthdays((prev) => (prev.some((p) => p._id === b._id) ? prev.map((p) => (p._id === b._id ? b : p)) : [...prev, b]))
    }

    async function handleBulkDelete(ids: string[]) {
        await bulkDeleteBirthdays(ids)
        const gone = new Set(ids)
        setBirthdays((prev) => prev.filter((b) => !gone.has(b._id)))
    }

    const nextDays = next ? daysAway(next.date) : 0
    const nextDate = next
        ? (() => {
              const d = new Date()
              d.setDate(d.getDate() + nextDays)
              return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
          })()
        : ''

    return (
        <Container as="main" className="py-10">
            <PageHero
                phone
                eyebrow={`${birthdays.length} ${birthdays.length === 1 ? 'person' : 'people'} · ${thisMonth} this month`}
                title="Birthdays"
            />
            {next && (
                <div className="mt-6 sm:mt-8">
                    <NextBlock
                        label={nextDays === 0 ? 'Today' : nextDays === 1 ? 'Tomorrow' : `In ${nextDays} days`}
                        meta={nextDate}
                        title={next.name}
                        body={nextDays > 3 ? 'Time to sort a card or a present.' : 'Coming up very soon.'}
                    />
                </div>
            )}

            <section aria-labelledby="birthdays-all" className="mt-10 sm:mt-12">
                <div className="mb-3.5">
                    <SectionTitle id="birthdays-all">Everyone</SectionTitle>
                </div>
                <Library
                    id="birthdays"
                    action={
                        <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                            New birthday
                        </BarButton>
                    }
                    noun="birthday"
                    items={birthdays}
                    loading={loading}
                    order={soonestFirst}
                    nameHead="Name"
                    categories={BIRTHDAY_CATEGORIES}
                    categoryLabel="Month"
                    color={() => BIRTHDAY_TINT}
                    meta={(b) => formatDate(b.date)}
                    columns={[
                        { head: 'Comes round', width: '120px', align: 'right', phone: true, render: (b) => awayLabel(daysAway(b.date)) },
                    ]}
                    onOpen={(birthday) => setDrawer({ mode: 'edit', birthday })}
                    openLabel="Edit"
                    onDelete={handleBulkDelete}
                    empty={{
                        title: 'No birthdays yet',
                        body: 'Add the people you want reminding about. They show on the calendar too.',
                        actions: (
                            <BarButton solid onClick={() => setDrawer({ mode: 'create' })}>
                                New birthday
                            </BarButton>
                        ),
                    }}
                />
            </section>

            <BirthdayDrawer
                form={drawer}
                onClose={() => setDrawer(null)}
                onSaved={(b) => {
                    upsert(b)
                    setDrawer(null)
                }}
                onDeleted={(id) => {
                    setBirthdays((prev) => prev.filter((b) => b._id !== id))
                    setDrawer(null)
                }}
            />
        </Container>
    )
}

/** Add or edit one birthday: a name, a month and a day. */
function BirthdayDrawer({
    form,
    onClose,
    onSaved,
    onDeleted,
}: {
    form: Drawered
    onClose: () => void
    onSaved: (b: Birthday) => void
    onDeleted: (id: string) => void
}) {
    const toast = useToast()
    // Keep the last form while the drawer animates closed.
    const [view, setView] = useState<Drawered>(form)
    useEffect(() => {
        if (form) setView(form)
    }, [form])
    const editing = view?.mode === 'edit' ? view.birthday : null

    const [name, setName] = useState('')
    const [month, setMonth] = useState('01')
    const [day, setDay] = useState('1')
    const [saving, setSaving] = useState(false)
    const [confirming, setConfirming] = useState(false)

    useEffect(() => {
        const [mm, dd] = (editing?.date ?? '01-01').split('-')
        setName(editing?.name ?? '')
        setMonth(mm)
        setDay(String(parseInt(dd, 10)))
        setSaving(false)
    }, [view, editing])

    const maxDay = daysInMonth(parseInt(month, 10))

    async function submit(e?: FormEvent) {
        e?.preventDefault()
        if (!name.trim()) return
        const date = `${month}-${String(Math.min(parseInt(day, 10), maxDay)).padStart(2, '0')}`
        setSaving(true)
        try {
            onSaved(editing ? await updateBirthday(editing._id, name.trim(), date) : await createBirthday(name.trim(), date))
        } catch {
            toast.show('Could not save that birthday.')
            setSaving(false)
        }
    }

    async function remove() {
        if (!editing) return
        try {
            await deleteBirthday(editing._id)
            onDeleted(editing._id)
        } catch {
            toast.show('Could not delete that birthday.')
        }
    }

    return (
        <Drawer
            open={!!form}
            onClose={onClose}
            title={editing ? 'Edit birthday' : 'New birthday'}
            footer={
                <div className="flex w-full items-center gap-2">
                    {editing && (
                        <Button variant="ghost" className="mr-auto" onClick={() => setConfirming(true)}>
                            Delete
                        </Button>
                    )}
                    <Button variant="ghost" className={editing ? '' : 'ml-auto'} onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => void submit()} disabled={saving || !name.trim()}>
                        {saving ? 'Saving…' : 'Save'}
                    </Button>
                </div>
            }
        >
            <form onSubmit={submit} className="flex flex-col gap-5">
                <Input label="Name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mum" />
                <div className="grid grid-cols-2 gap-3">
                    <Select label="Month" value={month} onChange={setMonth} options={MONTH_OPTIONS} />
                    <Select
                        label="Day"
                        value={String(Math.min(parseInt(day, 10), maxDay))}
                        onChange={setDay}
                        options={Array.from({ length: maxDay }, (_, i) => ({ label: String(i + 1), value: String(i + 1) }))}
                    />
                </div>
                <button type="submit" className="hidden" aria-hidden="true" />
            </form>
            <ConfirmModal
                open={confirming}
                title={`Delete ${editing?.name ?? 'this birthday'}?`}
                message="This can’t be undone."
                confirmLabel="Delete"
                danger
                onConfirm={() => void remove()}
                onClose={() => setConfirming(false)}
            />
        </Drawer>
    )
}
