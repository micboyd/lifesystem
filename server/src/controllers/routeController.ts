import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import ConditioningSession from '../models/ConditioningSession'
import FitnessPlanEntry from '../models/FitnessPlanEntry'
import RunRoute, { ROUTE_KINDS, type RunRouteKind } from '../models/RunRoute'
import RouteMemory, { type IRouteMemory } from '../models/RouteMemory'
import { RouteError, roundTrip, oneWay, through } from '../lib/openroute'
import { generateRoute, MAX_CANDIDATES } from '../lib/routeGenerate'
import {
    elevationStats,
    haversine,
    openingClimb,
    pathLength,
    readPoint,
    routeCells,
    type Coord,
    type LatLng,
} from '../lib/routeGeo'
import { historyToPrune, START_PREFS, type StartPref } from '../lib/routeSelect'
import { readGroup } from './conditioningGroupController'
import { dailyLimit, recordCalls, usage, usedToday } from '../lib/routeUsage'

/** Unchosen routes kept per session; chosen ones are always kept. */
const HISTORY = 12
export const COOLDOWN_MS = 8_000
export const MIN_TARGET_M = 400
export const MAX_TARGET_M = 42_200
/** Reported routes count against candidates starting within this distance. */
export const BAD_RADIUS_M = 3_000
const MAX_SEEN = 80
const MAX_KEYS = 2_000

export const ERROR_STATUS: Record<RouteError['code'], number> = {
    quota: 429,
    down: 503,
    no_route: 422,
    config: 503,
}

export async function memoryFor(userId: string): Promise<IRouteMemory> {
    const found = await RouteMemory.findOne({ user: userId })
    return found ?? RouteMemory.create({ user: userId })
}

export async function getSettings(req: AuthRequest, res: Response) {
    const mem = await memoryFor(req.userId!)
    res.json({
        message: 'OK',
        data: { home: mem.home, usage: await usage(), cooldownMs: COOLDOWN_MS },
    })
}

export async function setHome(req: AuthRequest, res: Response) {
    const home = req.body.home === null ? null : readPoint(req.body.home)
    if (req.body.home !== null && !home) {
        res.status(400).json({ message: 'home must be { lat, lng } or null' })
        return
    }
    const mem = await memoryFor(req.userId!)
    mem.home = home
    await mem.save()
    res.json({ message: 'Saved', data: { home: mem.home } })
}

/** Routes saved for a session, newest first. */
export async function listRoutes(req: AuthRequest, res: Response) {
    const session = String(req.query.session ?? '')
    if (!Types.ObjectId.isValid(session)) {
        res.status(400).json({ message: 'session is required' })
        return
    }
    const routes = await RunRoute.find({ user: req.userId, session }).sort({ createdAt: -1 })
    res.json({ message: 'OK', data: routes })
}

