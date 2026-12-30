import api from './api'
import type { ApiResponse, ConditioningSession } from '../types'

/** A generated route saved against a conditioning session. */
export type StartPref = 'any' | 'uphill' | 'downhill'
export type RouteKind = 'loop' | 'outback' | 'oneway'

export const ROUTE_KIND_LABEL: Record<RouteKind, string> = {
    loop: 'Loop',
    outback: 'Out and back',
    oneway: 'One way',
}

export interface RunRoute {
    _id: string
    session: string
    /** `oneway` only for routes you plotted yourself. */
    kind: RouteKind
    /** [lng, lat, ele] */
    coords: number[][]
    targetM: number
    distanceM: number
    ascentM: number
    descentM: number
    startPref?: StartPref
    /** Net climb (+) or drop (−) over the opening stretch, in metres. */
    openingM?: number
    seed: number
    points: number
    /** No candidate was within tolerance; this was the closest. */
    offTarget: boolean
    /** Planned entries this is the chosen route for. */
    chosenFor: string[]
    reported: boolean
    /** Drawn by hand on the map rather than generated. */
    plotted?: boolean
    /** The session's own route, from "Plot a run": used wherever no other is chosen. */
    attached?: boolean
    createdAt: string
}

export interface RouteUsage {
    used: number
    limit: number
}

export interface RouteSettings {
    home: { lat: number; lng: number } | null
    usage: RouteUsage
    cooldownMs: number
}

export type RouteStart = 'home' | { lat: number; lng: number }

/** Why a press didn't give a route — the code picks the message and retry. */
export interface RouteFailure {
    code:
        | 'quota'
        | 'down'
        | 'no_route'
        | 'no_new'
        | 'no_start'
        | 'cooldown'
        | 'config'
        | 'location_denied'
        | 'unknown'
    message: string
    retryInMs?: number
}

export function routeFailure(err: unknown): RouteFailure {
    const res = (err as { response?: { status?: number; data?: Partial<RouteFailure> } })?.response
    if (!res) return { code: 'down', message: 'Could not reach the server. Check your connection.' }
    return {
        code: (res.data?.code as RouteFailure['code']) ?? 'unknown',
        message: res.data?.message ?? 'Something went wrong.',
        retryInMs: res.data?.retryInMs,
    }
}

export async function getRouteSettings(): Promise<RouteSettings> {
    const res = await api.get<ApiResponse<RouteSettings>>('/routes/settings')
    return res.data.data
}

export async function setHome(home: { lat: number; lng: number } | null): Promise<void> {
    await api.put('/routes/settings/home', { home })
}

export async function listRoutes(session: string): Promise<RunRoute[]> {
    const res = await api.get<ApiResponse<RunRoute[]>>('/routes', { params: { session } })
    return res.data.data
}

export async function generateRoute(body: {
    session: string
    targetM: number
    kind: 'loop' | 'outback'
    startPref: StartPref
    start: RouteStart
}): Promise<{ route: RunRoute; diffM: number; usage: RouteUsage }> {
    const res = await api.post<ApiResponse<RunRoute> & { diffM: number; usage: RouteUsage }>(
        '/routes/generate',
        body
    )
    return { route: res.data.data, diffM: res.data.diffM, usage: res.data.usage }
}

export async function chooseRoute(id: string, entry: string): Promise<RunRoute> {
    const res = await api.put<ApiResponse<RunRoute>>(`/routes/${id}/choose`, { entry })
    return res.data.data
}

export async function unchooseRoute(id: string, entry: string): Promise<RunRoute> {
    const res = await api.put<ApiResponse<RunRoute>>(`/routes/${id}/unchoose`, { entry })
    return res.data.data
}

export async function reportRoute(id: string): Promise<RunRoute> {
    const res = await api.post<ApiResponse<RunRoute>>(`/routes/${id}/report`)
    return res.data.data
}

export async function deleteRoute(id: string): Promise<void> {
    await api.delete(`/routes/${id}`)
}

/** Most points you can tap when plotting your own route. */
export const MAX_PLOT_POINTS = 40

/** How a plotted route ends: back to the start a new way, the same way back, or at the last point. */
export type PlotFinish = 'start' | 'back' | 'here'

export interface PlotPreview {
    coords: number[][]
    kind: RouteKind
    distanceM: number
    ascentM: number
    descentM: number
}

/** The tapped points joined along walkable paths. Costs one routing call; saves nothing. */
export async function plotRoute(
    points: { lat: number; lng: number }[],
    finish: PlotFinish,
    signal?: AbortSignal
): Promise<{ route: PlotPreview; usage: RouteUsage }> {
    const res = await api.post<ApiResponse<PlotPreview> & { usage: RouteUsage }>(
        '/routes/plot',
        { points, finish },
        { signal }
    )
    return { route: res.data.data, usage: res.data.usage }
}

export async function savePlottedRoute(body: {
    session: string
    targetM: number | null
    kind: RouteKind
    coords: number[][]
}): Promise<RunRoute> {
    const res = await api.post<ApiResponse<RunRoute>>('/routes/plotted', body)
    return res.data.data
}

/** "Plot a run": a new one-part session with the line as drawn attached. */
export async function createPlottedRun(body: {
    name: string
    /** Minutes. */
    duration: number
    group: string | null
    kind: RouteKind
    coords: number[][]
}): Promise<ConditioningSession> {
    const res = await api.post<ApiResponse<ConditioningSession>>('/routes/run', body)
    return res.data.data
}
