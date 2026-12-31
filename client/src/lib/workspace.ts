/**
 * Navigation config: the destinations in the sidebar rail and drawer, and the
 * brand shown above them.
 */

export interface NavItem {
    label: string
    to: string
    /** Font Awesome class suffix, e.g. "fa-house". */
    icon: string
    /** The life area's tint and hue for the icon tile, so each destination keeps its colour everywhere. */
    tone: string
    /** The area's colour as a solid fill, for the small square beside its name. */
    dot: string
}

export const BRAND = {
    name: 'AdminLife',
    icon: 'fa-layer-group',
    markClass: 'bg-neutral-900 text-white',
    navActiveClass: 'bg-white text-neutral-900 shadow-sm ring-1 ring-neutral-900/[0.06]',
    navActiveIconClass: '',
    profileActiveClass: 'bg-coral-50',
}

export const NAV_ITEMS: NavItem[] = [
    { label: 'Today', to: '/', icon: 'fa-house', tone: 'bg-area-home-bg text-area-home', dot: 'bg-neutral-900' },
    {
        label: 'Calendar',
        to: '/calendar',
        icon: 'fa-calendar-days',
        tone: 'bg-brand-50 text-brand-500', dot: 'bg-tint-health',
    },
    {
        label: 'Money',
        to: '/finances',
        icon: 'fa-wallet',
        tone: 'bg-area-money-bg text-area-money', dot: 'bg-tint-money',
    },
    {
        label: 'Habits & goals',
        to: '/goals',
        icon: 'fa-bullseye',
        tone: 'bg-area-habits-bg text-area-habits', dot: 'bg-tint-fitness',
    },
    {
        label: 'Fitness',
        to: '/fitness',
        icon: 'fa-dumbbell',
        tone: 'bg-area-fitness-bg text-area-fitness', dot: 'bg-tint-fitness',
    },
    {
        label: 'Nutrition',
        to: '/nutrition',
        icon: 'fa-bowl-food',
        tone: 'bg-area-nutrition-bg text-area-nutrition', dot: 'bg-tint-nutrition',
    },
    {
        label: 'Walking',
        to: '/walking',
        icon: 'fa-person-walking',
        tone: 'bg-area-walking-bg text-area-walking', dot: 'bg-tint-walking',
    },
    {
        label: 'Timeline',
        to: '/timeline',
        icon: 'fa-route',
        tone: 'bg-area-home-bg text-area-home', dot: 'bg-tint-fitness',
    },
    {
        label: 'To-dos',
        to: '/todos',
        icon: 'fa-list-check',
        tone: 'bg-neutral-100 text-neutral-700', dot: 'bg-neutral-900',
    },
    {
        label: 'Round-up',
        to: '/round-up',
        icon: 'fa-list-ul',
        tone: 'bg-neutral-100 text-neutral-700', dot: 'bg-neutral-900',
    },
    {
        label: 'Weekly review',
        to: '/review',
        icon: 'fa-clipboard-check',
        tone: 'bg-neutral-100 text-neutral-700', dot: 'bg-neutral-900',
    },
    {
        label: 'Notes',
        to: '/notes',
        icon: 'fa-note-sticky',
        tone: 'bg-neutral-100 text-neutral-700', dot: 'bg-tint-neutral',
    },
    {
        label: 'Weather',
        to: '/weather',
        icon: 'fa-cloud-sun',
        tone: 'bg-area-weather-bg text-area-weather', dot: 'bg-tint-health',
    },
    {
        label: 'Day counters',
        to: '/days',
        icon: 'fa-hourglass-half',
        tone: 'bg-area-countdowns-bg text-area-countdowns', dot: 'bg-tint-neutral',
    },
    {
        label: 'Birthdays',
        to: '/birthdays',
        icon: 'fa-cake-candles',
        tone: 'bg-neutral-100 text-neutral-700', dot: 'bg-tint-neutral',
    },
]

export interface NavGroup {
    label: string
    /** Paths from NAV_ITEMS, in the order they appear in the group. */
    paths: string[]
}

/**
 * How the mobile menu groups NAV_ITEMS. The desktop rail keeps the flat order
 * above; any item left out of every group lands in a trailing "More" group.
 */
export const NAV_GROUPS: NavGroup[] = [
    { label: 'Day to day', paths: ['/', '/round-up', '/calendar', '/todos', '/notes', '/weather'] },
    { label: 'Plan', paths: ['/review', '/goals'] },
    { label: 'Health', paths: ['/fitness', '/nutrition', '/walking', '/timeline'] },
    { label: 'Money', paths: ['/finances'] },
]