export async function generate(req: AuthRequest, res: Response) {
    const userId = req.userId!
    const sessionId = String(req.body.session ?? '')
    const targetM = Number(req.body.targetM)
    const kind: 'loop' | 'outback' = req.body.kind === 'outback' ? 'outback' : 'loop'
    const startPref: StartPref = START_PREFS.includes(req.body.startPref)
        ? req.body.startPref
        : 'any'

    if (
        !Types.ObjectId.isValid(sessionId) ||
        !(await ConditioningSession.exists({ _id: sessionId, user: userId }))
    ) {
        res.status(404).json({ message: 'Session not found' })
        return
    }
    if (!Number.isFinite(targetM) || targetM < MIN_TARGET_M || targetM > MAX_TARGET_M) {
        res.status(400).json({
            message: `Distance must be between ${MIN_TARGET_M / 1000} and ${MAX_TARGET_M / 1000} km.`,
        })
        return
    }

    const mem = await memoryFor(userId)
    const start = req.body.start === 'home' ? mem.home : readPoint(req.body.start)
    if (!start) {
        res.status(400).json({
            code: 'no_start',
            message:
                req.body.start === 'home' ? 'No home location saved yet.' : 'Pick a start point.',
        })
        return
    }

    // A repeated tap shouldn't burn five calls each time.
    const sinceLast = mem.lastPressAt ? Date.now() - mem.lastPressAt.getTime() : Infinity
    if (sinceLast < COOLDOWN_MS) {
        res.status(429).json({
            code: 'cooldown',
            message: 'Just a moment before generating again.',
            retryInMs: COOLDOWN_MS - sinceLast,
        })
        return
    }
    if ((await usedToday()) + MAX_CANDIDATES > dailyLimit()) {
        res.status(429).json({
            code: 'quota',
            message: "Today's route quota is used up. It resets at midnight (UTC).",
            usage: await usage(),
        })
        return
    }
    mem.lastPressAt = new Date()
    await mem.save()

    let memSession = mem.sessions.find((s) => String(s.session) === sessionId)
    if (!memSession) {
        mem.sessions.push({ session: new Types.ObjectId(sessionId), keys: [], seen: [] })
        memSession = mem.sessions[mem.sessions.length - 1]
    }
    const bad = mem.bad.filter((b) => haversine(b, start) <= BAD_RADIUS_M).map((b) => b.cells)

    let result
    try {
        result = await generateRoute({
            start,
            targetM,
            kind,
            startPref,
            used: new Set(memSession.keys),
            seen: memSession.seen,
            bad,
            client: { roundTrip, oneWay },
        })
    } catch (err) {
        if (!(err instanceof RouteError)) throw err
        // Failed calls still count against the quota; count the most a press can make.
        if (err.code !== 'config') await recordCalls(MAX_CANDIDATES)
        res.status(ERROR_STATUS[err.code]).json({
            code: err.code,
            message: err.message,
            usage: await usage(),
        })
        return
    }
    await recordCalls(result.calls)

    memSession.keys = [...memSession.keys, ...result.tried].slice(-MAX_KEYS)
    if (!result.route) {
        await mem.save()
        res.status(422).json({
            code: 'no_new',
            message:
                'Every route found was one you have already seen. Try again, or change the start.',
            usage: await usage(),
        })
        return
    }
    memSession.seen = [...memSession.seen, result.route.cells].slice(-MAX_SEEN)
    await mem.save()

    const route = await RunRoute.create({
        user: userId,
        session: sessionId,
        kind,
        coords: result.route.coords,
        targetM: Math.round(targetM),
        distanceM: result.route.distanceM,
        ascentM: result.route.ascentM,
        descentM: result.route.descentM,
        startPref,
        openingM: result.route.openingM,
        seed: result.route.seed,
        points: result.route.points,
        offTarget: result.pick.kind === 'closest',
    })

    // Routes you plotted yourself are never trimmed away by generating more.
    const existing = await RunRoute.find(
        { user: userId, session: sessionId, plotted: { $ne: true } },
        { chosenFor: 1, createdAt: 1 }
    )
    const prune = historyToPrune(
        existing.map((r) => ({
            id: String(r._id),
            chosen: r.chosenFor.length > 0,
            createdAt: r.createdAt,
        })),
        HISTORY
    )
    if (prune.length)
        await RunRoute.deleteMany({ _id: { $in: prune }, user: userId, chosenFor: { $size: 0 } })

    res.status(201).json({
        message: 'Created',
        data: route,
        diffM: result.route.distanceM - Math.round(targetM),
        usage: await usage(),
    })
}

/** Points you can tap when plotting your own route (openrouteservice takes 50 at most). */
export const MAX_PLOT_POINTS = 40
const MAX_COORDS = 20_000

export type PlotFinish = 'start' | 'back' | 'here'
const PLOT_FINISHES: PlotFinish[] = ['start', 'back', 'here']

function readPlotPoints(raw: unknown): LatLng[] | null {
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_PLOT_POINTS) return null
    const pts = raw.map(readPoint)
    return pts.every((p): p is LatLng => p !== null) ? pts : null
}

/**
 * Plotting your own route: the points you tapped, joined along walkable paths.
 * `finish` is back to the start along a new way, the same way back, or where the
 * last point is. One routing call; nothing is saved.
 */
