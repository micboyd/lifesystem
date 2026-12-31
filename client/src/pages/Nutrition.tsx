import { useCallback, useEffect, useRef, useState } from 'react'
import ModuleLayout from '../components/ModuleLayout'
import { useSearchParams } from 'react-router-dom'
import Spinner from '../components/Spinner'
import NutritionPlanner from '../components/nutrition/NutritionPlanner'
import MealLibrary from '../components/nutrition/MealLibrary'
import PhasesTab from '../components/nutrition/PhasesTab'
import ShoppingTab from '../components/nutrition/ShoppingTab'
import CookTab from '../components/nutrition/CookTab'
import WeekBar from '../components/planner/WeekBar'
import CookDaysBar from '../components/nutrition/CookDaysBar'
import { loadCookDays, saveCookDays } from '../components/nutrition/cookDays'
import { useAuth } from '../context/AuthContext'
import { listMeals } from '../services/meals'
import { todayKey } from '../lib/calendar'
import { NUTRITION_TABS, nutritionParams, nutritionPlace, type NutritionTab } from '../lib/nutritionNav'
import type { Meal } from '../types'

const LABELS: Record<NutritionTab, string> = {
    planner: 'Planner',
    shopping: 'Shopping list',
    cook: 'Cook',
    meals: 'Meals',
    plans: 'Plans',
}

/** Where the full name would push the last tab off a phone. */
const SHORT: Partial<Record<NutritionTab, string>> = { shopping: 'Shopping' }

const ICONS: Record<NutritionTab, string> = {
    planner: 'fa-solid fa-table-cells',
    shopping: 'fa-solid fa-cart-shopping',
    cook: 'fa-solid fa-fire-burner',
    meals: 'fa-solid fa-book-open',
    plans: 'fa-solid fa-file-lines',
}

/**
 * Nutrition, in the order you use it: plan a week, shop for it, cook it. Those
 * three are always about the same week. Then the meals it's built from, and a
 * plan's daily targets to steer by.
 */
export default function Nutrition() {
    const { user } = useAuth()
    const [searchParams, setSearchParams] = useSearchParams()
    const today = todayKey()
    const { tab, week } = nutritionPlace(searchParams, today)

    // `?tab=plans&plan=<id>` is how the Timeline page hands off a nutrition
    // plan to edit (the old `phase` name still works). Read once on arrival;
    // moving anywhere drops it from the URL.
    const [openPhaseId, setOpenPhaseId] = useState<string | null>(() => searchParams.get('plan') ?? searchParams.get('phase'))
    const clearOpenPhase = useCallback(() => setOpenPhaseId(null), [])

    // Where we are now, for callbacks that mustn't change each time the URL does.
    const place = useRef({ tab, week, today, setSearchParams })
    useEffect(() => {
        place.current = { tab, week, today, setSearchParams }
    })
    const setWeek = useCallback((monday: string) => {
        const now = place.current
        if (monday !== now.week) now.setSearchParams(nutritionParams({ tab: now.tab, week: monday }, now.today), { replace: true })
    }, [])

    // A meal handed over from another tab, opened once Meals shows. Meals
    // offers a way back there until you move tabs yourself.
    const [openMealId, setOpenMealId] = useState<string | null>(null)
    const [openPortions, setOpenPortions] = useState<number | undefined>()
    const [backTo, setBackTo] = useState<NutritionTab | null>(null)
    const clearOpenMeal = useCallback(() => setOpenMealId(null), [])
    const goTo = (t: NutritionTab, back: NutritionTab | null = null) => {
        setBackTo(back)
        if (t !== tab) setSearchParams(nutritionParams({ tab: t, week }, today))
        window.scrollTo(0, 0)
    }
    /** `portions`: what the recipe's counter starts at (the Shopping list's count). */
    const openMeal = (id: string, from: NutritionTab | null = null, portions?: number) => {
        setOpenMealId(id)
        setOpenPortions(portions)
        goTo('meals', from)
    }

    // The days the week's cooking is split across: shopping and Cook both go by them.
    const [cookDays, setCookDays] = useState(loadCookDays)
    const changeCookDays = (days: number[]) => {
        setCookDays(days)
        saveCookDays(days)
    }

    const [meals, setMeals] = useState<Meal[]>([])
    const [loading, setLoading] = useState(true)
    const reloadMeals = useCallback(() => listMeals().then(setMeals), [])
    useEffect(() => {
        reloadMeals().finally(() => setLoading(false))
    }, [reloadMeals])

    return (
        <ModuleLayout
            asideLabel="Meals"
            sectionsLabel="Nutrition"
            sections={NUTRITION_TABS.map((t) => ({ label: LABELS[t], short: SHORT[t], icon: ICONS[t], active: t === tab, onClick: () => goTo(t) }))}
        >
            {(tab === 'planner' || tab === 'shopping' || tab === 'cook') && (
                <>
                    <WeekBar week={week} onWeek={setWeek} />
                    <CookDaysBar days={cookDays} onChange={changeCookDays} />
                </>
            )}
            <main className="px-5 pb-24 pt-5 sm:px-10 sm:pt-8">
                {loading && tab !== 'plans' ? (
                    <div className="grid place-items-center py-16">
                        <Spinner />
                    </div>
                ) : tab === 'planner' ? (
                    <NutritionPlanner
                        meals={meals}
                        settingsGoals={user?.settings?.macroGoals}
                        onMealsChanged={reloadMeals}
                        onShopping={() => goTo('shopping')}
                        onCook={() => goTo('cook')}
                        onOpenMeal={(id) => openMeal(id)}
                        week={week}
                        onWeek={setWeek}
                    />
                ) : tab === 'shopping' ? (
                    <ShoppingTab
                        meals={meals}
                        week={week}
                        cookDays={cookDays}
                        onPlanner={() => goTo('planner')}
                        onCook={() => goTo('cook')}
                        onOpenMeal={(id, portions) => openMeal(id, 'shopping', portions)}
                    />
                ) : tab === 'cook' ? (
                    <CookTab meals={meals} week={week} cookDays={cookDays} onPlanner={() => goTo('planner')} onOpenMeal={(id) => openMeal(id, 'cook')} />
                ) : tab === 'meals' ? (
                    <MealLibrary
                        meals={meals}
                        onChanged={reloadMeals}
                        openMealId={openMealId}
                        openPortions={openPortions}
                        onOpened={clearOpenMeal}
                        back={backTo ? { label: backTo === 'cook' ? 'Back to Cook' : 'Back to shopping list', onClick: () => goTo(backTo) } : undefined}
                    />
                ) : (
                    <PhasesTab openPhaseId={openPhaseId} onOpened={clearOpenPhase} />
                )}
            </main>
        </ModuleLayout>
    )
}
