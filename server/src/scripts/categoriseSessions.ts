import path from 'path'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import { connectDB } from '../config/db'
import User from '../models/User'
import ConditioningGroup, { MAX_CONDITIONING_GROUPS } from '../models/ConditioningGroup'
import ConditioningSession from '../models/ConditioningSession'

dotenv.config({ path: path.resolve(process.cwd(), '../.env') })

/**
 * Gives each conditioning session without a category one, from its name, and
 * adds the Cycling category. Sessions that already have a category are left
 * alone, so it's safe to run again. Only `group` is ever written.
 *
 * DRY RUN by default; set CATEGORISE_CONFIRM=1 to save.
 * CATEGORISE_EMAIL  whose library (defaults to the seeded user).
 */
const email = process.env.CATEGORISE_EMAIL ?? 'michael_boyd@live.co.uk'
const confirm = process.env.CATEGORISE_CONFIRM === '1'

const NEW_CATEGORY = 'Cycling'

/** First match wins. */
const RULES: [RegExp, string][] = [
    [/recovery|sauna/i, 'Recovery'],
    [/hill walk/i, 'Aerobic'],
    [/club training|match day|field sprints/i, 'Rugby'],
    [/cycl|\bbike\b/i, 'Cycling'],
    [/treadmill|outdoor/i, 'Running'],
]

async function main() {
    await connectDB()
    const user = await User.findOne({ email }, { _id: 1 }).lean()
    if (!user) throw new Error('No user found')
    console.log(`Database: ${mongoose.connection.host}/${mongoose.connection.name}`)
    console.log(confirm ? 'MODE: SAVE\n' : 'MODE: DRY RUN\n')

    const groups = await ConditioningGroup.find({ user: user._id }).sort({ order: 1 }).lean()
    const idOf = new Map(groups.map((g) => [g.name.toLowerCase(), g._id]))
    const addNew = !idOf.has(NEW_CATEGORY.toLowerCase())
    if (addNew && groups.length >= MAX_CONDITIONING_GROUPS) throw new Error('No room for another category')

    const sessions = await ConditioningSession.find({ user: user._id }).select('name group').sort({ name: 1 }).lean()
    const open = sessions.filter((s) => !s.group)
    const plan = new Map<string, typeof open>()
    for (const s of open) {
        const to = RULES.find(([re]) => re.test(s.name))?.[1] ?? 'left without one'
        plan.set(to, [...(plan.get(to) ?? []), s])
    }

    console.log(`${sessions.length} sessions, ${open.length} without a category`)
    if (addNew) console.log(`New category: ${NEW_CATEGORY}`)
    for (const [name, list] of plan) {
        console.log(`\n${name} (${list.length})`)
        for (const s of list) console.log(`  ${s.name}`)
    }
    if (!confirm) {
        console.log('\nDRY RUN: nothing was changed.')
        return
    }

    if (addNew) {
        const order = groups.length ? Math.max(...groups.map((g) => g.order)) + 1 : 0
        const g = await ConditioningGroup.create({ user: user._id, name: NEW_CATEGORY, color: 'amber', order })
        idOf.set(NEW_CATEGORY.toLowerCase(), g._id)
    }
    for (const [name, list] of plan) {
        const group = idOf.get(name.toLowerCase())
        if (!group) continue
        const r = await ConditioningSession.updateMany(
            { user: user._id, _id: { $in: list.map((s) => s._id) }, group: null },
            { $set: { group } }
        )
        console.log(`Saved ${name}: ${r.modifiedCount}`)
    }
}

main()
    .catch((err) => {
        console.error('Failed:', err)
        process.exitCode = 1
    })
    .finally(() => mongoose.disconnect())
