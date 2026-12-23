import api from './api'
import type { ApiResponse, ShoppingList } from '../types'

/**
 * The nutrition shopping lists — one a week, named by the week's Monday
 * (YYYY-MM-DD). Every change answers with that week's whole list.
 */

async function list(req: Promise<{ data: ApiResponse<ShoppingList> }>): Promise<ShoppingList> {
    return (await req).data.data
}

const at = (week: string) => ({ params: { week } })

export const getShopping = (week: string) => list(api.get('/shopping', at(week)))

/** Adds it — or `count` more servings of it (a tray's boxes, shopping by batch) if it's already on. */
export const addToShopping = (week: string, kind: 'meal', id: string, count = 1) =>
    list(api.post('/shopping/add', { kind, id, count }, at(week)))

export const addShoppingItem = (week: string, name: string) => list(api.post('/shopping/items', { name }, at(week)))

/** How many of it — boxes, for a tray meal. */
export const setShoppingCount = (week: string, id: string, count: number) =>
    list(api.patch(`/shopping/groups/${id}`, { count }, at(week)))

export const deleteShoppingGroup = (week: string, id: string) => list(api.delete(`/shopping/groups/${id}`, at(week)))

export type LineState = 'basket' | 'have' | 'none'

/** A line into the basket, marked as already had, or back to buy. */
export const markShoppingLine = (week: string, name: string, state: LineState) =>
    list(api.post('/shopping/tick', { name, state }, at(week)))

export const clearShopping = (week: string, onlyDone: boolean) => list(api.post('/shopping/clear', { onlyDone }, at(week)))

/**
 * The week's meals become exactly `meals` (counted, for the days from–to);
 * typed-in things stay. A meal that's new or needs more comes out of the basket.
 */
export const setShoppingPrep = (week: string, from: string, to: string, meals: { id: string; count: number }[]) =>
    list(api.put('/shopping/prep', { from, to, extras: [], meals }, at(week)))
