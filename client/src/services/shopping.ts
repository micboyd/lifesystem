import api from './api'
import type { ApiResponse, ShoppingGot, ShoppingList } from '../types'

/**
 * What's been ticked and typed in on a week's shopping list, the week by its
 * Monday (YYYY-MM-DD). What its meals need comes from the planner. Every
 * change answers with that week's list.
 */

async function list(req: Promise<{ data: ApiResponse<ShoppingList> }>): Promise<ShoppingList> {
    return (await req).data.data
}

const at = (week: string) => ({ params: { week } })

export const getShopping = (week: string) => list(api.get('/shopping', at(week)))

/** A line sorted (with what the week needs of it just now), or back on the list. */
export const tickShopping = (week: string, got: ShoppingGot, done: boolean) => list(api.post('/shopping/tick', { ...got, done }, at(week)))

export const addShoppingItem = (week: string, name: string) => list(api.post('/shopping/items', { name }, at(week)))

export const deleteShoppingItem = (week: string, id: string) => list(api.delete(`/shopping/items/${id}`, at(week)))
