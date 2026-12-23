import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { BRAND, NAV_ITEMS } from '../lib/workspace'
import QuickCalendar from './QuickCalendar'

/**
 * The app's navigation, AdminLife 3. One top bar everywhere: the wordmark, the
 * main modules as plain links (wide screens) and the menu button. The menu opens as a full page of big ruled rows, grouped by area.
 */

/** A link is active for its exact path and any nested route, except the root. */
export function isActive(pathname: string, to: string): boolean {
    if (to === '/') return pathname === to
    return pathname === to || pathname.startsWith(`${to}/`)
}


/** The top bar's links on wide screens. Everything else lives in the menu. */
const TOP_LINKS: { to: string; label: string }[] = [
    { to: '/', label: 'Today' },
    { to: '/calendar', label: 'Calendar' },
    { to: '/todos', label: 'To-dos' },
    { to: '/fitness', label: 'Fitness' },
    { to: '/nutrition', label: 'Nutrition' },
    { to: '/walking', label: 'Walking' },
    { to: '/finances', label: 'Money' },
]

// ─── ⌘K ──────────────────────────────────────────────────────────────────────

/** Jump to any area by typing a few letters. Opens with ⌘K / Ctrl+K anywhere. */
function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
    const navigate = useNavigate()
    const [query, setQuery] = useState('')
    const [index, setIndex] = useState(0)
    const inputRef = useRef<HTMLInputElement>(null)

    const results = useMemo(() => {
        const q = query.trim().toLowerCase()
        const all = [...NAV_ITEMS, { label: 'Profile and settings', to: '/profile', icon: 'fa-user', tone: '', dot: 'bg-neutral-900' }]
        return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all
    }, [query])

    useEffect(() => {
        if (open) inputRef.current?.focus()
    }, [open])

    if (!open) return null

    const go = (to: string) => {
        navigate(to)
        setQuery('')
        setIndex(0)
        onClose()
    }
    const onKey = (e: ReactKeyboardEvent) => {
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowDown') {
            e.preventDefault()
            setIndex((i) => Math.min(results.length - 1, i + 1))
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => Math.max(0, i - 1))
        } else if (e.key === 'Enter' && results[index]) go(results[index].to)
    }

    return (
        <div className="fixed inset-0 z-[70] flex items-start justify-center bg-neutral-900/20 px-4 pt-[12vh]" onMouseDown={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label="Go to"
                onMouseDown={(e) => e.stopPropagation()}
                className="w-full max-w-md overflow-hidden border border-neutral-900 bg-white"
            >
                <label className="flex items-center gap-2.5 border-b border-hairline px-4">
                    <i className="fa-solid fa-magnifying-glass text-[13px] text-neutral-500" aria-hidden="true" />
                    <span className="sr-only">Go to</span>
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value)
                            setIndex(0)
                        }}
                        onKeyDown={onKey}
                        placeholder="Go to…"
                        className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-neutral-500"
                    />
                    <kbd className="border border-hairline px-1.5 text-[11px] text-neutral-500">Esc</kbd>
                </label>
                <ul role="listbox" className="max-h-80 overflow-y-auto">
                    {results.length === 0 && <li className="px-3 py-3 text-sm text-neutral-500">Nothing matches.</li>}
                    {results.map((item, i) => (
                        <li key={item.to} role="option" aria-selected={i === index}>
                            <button
                                type="button"
                                onMouseEnter={() => setIndex(i)}
                                onClick={() => go(item.to)}
                                className={`flex h-11 w-full items-center gap-3 border-t border-hairline px-4 text-left text-[15px] ${
                                    i === index ? 'bg-surface-muted text-neutral-900' : 'text-neutral-700'
                                }`}
                            >
                                <span className={`h-2.5 w-2.5 ${item.dot}`} aria-hidden="true" />
                                {item.label}
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    )
}

function useCommandKey(onOpen: () => void) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                onOpen()
            }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onOpen])
}

// ─── The top bar ─────────────────────────────────────────────────────────────

const ICON_BTN = 'grid h-11 w-11 place-items-center text-neutral-900'