export async function plotPreview(req: AuthRequest, res: Response) {
    const points = readPlotPoints(req.body.points)
    if (!points) {
        res.status(400).json({ message: `Plot between 2 and ${MAX_PLOT_POINTS} points.` })
        return
    }
    const finish: PlotFinish = PLOT_FINISHES.includes(req.body.finish) ? req.body.finish : 'start'
    if ((await usedToday()) + 1 > dailyLimit()) {
        res.status(429).json({
            code: 'quota',
            message: "Today's route quota is used up. It resets at midnight (UTC).",
            usage: await usage(),
        })
        return
    }
    try {
        const raw = await through(finish === 'start' ? [...points, points[0]] : points)
        await recordCalls(1)
        let coords = raw.coords as Coord[]
        // The same way back: the outward line, then it again in reverse.
        if (finish === 'back') coords = [...coords, ...coords.slice(0, -1).reverse()]
        const measured = elevationStats(coords)
        res.json({
            message: 'OK',
            data: {
                coords,
                kind: finish === 'start' ? 'loop' : finish === 'back' ? 'outback' : 'oneway',
                // Measured along the line, as savePlotted does, so the saved route reads the same.
                distanceM: Math.round(pathLength(coords)),
                ascentM: Math.round(measured.ascent),
                descentM: Math.round(measured.descent),
            },
            usage: await usage(),
        })
    } catch (err) {
        if (!(err instanceof RouteError)) throw err
        if (err.code !== 'config') await recordCalls(1)
        const message =
            err.code === 'no_route'
                ? 'No walkable path joins these points. Try moving the last one onto a street or path.'
                : err.message
        res.status(ERROR_STATUS[err.code]).json({ code: err.code, message, usage: await usage() })
    }
}

function readCoords(raw: unknown): Coord[] | null {
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > MAX_COORDS) return null
    for (const c of raw) {
        if (!Array.isArray(c) || c.length < 2 || c.length > 3) return null
        if (!c.every((n) => typeof n === 'number' && Number.isFinite(n))) return null
        if (Math.abs(c[0]) > 180 || Math.abs(c[1]) > 90) return null
    }
    return raw as Coord[]
}

/** Save a plotted route (the line from plotPreview) against a session, like a generated one. */
export async function savePlotted(req: AuthRequest, res: Response) {
    const userId = req.userId!
    const sessionId = String(req.body.session ?? '')
    if (
        !Types.ObjectId.isValid(sessionId) ||
        !(await ConditioningSession.exists({ _id: sessionId, user: userId }))
    ) {
        res.status(404).json({ message: 'Session not found' })
        return
    }
    const coords = readCoords(req.body.coords)
    if (!coords) {
        res.status(400).json({ message: 'The route line is missing or malformed.' })
        return
    }
    const kind: RunRouteKind = ROUTE_KINDS.includes(req.body.kind) ? req.body.kind : 'oneway'
    const distanceM = Math.round(pathLength(coords))
    const asked = Number(req.body.targetM)
    // 0: plotted with no distance in mind, so there's nothing to compare against.
    const targetM = Number.isFinite(asked) && asked > 0 ? Math.round(asked) : 0
    const measured = elevationStats(coords)
    const route = await RunRoute.create({
        user: userId,
        session: sessionId,
        kind,
        coords,
        targetM,
        distanceM,
        ascentM: Math.round(measured.ascent),
        descentM: Math.round(measured.descent),
        startPref: 'any',
        openingM: openingClimb(coords, distanceM),
        seed: 0,
        points: 0,
        offTarget: false,
        plotted: true,
    })
    res.status(201).json({ message: 'Created', data: route })
}

/** Shortest run worth saving, and the longest line drawn by hand. */
const MIN_RUN_M = 50
const MAX_RUN_M = 200_000

/**
 * "Plot a run" in the conditioning library: a new session with one part, the run,
 * and the line drawn on the map attached to it. The line is kept exactly as drawn —
 * no routing, so no quota — and has no elevation.
 */
