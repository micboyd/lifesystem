import { useCallback, useEffect, useState } from 'react'
import ModuleLayout from '../components/ModuleLayout'
import { useSearchParams } from 'react-router-dom'
import Spinner from '../components/Spinner'
import NutritionPlanner from '../components/nutrition/NutritionPlanner'
import MealLibrary from '../components/nutrition/MealLibrary'
import PhasesTab from '../components/nutrition/PhasesTab'
import ShoppingTab from '../components/nutrition/ShoppingTab'
import { useShopping } from '../components/nutrition/ShoppingList'
import { useAuth } from '../context/AuthContext'
import { listMeals } from '../services/meals'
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

    // A meal handed over from the Planner's drawer, opened once the Meals tab shows.
    const [openMealId, setOpenMealId] = useState<string | null>(null)
    const clearOpenMeal = useCallback(() => setOpenMealId(null), [])
    const openMeal = useCallback((id: string) => {
        setOpenMealId(id)
        setTab('Meals')
    }, [])

    const [meals, setMeals] = useState<Meal[]>([])
    const [loading, setLoading] = useState(true)
    const reloadMeals = useCallback(() => listMeals().then(setMeals), [])
    useEffect(() => {
        reloadMeals().finally(() => setLoading(false))
    }, [reloadMeals])

    const shopping = useShopping()

    return (
        <ModuleLayout
            asideLabel="Meals"
            sectionsLabel="Nutrition"
            sections={TABS.map((t) => ({ label: t, icon: TAB_ICONS[t], active: t === tab, onClick: () => setTab(t) }))}
        >
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                {loading && tab !== 'Plans' ? (
                    <div className="grid place-items-center py-16">
                        <Spinner />
                    </div>
                ) : tab === 'Planner' ? (
                    <NutritionPlanner meals={meals} settingsGoals={user?.settings?.macroGoals} onMealsChanged={reloadMeals} onShopping={() => setTab('Shopping list')} onOpenMeal={openMeal} />
                ) : tab === 'Meals' ? (
                    <MealLibrary meals={meals} onChanged={reloadMeals} onShop={shopping.add} openMealId={openMealId} onOpened={clearOpenMeal} />
                ) : tab === 'Shopping list' ? (
                    <ShoppingTab meals={meals} list={shopping.list} onChange={shopping.setList} />
                ) : (
                    <PhasesTab openPhaseId={openPhaseId} onOpened={clearOpenPhase} />
                )}
            </main>
        </ModuleLayout>
    )
}
