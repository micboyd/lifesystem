/**
 * Run the API against a throwaway in-memory MongoDB, seeded with a test user
 * and the sample December finance plan — for trying the MCP connector, the
 * OAuth consent page and the MCP Inspector without touching real data.
 *
 *   npm run dev:memory          (PORT defaults to 5055)
 *
 * Sign in on the consent page with DEV_EMAIL / DEV_PASSWORD (defaults in
 * .env.example). Everything is gone when the process stops.
 */
import { randomBytes } from 'crypto'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { MongoMemoryServer } from 'mongodb-memory-server'
import samplePlan from '../../../docs/imports/finance-plan-2026-12.json'
import User from '../models/User'
import { applyFinance } from '../imports/finance'

async function main() {
    const mongo = await MongoMemoryServer.create()
    process.env.MONGO_URI = mongo.getUri('adminlife-dev')
    process.env.PORT = process.env.PORT ?? '5055'
    process.env.JWT_SECRET = process.env.JWT_SECRET ?? randomBytes(32).toString('hex')
    process.env.OAUTH_SECRET = process.env.OAUTH_SECRET ?? randomBytes(32).toString('hex')
    const email = process.env.DEV_EMAIL ?? 'dev@adminlife.test'
    const password = process.env.DEV_PASSWORD ?? 'adminlife-dev'

    await mongoose.connect(process.env.MONGO_URI)
    const user = await User.create({ name: 'Dev', email, password: await bcrypt.hash(password, 10) })
    await applyFinance({ userId: String(user._id), source: 'web', method: 'SEED', route: 'devMemory' }, samplePlan, { dryRun: false })
    await mongoose.disconnect()
    console.log(`In-memory MongoDB seeded: ${email} with the December 2026 sample plan.`)

    const stop = async () => {
        await mongo.stop()
        process.exit(0)
    }
    process.on('SIGINT', stop)
    process.on('SIGTERM', stop)

    // index.ts loads ../.env, but dotenv never overrides what is set above.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../index')
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
