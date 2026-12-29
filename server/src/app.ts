import 'express-async-errors' // async route errors reach the error middleware
import type { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import birthdayRoutes from './routes/birthdayRoutes'
import blockRoutes from './routes/blockRoutes'
import progressPhotoRoutes from './routes/progressPhotoRoutes'
import calendarRoutes from './routes/calendarRoutes'
import icalRoutes from './routes/icalRoutes'
import conditioningRoutes from './routes/conditioningRoutes'
import conditioningLogRoutes from './routes/conditioningLogRoutes'
import daysSinceRoutes from './routes/daysSinceRoutes'
import daysUntilRoutes from './routes/daysUntilRoutes'
import goalRoutes from './routes/goalRoutes'
import fitnessGoalRoutes from './routes/fitnessGoalRoutes'
import dayStatusRoutes from './routes/dayStatusRoutes'
import eventRoutes from './routes/eventRoutes'
import exerciseRoutes from './routes/exerciseRoutes'
import express from 'express'
import financeRoutes from './routes/financeRoutes'
import fitnessPlanRoutes from './routes/fitnessPlanRoutes'
import garminRoutes from './routes/garminRoutes'
import habitRoutes from './routes/habitRoutes'
import mealRoutes from './routes/mealRoutes'
import mealPlanRoutes from './routes/mealPlanRoutes'
import shoppingRoutes from './routes/shoppingRoutes'
import monthNoteRoutes from './routes/monthNoteRoutes'
import noteRoutes from './routes/noteRoutes'
import nutritionPhaseRoutes from './routes/nutritionPhaseRoutes'
import reminderRoutes from './routes/reminderRoutes'
import routeRoutes from './routes/routeRoutes'
import walkRoutes from './routes/walkRoutes'
import savingsTargetRoutes from './routes/savingsTargetRoutes'
import timeboxRoutes from './routes/timeboxRoutes'
import todoRoutes from './routes/todoRoutes'
import accessTokenRoutes from './routes/accessTokenRoutes'
import exportRoutes from './routes/exportRoutes'
import { auditWrites } from './lib/audit'
import restoreRoutes from './routes/restoreRoutes'
import totalsRoutes from './routes/totalsRoutes'
import trainingPlanRoutes from './routes/trainingPlanRoutes'
import userRoutes from './routes/userRoutes'
import weightLogRoutes from './routes/weightLogRoutes'
import dailyEnergyRoutes from './routes/dailyEnergyRoutes'
import workoutRoutes from './routes/workoutRoutes'
import workoutLogRoutes from './routes/workoutLogRoutes'
import fitnessLibraryRoutes from './routes/fitnessLibraryRoutes'
import { oauthRouter } from './oauth/routes'
import { mcpRouter } from './mcp/http'
import type { OAuthStore } from './oauth/store'

/**
 * The Express app: middleware, the REST API, OAuth and /mcp. Building it
 * doesn't connect to Mongo or listen, so tests can run it on any port.
 */
export function createApp(opts: { oauthStore?: OAuthStore } = {}) {
    const app = express()
    // Heroku's router sits in front of the dyno: trust its X-Forwarded-For so req.ip
    // is the caller's address (failed-token rate limiting keys on it).
    app.set('trust proxy', 1)

    const allowedOrigins = [
        'http://localhost:5173',
        'https://mb-lifesystem.netlify.app',
        'https://adminlife.co',
    ]

    // The web client's API: only its own origins. /mcp and the OAuth endpoints
    // set their own (open, credential-free) CORS below.
    app.use('/api', cors({ origin: allowedOrigins, credentials: true }))
    // A pasted training plan is a whole season in one document — the bundled sample
    // is already 78 kB — so the 100 kB default is far too tight for /api/plans/import.
    app.use(express.json({ limit: '5mb' }))

    // Every successful write is logged (handlers with a diff log their own).
    app.use('/api', auditWrites)

    app.use('/api/users', userRoutes)
    app.use('/api/events', eventRoutes)
    app.use('/api/calendars', calendarRoutes)
    app.use('/api/ical', icalRoutes)
    app.use('/api/habits', habitRoutes)
    app.use('/api/day-status', dayStatusRoutes)
    app.use('/api/month-notes', monthNoteRoutes)
    app.use('/api/blocks', blockRoutes)
    app.use('/api/reminders', reminderRoutes)
    app.use('/api/totals', totalsRoutes)
    app.use('/api/finances', financeRoutes)
    app.use('/api/birthdays', birthdayRoutes)
    app.use('/api/days-since', daysSinceRoutes)
    app.use('/api/days-until', daysUntilRoutes)
    app.use('/api/goals', goalRoutes)
    app.use('/api/fitness-goals', fitnessGoalRoutes)
    app.use('/api/conditioning', conditioningRoutes)
    app.use('/api/conditioning-logs', conditioningLogRoutes)
    app.use('/api/exercises', exerciseRoutes)
    app.use('/api/workouts', workoutRoutes)
    app.use('/api/workout-logs', workoutLogRoutes)
    app.use('/api/fitness-library', fitnessLibraryRoutes)
    app.use('/api/weight-logs', weightLogRoutes)
    app.use('/api/progress-photos', progressPhotoRoutes)
    app.use('/api/daily-energy', dailyEnergyRoutes)
    app.use('/api/meals', mealRoutes)
    app.use('/api/meal-plan', mealPlanRoutes)
    app.use('/api/shopping', shoppingRoutes)
    app.use('/api/fitness-plan', fitnessPlanRoutes)
    app.use('/api/garmin', garminRoutes)
    app.use('/api/plans', trainingPlanRoutes)
    app.use('/api/notes', noteRoutes)
    app.use('/api/savings-targets', savingsTargetRoutes)
    app.use('/api/nutrition-phases', nutritionPhaseRoutes)
    app.use('/api/routes', routeRoutes)
    app.use('/api/walks', walkRoutes)
    app.use('/api/timeboxes', timeboxRoutes)
    app.use('/api/todos', todoRoutes)
    app.use('/api/restore', restoreRoutes)
    app.use('/api/tokens', accessTokenRoutes)
    app.use('/api/export', exportRoutes)

    // Remote MCP for Claude: OAuth 2.1 at the root (discovery, register,
    // authorize, token) and the Streamable HTTP endpoint at /mcp.
    app.use(oauthRouter(opts.oauthStore))
    app.use('/mcp', mcpRouter(opts.oauthStore))

    app.get('/api/health', (_req, res) => {
        res.json({ status: 'ok' })
    })

    // Terminal error handler. Thanks to express-async-errors, rejected promises in
    // async route handlers reach here too, so a thrown DB error returns a 500
    // instead of leaving the request hanging.
    //
    // Errors raised before a route runs — body-parser rejecting an oversized or
    // malformed JSON body — carry their own status and a message meant for the
    // caller. Passing those through matters: reporting a 413 as "Something went
    // wrong" sends you hunting through a plan document for a fault that isn't there.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
        console.error(err)
        if (res.headersSent) return
        const e = err as {
            status?: number
            statusCode?: number
            expose?: boolean
            message?: string
            issues?: unknown
        }
        const status = e?.status ?? e?.statusCode
        if (e?.expose === true && typeof status === 'number' && status >= 400 && status < 500) {
            // `issues` carries field-level validation detail (see lib/foodInput).
            res.status(status).json({ message: e.message ?? 'Bad request', issues: e.issues })
            return
        }
        res.status(500).json({ message: 'Something went wrong' })
    })

    return app
}
