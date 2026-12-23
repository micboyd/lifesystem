import 'express-async-errors' // routes async rejections to the app's error middleware


import DayStatus from './models/DayStatus'
import BudgetSpend from './models/BudgetSpend'
import EventModel from './models/Event'
import { ensureDefaultCalendar } from './lib/calendars'
import { connectDB } from './config/db'
import { startFeedSyncLoop } from './lib/icalSync'
import dotenv from 'dotenv'
import { createApp } from './app'
import { registerGarminCleanup } from './garmin/account'
import path from 'path'
import FitnessPlanEntry from './models/FitnessPlanEntry'
import MealPlanEntry from './models/MealPlanEntry'
import ShoppingList from './models/ShoppingList'
import { legacyWeek } from './controllers/shoppingController'

dotenv.config({ path: path.resolve(process.cwd(), '../.env') })

// Fail fast at boot if required secrets are missing, rather than 500ing on
// the first request that needs them.
const REQUIRED_ENV = ['MONGO_URI', 'JWT_SECRET'] as const
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key])
if (missingEnv.length > 0) {
    console.error(`Missing required environment variables: ${missingEnv.join(', ')}`)
    process.exit(1)
}

// The Claude connector (OAuth at /authorize, /token) needs these; /mcp still
// works with personal access tokens without them.
if (!process.env.OAUTH_SECRET || process.env.OAUTH_SECRET.length < 32)
    console.warn('OAUTH_SECRET is unset or shorter than 32 characters: OAuth for the Claude connector is off.')
if (!process.env.PUBLIC_BASE_URL)
    console.warn('PUBLIC_BASE_URL is unset: OAuth metadata will use the request host.')

// Planner entries deleted anywhere also come off the Garmin calendar.
registerGarminCleanup()

const PORT = process.env.PORT ?? 5000

connectDB()
    .then(async () => {
        // One-time migration: drop the old unique { user, date } index from DayStatus
        // (replaced by startDate/endDate in the new schema).
        try {
            await DayStatus.collection.dropIndex('user_1_date_1')
            console.log('DayStatus: dropped stale date index')
        } catch {
            // Index already gone — nothing to do.
        }

        // One-time migration: the daily-spend log moved from one amount per
        // row/day to many transactions, so the old UNIQUE { user, row, date }
        // index must go — otherwise a second transaction on the same day fails.
        try {
            await BudgetSpend.collection.dropIndex('user_1_row_1_date_1')
            console.log('BudgetSpend: dropped stale unique index')
        } catch {
            // Already dropped or never existed.
        }

        // One-time migration: the starlingFeedItemUid unique index was `sparse`,
        // which still enforces uniqueness on documents where the field is explicitly
        // null (only truly-absent fields are skipped) — so moving or manually
        // logging a second spend collided with the first as soon as one existed.
        // Dropping it lets Mongoose recreate it as a partial index (defined on the
        // schema), which correctly excludes null/absent values entirely.
        try {
            await BudgetSpend.collection.dropIndex('user_1_starlingFeedItemUid_1')
            console.log('BudgetSpend: dropped stale sparse starlingFeedItemUid index')
        } catch {
            // Already dropped or never existed.
        }

        // One-time migration: shopping lists went from one per user to one per
        // week. The old unique { user } index must go, and a list from before
        // takes the week it was made for.
        try {
            await ShoppingList.collection.dropIndex('user_1')
            console.log('ShoppingList: dropped one-list-per-user index')
        } catch {
            // Already dropped or never existed.
        }
        try {
            const legacy = await ShoppingList.find({ $or: [{ week: { $exists: false } }, { week: null }] })
            for (const list of legacy) {
                await ShoppingList.updateOne({ _id: list._id }, { $set: { week: legacyWeek(list), touched: true } })
            }
            // Lists from before `touched` that already hold something were made by hand.
            await ShoppingList.updateMany(
                { touched: { $exists: false }, $or: [{ 'groups.0': { $exists: true } }, { 'ticked.0': { $exists: true } }] },
                { $set: { touched: true } }
            )
            await ShoppingList.syncIndexes()
        } catch (err) {
            console.error('ShoppingList: week migration failed', err)
        }

        // One-time migration: the planner gained morning/afternoon/evening slots.
        // Plan entries predating that have no `part`; drop them all into the
        // morning slot so they still show up under the new day layout.
        try {
            const { modifiedCount } = await FitnessPlanEntry.updateMany(
                { part: { $exists: false } },
                { $set: { part: 'morning' } }
            )
            if (modifiedCount > 0)
                console.log(
                    `FitnessPlanEntry: assigned ${modifiedCount} entr(ies) to the morning slot`
                )
        } catch (err) {
            console.error('FitnessPlanEntry part migration failed:', err)
        }

        // One-time migration: meal plan entries gained an eaten/skipped status.
        // Anything planned before that has no `status` at all, and the planner
        // keys its tick control off the value — so backfill rather than rely on
        // the schema default only applying on hydrate.
        try {
            const { modifiedCount } = await MealPlanEntry.updateMany(
                { status: { $exists: false } },
                { $set: { status: 'planned' } }
            )
            if (modifiedCount > 0)
                console.log(`MealPlanEntry: marked ${modifiedCount} entr(ies) as planned`)
        } catch (err) {
            console.error('MealPlanEntry status backfill failed:', err)
        }

        // One-time migration: events predate calendars. Every event now belongs
        // to exactly one, and slot-conflict checks match on it, so anything left
        // unassigned would sit outside the exclusivity rule entirely.
        try {
            const userIds = await EventModel.distinct('user', { calendar: { $exists: false } })
            for (const userId of userIds) {
                const fallback = await ensureDefaultCalendar(userId)
                const { modifiedCount } = await EventModel.updateMany(
                    { user: userId, calendar: { $exists: false } },
                    { $set: { calendar: fallback._id } }
                )
                console.log(
                    `Event: assigned ${modifiedCount} event(s) to the "${fallback.name}" calendar`
                )
            }
        } catch (err) {
            console.error('Event calendar backfill failed:', err)
        }

        createApp().listen(PORT, () => console.log(`Server running on port ${PORT}`))

        // Google meetings stay fresh even when Timebox isn't opened.
        startFeedSyncLoop()
    })
    .catch((err) => {
        console.error('Failed to connect to the database:', err)
        process.exit(1)
    })
