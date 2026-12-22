import mongoose, { type ClientSession } from 'mongoose'

/**
 * Run `fn` in one MongoDB transaction: every write it makes with `session`
 * lands together or not at all. Needs a replica set (Atlas in production;
 * tests and `dev:memory` run an in-memory one). The driver may retry `fn` on
 * a transient error, so it must only write through the session.
 */
export async function inTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await mongoose.startSession()
    try {
        let out: T | undefined
        await session.withTransaction(async () => {
            out = await fn(session)
        })
        return out as T
    } finally {
        await session.endSession()
    }
}

// Writes inside `mongoose.connection.transaction(fn)` join it without being
// handed the session (used to wrap code that predates transactions, such as
// the fitness library import). Only that call opts in, so nothing else changes.
mongoose.set('transactionAsyncLocalStorage', true)

/** Like inTransaction, but every Mongoose write inside `fn` joins the transaction. */
export async function inAmbientTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    return mongoose.connection.transaction(fn)
}