function TopBar({ wide, onMenu }: { wide: boolean; onMenu: () => void }) {
    const { pathname } = useLocation()
    // Phones name the module you're in; Today and anything unlisted keep the wordmark.
    const here = pathname === '/' ? null : NAV_ITEMS.find((i) => i.to !== '/' && isActive(pathname, i.to))
    return (
        <header className="sticky top-0 z-40 bg-white pt-[env(safe-area-inset-top)]">
            <div className={`flex items-center ${wide ? 'h-18 gap-10 px-10' : 'h-14 gap-1 pl-5 pr-2.5'}`}>
                <Link
                    to="/"
                    className={`font-medium tracking-[-0.03em] text-neutral-900 ${wide ? 'text-[22px]' : 'text-[19px]'}`}
                >
                    {wide || !here ? BRAND.name : here.label === 'Money' ? 'Money' : here.label}
                </Link>
                {wide && (
                    <nav aria-label="Main" className="ml-auto flex items-center gap-7 text-[15px]">
                        {TOP_LINKS.map((l) => {
                            const active = isActive(pathname, l.to)
                            return (
                                <Link
                                    key={l.to}
                                    to={l.to}
                                    aria-current={active ? 'page' : undefined}
                                    className={
                                        active
                                            ? 'text-neutral-900 underline decoration-1 underline-offset-8'
                                            : 'text-neutral-600 hover:text-neutral-900'
                                    }
                                >
                                    {l.label}
                                </Link>
                            )
                        })}
                    </nav>
                )}
                <div id="topbar-actions" className="ml-auto flex items-center" />
                <button type="button" onClick={onMenu} aria-label="Open menu" className={`${ICON_BTN} ${wide ? '' : '-mr-2.5'}`}>
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                        <path d="M3 7h18M3 12h18M3 17h18" />
                    </svg>
                </button>
            </div>
        </header>
    )
}

// ─── The menu: a full page of ruled rows ─────────────────────────────────────

/** The menu's groups, as on the 3.0 boards. Each link carries its area's colour square. */
const MENU: { label: string; items: { label: string; to: string; color?: string }[] }[] = [
    {
        label: 'Day to day',
        items: [
            { label: 'Today', to: '/', color: '#111111' },
            { label: 'Calendar', to: '/calendar' },
            { label: 'To-dos', to: '/todos' },
            { label: 'Notes', to: '/notes' },
        ],
    },
    {
        label: 'Health',
        items: [
            { label: 'Fitness', to: '/fitness', color: '#a08cb5' },
            { label: 'Nutrition', to: '/nutrition', color: '#b5a08c' },
            { label: 'Walking', to: '/walking', color: '#8fa79a' },
            { label: 'Weather', to: '/weather', color: '#8c9bb5' },
        ],
    },
    {
        label: 'Money',
        items: [
            { label: 'Monthly', to: '/finances', color: '#b58c93' },
            { label: 'Statement', to: '/finances/statement', color: '#b58c93' },
            { label: 'Budgets', to: '/finances/budgets', color: '#b58c93' },
            { label: 'Forecast', to: '/finances/forecast', color: '#b58c93' },
            { label: 'Spaces', to: '/finances/spaces', color: '#b58c93' },
        ],
    },
    {
        label: 'Plan',
        items: [
            { label: 'Weekly review', to: '/review' },
            { label: 'Goals and habits', to: '/goals' },
            { label: 'Consistency', to: '/consistency' },
            { label: 'Timeline', to: '/timeline' },
            { label: 'Perfect day', to: '/perfect-day' },
            { label: 'Days until', to: '/days-until' },
            { label: 'Days since', to: '/days-since' },
            { label: 'Birthdays', to: '/birthdays' },
        ],
    },
]

