import { useCallback, useEffect, useState } from 'react'
import ModuleLayout from '../components/ModuleLayout'
import { useSearchParams } from 'react-router-dom'
import Spinner from '../components/Spinner'
import NutritionPlanner, { mondayOf } from '../components/nutrition/NutritionPlanner'
import MealLibrary from '../components/nutrition/MealLibrary'
import PhasesTab from '../components/nutrition/PhasesTab'
import ShoppingTab from '../components/nutrition/ShoppingTab'
import { useShopping } from '../components/nutrition/ShoppingList'
import { useAuth } from '../context/AuthContext'
import { listMeals } from '../services/meals'
import { todayKey } from '../lib/calendar'
import type { Meal } from '../types'

const TABS = ['Planner', 'Meals', 'Shopping list', 'Plans'] as const
type Tab = (typeof TABS)[number]

const TAB_ICONS: Record<Tab, string> = {
    Planner: 'fa-solid fa-table-cells',
    Meals: 'fa-solid fa-book-open',
    'Shopping list': 'fa-solid fa-cart-shopping',
    Plans: 'fa-solid fa-file-lines',
}

/** `?tab=` names a tab on arrival (the old `phases` and `library` names still work). */
function tabFrom(param: string | null): Tab {
    switch (param) {
        case 'plans':
        case 'phases':
            return 'Plans'
        case 'meals':
        case 'library':
            return 'Meals'
        case 'shopping':
            return 'Shopping list'
        default:
            return 'Planner'
    }
}

/**
 * Nutrition, kept simple: plan your days, keep your meals (macros per meal),
 * build a shopping list from what you're making, and a plan's daily targets to
 * steer by.
 */
export default function Nutrition() {
    const { user } = useAuth()

    // `?tab=plans&plan=<id>` is how the Timeline page hands off a nutrition
    // plan to edit (the old `phases`/`phase` names still work). Read once on
    // arrival, then dropped from the URL.
    const [searchParams, setSearchParams] = useSearchParams()
    const [tab, setTab] = useState<Tab>(() => tabFrom(searchParams.get('tab')))
    const [openPhaseId, setOpenPhaseId] = useState<string | null>(() => searchParams.get('plan') ?? searchParams.get('phase'))
    const clearOpenPhase = useCallback(() => setOpenPhaseId(null), [])
    useEffect(() => {
        if (searchParams.has('tab') || searchParams.has('plan') || searchParams.has('phase')) setSearchParams({}, { replace: true })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // A meal handed over from the Planner's drawer or the Shopping list, opened
    // once the Meals tab shows. From the Shopping list, Meals offers a way back
    // until you move tabs yourself.
    const [openMealId, setOpenMealId] = useState<string | null>(null)
    const [openPortions, setOpenPortions] = useState<number | undefined>()
    const [backTo, setBackTo] = useState<Tab | null>(null)
    const clearOpenMeal = useCallback(() => setOpenMealId(null), [])
    /** `portions`: what the recipe's counter starts at (the Shopping list's count). */
    const openMeal = useCallback((id: string, from: Tab | null = null, portions?: number) => {
        setOpenMealId(id)
        setOpenPortions(portions)
        setBackTo(from)
        setTab('Meals')
    }, [])
    const goTo = (t: Tab) => {
        setBackTo(null)
        setTab(t)
    }

    const [meals, setMeals] = useState<Meal[]>([])
    const [loading, setLoading] = useState(true)
    const reloadMeals = useCallback(() => listMeals().then(setMeals), [])
    useEffect(() => {
        reloadMeals().finally(() => setLoading(false))
    }, [reloadMeals])

    // The week on show, by its Monday: the Planner and the Shopping list share it,
    // so the shopping list is always the one for the week you're looking at.
    const [week, setWeek] = useState(() => mondayOf(todayKey()))
    const shopping = useShopping(week)

    return (
        <ModuleLayout
            asideLabel="Meals"
            sectionsLabel="Nutrition"
            sections={TABS.map((t) => ({ label: t, icon: TAB_ICONS[t], active: t === tab, onClick: () => goTo(t) }))}
        >
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                {loading && tab !== 'Plans' ? (
                    <div className="grid place-items-center py-16">
                        <Spinner />
                    </div>
                ) : tab === 'Planner' ? (
                    <NutritionPlanner meals={meals} settingsGoals={user?.settings?.macroGoals} onMealsChanged={reloadMeals} onShopping={() => goTo('Shopping list')} onOpenMeal={(id) => openMeal(id)} week={week} onWeek={setWeek} />
                ) : tab === 'Meals' ? (
                    <MealLibrary
                        meals={meals}
                        onChanged={reloadMeals}
                        onShop={shopping.add}
                        openMealId={openMealId}
                        openPortions={openPortions}
                        onOpened={clearOpenMeal}
                        back={backTo === 'Shopping list' ? { label: 'Back to shopping list', onClick: () => goTo('Shopping list') } : undefined}
                    />
                ) : tab === 'Shopping list' ? (
                    <ShoppingTab meals={meals} week={week} onWeek={setWeek} list={shopping.list} ready={shopping.ready} onChange={shopping.setList} onOpenMeal={(id, portions) => openMeal(id, 'Shopping list', portions)} />
                ) : (
                    <PhasesTab openPhaseId={openPhaseId} onOpened={clearOpenPhase} />
                )}
            </main>
        </ModuleLayout>
    )
}
