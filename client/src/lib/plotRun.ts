import type { RouteKind, RunRoute } from '../services/routes'
import { DEFAULT_RUN_PACE } from './routeDistance'
import { cumulative, haversine, type LatLng, type RouteCoord } from './routeTrack'

/**
 * Drawing a run by hand: straight lines between the points tapped, nothing
 * snapped to a road or path, so the distance is exactly the line on the map.
 */

/** Manual is just the points as tapped; one way also marks the last as the finish. */
export type PlotMode = 'manual' | 'oneway'

/** Ending this close to the start counts as coming back to it. */
const BACK_AT_START_M = 40

/**
 * What's been plotted. Lap runs the first `lapPoints` points `laps` times over;
 * any points after those (running home, say) follow the last lap.
 */
export interface Plot {
    points: LatLng[]
    laps: number
    lapPoints: number
}

export const EMPTY_PLOT: Plot = { points: [], laps: 1, lapPoints: 0 }
export const MAX_LAPS = 50

const samePlace = (a: LatLng, b: LatLng) => haversine(a, b) < 1

/** Add a point. The second click of a double click lands on the same spot, so it's dropped. */
export function addPoint(plot: Plot, p: LatLng): Plot {
    const last = plot.points[plot.points.length - 1]
    return last && samePlace(last, p) ? plot : { ...plot, points: [...plot.points, p] }
}

/** Move a point, and any other plotted on the same spot, so a closed loop stays closed. */
export function movePoint(plot: Plot, index: number, to: LatLng): Plot {
    const from = plot.points[index]
    return { ...plot, points: plot.points.map((p, i) => (i === index || samePlace(p, from) ? to : p)) }
}

/** Lap needs a loop: plotted back to the start, with nothing added after the last lap. */
export function canLap(plot: Plot): boolean {
    return (
        plottedKind(plot.points, 'manual') === 'loop' &&
        (plot.laps === 1 || (plot.points.length === plot.lapPoints && plot.laps < MAX_LAPS))
    )
}

export function addLap(plot: Plot): Plot {
    return canLap(plot) ? { ...plot, laps: plot.laps + 1, lapPoints: plot.points.length } : plot
}

/** Take back the last thing done: a lap if that was it, else a point. */
export function undoPlot(plot: Plot): Plot {
    if (plot.laps > 1 && plot.points.length === plot.lapPoints) return { ...plot, laps: plot.laps - 1 }
    return { ...plot, points: plot.points.slice(0, -1) }
}

/** Every point in running order, laps included. */
export function runPoints({ points, laps, lapPoints }: Plot): LatLng[] {
    if (laps === 1) return points
    const lap = points.slice(0, lapPoints)
    // A lap ending on the start itself shouldn't repeat that point.
    const again = samePlace(lap[0], lap[lap.length - 1]) ? lap.slice(1) : lap
    return [...lap, ...Array.from({ length: laps - 1 }, () => again).flat(), ...points.slice(lapPoints)]
}

export const plottedLine = (points: LatLng[]): RouteCoord[] => points.map((p) => [p.lng, p.lat])

/** What to file the run as: a loop only when it was plotted back to its start. */
export function plottedKind(points: LatLng[], mode: PlotMode): RouteKind {
    if (mode === 'oneway' || points.length < 3) return 'oneway'
    return haversine(points[0], points[points.length - 1]) < BACK_AT_START_M ? 'loop' : 'oneway'
}

export function lineLength(coords: RouteCoord[]): number {
    return coords.length < 2 ? 0 : cumulative(coords)[coords.length - 1]
}

/** Always kilometres, even under one: "0.85 km". */
export const plottedKm = (m: number): string => `${(m / 1000).toFixed(2)} km`

/** Minutes for a run of this length at the app's usual running pace. */
export function runMinutes(distanceM: number): number {
    return Math.max(1, Math.round(((distanceM / 1000) * DEFAULT_RUN_PACE) / 60))
}

/**
 * The route a planned entry uses: the one chosen for it, else the session's own
 * from "Plot a run". Without an entry (a session started from the library) only
 * the session's own counts.
 */
export function routeInUse(routes: RunRoute[], entryId?: string | null): RunRoute | null {
    const usable = routes.filter((r) => !r.reported)
    return (
        (entryId ? usable.find((r) => r.chosenFor.includes(entryId)) : undefined) ??
        usable.find((r) => r.attached) ??
        null
    )
}
