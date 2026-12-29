import { useEffect, useSyncExternalStore } from 'react'
import type { FitnessLocation, FitnessLocationColor } from '../types'
import * as locationApi from '../services/fitnessLocations'

/** Each colour's name and fill. All are dark enough for a white letter on top. */
export const LOCATION_TONE: Record<FitnessLocationColor, { name: string; hex: string }> = {
    blue: { name: 'Blue', hex: '#2f6db5' },
    green: { name: 'Green', hex: '#3f7d5a' },
    rust: { name: 'Orange', hex: '#b4531f' },
    purple: { name: 'Purple', hex: '#6f57a0' },
    teal: { name: 'Teal', hex: '#1f7a80' },
    red: { name: 'Red', hex: '#b03a48' },
    gold: { name: 'Gold', hex: '#866412' },
    grey: { name: 'Grey', hex: '#5f6368' },
}

// One shared list for the settings and the planner, fetched once.
let locations: FitnessLocation[] = []
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function set(next: FitnessLocation[]) {
    locations = next
    listeners.forEach((l) => l())
}

function load() {
    loading ??= locationApi
        .listLocations()
        .then(set)
        .catch(() => {
            loading = null
        })
}

function subscribe(l: () => void) {
    listeners.add(l)
    return () => listeners.delete(l)
}

/** Where the user trains, kept in step wherever it's shown. */
export function useFitnessLocations(): FitnessLocation[] {
    useEffect(load, [])
    return useSyncExternalStore(subscribe, () => locations)
}

/** The location a planner item points at, if it still exists. */
export function findLocation(list: FitnessLocation[], id: string | null | undefined) {
    return id ? list.find((l) => l._id === id) : undefined
}

export async function addLocation(name: string, color: FitnessLocationColor) {
    const added = await locationApi.createLocation({ name, color })
    set([...locations, added])
}

export async function saveLocation(id: string, fields: Partial<Pick<FitnessLocation, 'name' | 'color'>>) {
    const saved = await locationApi.updateLocation(id, fields)
    set(locations.map((l) => (l._id === id ? saved : l)))
}

export async function removeLocation(id: string) {
    await locationApi.deleteLocation(id)
    set(locations.filter((l) => l._id !== id))
}

const LAST_KEY = 'fitness.lastLocation'

/** The location to start a new item on: the last one picked here, else the first. */
export function startingLocation(list: FitnessLocation[]): string | null {
    return (findLocation(list, localStorage.getItem(LAST_KEY)) ?? list[0])?._id ?? null
}

export function rememberLocation(id: string) {
    localStorage.setItem(LAST_KEY, id)
}