export async function createPlottedRun(req: AuthRequest, res: Response) {
    const userId = req.userId!
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : ''
    if (!name) {
        res.status(400).json({ message: 'name is required' })
        return
    }
    const minutes = Math.round(Number(req.body.duration))
    if (!Number.isFinite(minutes) || minutes < 1) {
        res.status(400).json({ message: 'duration must be at least 1 minute' })
        return
    }
    const coords = readCoords(req.body.coords)
    if (!coords) {
        res.status(400).json({ message: 'The route line is missing or malformed.' })
        return
    }
    const distanceM = Math.round(pathLength(coords))
    if (distanceM < MIN_RUN_M || distanceM > MAX_RUN_M) {
        res.status(400).json({
            message: `A run has to be between ${MIN_RUN_M} m and ${MAX_RUN_M / 1000} km.`,
        })
        return
    }
    const kind: RunRouteKind = ROUTE_KINDS.includes(req.body.kind) ? req.body.kind : 'oneway'
    const group = (await readGroup(userId, req.body.group)) ?? null
    const last = await ConditioningSession.findOne({ user: userId }).sort({ order: -1 })

    // The route goes in first: if the session then fails, nothing half-made shows in the library.
    const sessionId = new Types.ObjectId()
    await RunRoute.create({
        user: userId,
        session: sessionId,
        kind,
        coords,
        targetM: 0,
        distanceM,
        seed: 0,
        points: 0,
        plotted: true,
        attached: true,
    })
    const session = await ConditioningSession.create({
        _id: sessionId,
        user: userId,
        name,
        duration: minutes,
        category: 'Cardio',
        group,
        // Worded the way the watch and the route sizing read a distance from a part.
        main: [
            {
                name: 'Run',
                detail: `${(distanceM / 1000).toFixed(2)} km continuous`,
                startMin: 0,
                endMin: minutes,
            },
        ],
        order: last ? last.order + 1 : 0,
    })
    res.status(201).json({ message: 'Created', data: session })
}

/** Make a route the chosen one for a planned entry (and no other route). */
export async function choose(req: AuthRequest, res: Response) {
    const entryId = String(req.body.entry ?? '')
    if (
        !Types.ObjectId.isValid(entryId) ||
        !(await FitnessPlanEntry.exists({ _id: entryId, user: req.userId }))
    ) {
        res.status(404).json({ message: 'Planned item not found' })
        return
    }
    const route = await RunRoute.findOne({ _id: req.params.id, user: req.userId })
    if (!route) {
        res.status(404).json({ message: 'Route not found' })
        return
    }
    await RunRoute.updateMany(
        { user: req.userId, chosenFor: entryId },
        { $pull: { chosenFor: entryId } }
    )
    await RunRoute.updateOne({ _id: route._id }, { $addToSet: { chosenFor: entryId } })
    res.json({ message: 'Saved', data: await RunRoute.findById(route._id) })
}

export async function unchoose(req: AuthRequest, res: Response) {
    const entryId = String(req.body.entry ?? '')
    const route = await RunRoute.findOneAndUpdate(
        { _id: req.params.id, user: req.userId },
        { $pull: { chosenFor: entryId } },
        { new: true }
    )
    if (!route) {
        res.status(404).json({ message: 'Route not found' })
        return
    }
    res.json({ message: 'Saved', data: route })
}

/** Report a route as bad: it's flagged, unchosen, and nothing like it is offered near there again. */
export async function report(req: AuthRequest, res: Response) {
    const route = await RunRoute.findOne({ _id: req.params.id, user: req.userId })
    if (!route) {
        res.status(404).json({ message: 'Route not found' })
        return
    }
    const [lng, lat] = route.coords[0]
    const mem = await memoryFor(req.userId!)
    mem.bad.push({ lat, lng, cells: routeCells(route.coords as Coord[]) })
    await mem.save()
    route.reported = true
    route.chosenFor = []
    await route.save()
    res.json({ message: 'Reported', data: route })
}

export async function deleteRoute(req: AuthRequest, res: Response) {
    const route = await RunRoute.findOneAndDelete({ _id: req.params.id, user: req.userId })
    if (!route) {
        res.status(404).json({ message: 'Route not found' })
        return
    }
    res.json({ message: 'Deleted', data: null })
}
