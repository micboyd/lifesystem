import type { CookStep } from '../../lib/cookPlan'

/**
 * Each meal in a cooking session has its own colour, the same on the overview,
 * the step, its bowl and its oven tile. They're the app's own tints, which all
 * take black text. Jobs for several meals use nutrition's.
 */
const SHARED = 'var(--color-tint-nutrition)'
const TINTS = [
    'var(--color-meal-breakfast)',
    'var(--color-tint-walking)',
    'var(--color-meal-dinner)',
    'var(--color-tint-health)',
    'var(--color-meal-snack)',
    'var(--color-tint-fitness)',
    'var(--color-tint-money)',
]

/** "Tikka chicken (1 of 2)" is still the Tikka chicken. */
const base = (meal: string) => meal.replace(/ \(\d+ of \d+\)$/, '')

/** Colours for a plan's meals: ask with one name, or a step's list of them. */
export function mealColours(steps: CookStep[]): (meals: string | string[]) => string {
    const names = [...new Set(steps.flatMap((s) => s.meals.map(base)))].sort()
    return (meals) => {
        const list = typeof meals === 'string' ? [meals] : meals
        const at = list.length === 1 ? names.indexOf(base(list[0])) : -1
        return at < 0 ? SHARED : TINTS[at % TINTS.length]
    }
}