function Menu({
    wide,
    onClose,
    onSearch,
    onQuickCalendar,
}: {
    wide: boolean
    onClose: () => void
    onSearch: () => void
    onQuickCalendar: () => void
}) {
    const { pathname } = useLocation()
    const { user, logout } = useAuth()

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
        window.addEventListener('keydown', onKey)
        const prev = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        return () => {
            window.removeEventListener('keydown', onKey)
            document.body.style.overflow = prev
        }
    }, [onClose])

    // Exact match for the money pages (they nest), prefix match elsewhere.
    const current = (to: string) => (to === '/finances' ? pathname === to : isActive(pathname, to))

    return (
        <div role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-white">
            <div className={`flex shrink-0 items-center pt-[env(safe-area-inset-top)] ${wide ? 'h-18 gap-6 px-10' : 'h-14 gap-1 pl-5 pr-2.5'}`}>
                <Link to="/" onClick={onClose} className={`font-medium tracking-[-0.03em] text-neutral-900 ${wide ? 'text-[22px]' : 'text-[19px]'}`}>
                    {BRAND.name}
                </Link>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close menu"
                    className={`ml-auto grid h-11 w-11 place-items-center text-[26px] leading-none ${wide ? 'bg-[#f4f4f4]' : '-mr-2.5'}`}
                >
                    ×
                </button>
            </div>

            <div className={`mx-auto flex w-full flex-1 flex-col ${wide ? 'max-w-[1360px] px-10 pb-[72px] pt-6' : 'gap-5 px-5 pt-2'}`}>
                <button
                    type="button"
                    onClick={() => {
                        onClose()
                        onSearch()
                    }}
                    className={`flex items-center gap-3.5 bg-[#f4f4f4] text-left text-neutral-600 ${wide ? 'h-16 px-5 text-[19px]' : 'h-12 px-3.5'}`}
                >
                    <svg aria-hidden="true" width={wide ? 20 : 18} height={wide ? 20 : 18} viewBox="0 0 24 24" fill="none" stroke="#111111" strokeWidth="1.6" strokeLinecap="round">
                        <circle cx="11" cy="11" r="6.5" />
                        <path d="m20 20-4.2-4.2" />
                    </svg>
                    <span className="flex-1 truncate">{wide ? 'Search, or log something: “walk 40 min”, “£12 lunch”' : 'Search or log something'}</span>
                    {wide && <span className="text-[13px]">⌘K</span>}
                </button>

                <nav aria-label="All modules" className={`grid ${wide ? 'mt-12 grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-x-8 gap-y-10' : 'grid-cols-2 gap-x-4 gap-y-5'}`}>
                    {MENU.map((group) => (
                        <section key={group.label}>
                            <h2 className={`label-caps text-neutral-600 ${wide ? 'mb-2.5' : 'mb-1 text-[10px]'}`}>{group.label}</h2>
                            <ul>
                                {group.items.map((item) => {
                                    const active = current(item.to)
                                    return (
                                        <li key={item.to}>
                                            <Link
                                                to={item.to}
                                                onClick={onClose}
                                                aria-current={active ? 'page' : undefined}
                                                className={`flex items-center gap-3 hover:underline hover:decoration-1 hover:underline-offset-[6px] ${
 wide ? 'min-h-12 text-[22px] tracking-[-0.015em]' : 'min-h-11 text-[19px] tracking-[-0.01em]'
 } ${active ? 'font-semibold' : ''}`}
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={wide ? 'h-2 w-2 shrink-0' : 'h-[7px] w-[7px] shrink-0'}
                                                    style={{ background: active ? '#111111' : (item.color ?? 'transparent') }}
                                                />
                                                {item.label}
                                            </Link>
                                        </li>
                                    )
                                })}
                            </ul>
                        </section>
                    ))}
                </nav>

                <div
                    className={`flex items-center gap-3 bg-[#f7f7f7] ${
 wide ? 'mt-14 flex-wrap gap-4 px-6 py-5' : 'sticky bottom-0 -mx-5 mt-auto px-5 pb-[max(env(safe-area-inset-bottom),24px)] pt-3.5'
 }`}
                >
                    <span className={`grid shrink-0 place-items-center bg-neutral-900 font-medium text-white ${wide ? 'h-10 w-10' : 'h-9 w-9'}`}>
                        {(user?.name ?? 'You').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block font-medium">{user?.name ?? 'You'}</span>
                        <button
                            type="button"
                            onClick={() => {
                                onClose()
                                onQuickCalendar()
                            }}
                            className="text-[12px] text-neutral-600 underline underline-offset-4 sm:text-[13px]"
                        >
                            Quick calendar
                        </button>
                    </span>
                    <Link
                        to="/profile"
                        onClick={onClose}
                        className="label-caps flex h-11 items-center bg-white px-[18px] text-neutral-900"
                    >
                        {wide ? 'Profile and settings' : 'Settings'}
                    </Link>
                    {wide && (
                        <button
                            type="button"
                            onClick={() => {
                                onClose()
                                logout()
                            }}
                            className="label-caps flex h-11 items-center px-[18px] shadow-[inset_0_0_0_1px_#111111]"
                        >
                            Sign out
                        </button>
                    )}
                </div>
            </div>
        </div>
    )
}

export default function AppNav({ wide }: { wide: boolean }) {
    const { pathname } = useLocation()
    const [paletteOpen, setPaletteOpen] = useState(false)
    const [menuOn, setMenuOn] = useState<string | null>(null)
    const menuOpen = menuOn === pathname
    // Like the menu, the quick calendar belongs to the page it was opened on.
    const [quickOn, setQuickOn] = useState<string | null>(null)
    const closeQuick = useCallback(() => setQuickOn(null), [])
    useCommandKey(() => setPaletteOpen(true))
    return (
        <>
            <TopBar wide={wide} onMenu={() => setMenuOn(pathname)} />
            {menuOpen && (
                <Menu
                    wide={wide}
                    onClose={() => setMenuOn(null)}
                    onSearch={() => setPaletteOpen(true)}
                    onQuickCalendar={() => setQuickOn(pathname)}
                />
            )}
            <QuickCalendar open={quickOn === pathname} onClose={closeQuick} />
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </>
    )
}
