import { describe, expect, it } from 'vitest'
import type { RunRoute } from '../services/routes'
import { sessionDistance } from './routeDistance'
import {
    addLap,
    addPoint,
    canLap,
    EMPTY_PLOT,
    movePoint,
    runPoints,
    undoPlot,
    lineLength, plottedKind, plottedKm, plottedLine, routeInUse, runMinutes } from './plotRun'

const a = { lat: 51.5, lng: -0.1 }
const b = { lat: 51.509, lng: -0.1 }
const c = { lat: 51.509, lng: -0.085 }

describe('plotting by hand', () => {
    it('joins the points exactly as tapped, adding nothing', () => {
        expect(plottedLine([a, b, c])).toEqual([
            [-0.1, 51.5],
            [-0.1, 51.509],
            [-0.085, 51.509],
        ])
        expect(lineLength(plottedLine([a, b]))).toBeCloseTo(1000.8, 0)
    })

    it('has no length until there are two points', () => {
        expect(lineLength(plottedLine([]))).toBe(0)
        expect(lineLength(plottedLine([a]))).toBe(0)
    })

    it('is a loop only when plotted back to the start, and never when one way', () => {
        expect(plottedKind([a, b, c], 'manual')).toBe('oneway')
        expect(plottedKind([a, b, c, a], 'manual')).toBe('loop')
        expect(plottedKind([a, b, c, a], 'oneway')).toBe('oneway')
    })
})

describe('laps', () => {
    const plot = (...points: (typeof a)[]) => points.reduce(addPoint, EMPTY_PLOT)
    const metres = (p: typeof EMPTY_PLOT) => lineLength(plottedLine(runPoints(p)))
    const loop = plot(a, b, c, a)

    it('runs the loop once more per press', () => {
        expect(metres(addLap(loop))).toBeCloseTo(2 * metres(loop), 3)
        expect(metres(addLap(addLap(loop)))).toBeCloseTo(3 * metres(loop), 3)
    })

    it('needs a loop back to the start', () => {
        const open = plot(a, b, c)
        expect(canLap(open)).toBe(false)
        expect(addLap(open)).toBe(open)
        expect(canLap(loop)).toBe(true)
    })

    it('carries on from the last lap, and undoes in order', () => {
        const home = addPoint(addLap(loop), b)
        expect(runPoints(home)).toEqual([a, b, c, a, b, c, a, b])
        expect(canLap(home)).toBe(false)
        expect(undoPlot(home)).toEqual(addLap(loop))
        expect(runPoints(undoPlot(undoPlot(home)))).toEqual([a, b, c, a])
        expect(runPoints(undoPlot(undoPlot(undoPlot(home))))).toEqual([a, b, c])
    })

    it('stays closed when the start is moved', () => {
        const to = { lat: 51.501, lng: -0.102 }
        expect(movePoint(addLap(loop), 0, to).points).toEqual([to, b, c, to])
    })
})

it('shows kilometres at any length', () => {
    expect(plottedKm(0)).toBe('0.00 km')
    expect(plottedKm(850)).toBe('0.85 km')
    expect(plottedKm(5230)).toBe('5.23 km')
})

describe('runMinutes', () => {
    it('uses the usual running pace, never 0', () => {
        expect(runMinutes(4000)).toBe(30)
        expect(runMinutes(20)).toBe(1)
    })
})

describe('routeInUse', () => {
    const route = (over: Partial<RunRoute>) => ({ chosenFor: [], reported: false, ...over }) as unknown as RunRoute
    const own = route({ _id: 'own', attached: true })
    const picked = route({ _id: 'picked', chosenFor: ['mon'] })

    it("falls back to the session's own route where none is chosen", () => {
        expect(routeInUse([picked, own], 'mon')?._id).toBe('picked')
        expect(routeInUse([picked, own], 'tue')?._id).toBe('own')
        expect(routeInUse([picked, own])?._id).toBe('own')
        expect(routeInUse([picked], 'tue')).toBeNull()
    })
})

it("reads a plotted run's distance back from its one part", () => {
    const main = [{ name: 'Run', detail: '5.23 km continuous', startMin: 0, endMin: 39 }]
    expect(sessionDistance({ name: 'River', warmUp: [], main, coolDown: [] }).totalM).toBe(5230)
})
