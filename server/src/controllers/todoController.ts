import { Response } from 'express'
import { Types } from 'mongoose'
import { AuthRequest } from '../middleware/auth'
import Todo, { DATE_PATTERN, ITodo } from '../models/Todo'
import { descendantIds, nextOrder, topmostIds, wouldCycle, type TodoNode } from '../lib/todoTree'

function isValidDate(v: unknown): v is string {
    return typeof v === 'string' && DATE_PATTERN.test(v)
}

function isId(v: unknown): v is string {
    return typeof v === 'string' && Types.ObjectId.isValid(v)
}

function idList(v: unknown): string[] {
    return Array.isArray(v) ? v.filter(isId) : []
}

const node = (t: ITodo): TodoNode => ({
    id: String(t._id),
    parent: t.parent ? String(t.parent) : null,
    order: t.order,
})

/** Every item the user has on one day, as tree nodes. */
async function dayNodes(userId: string | undefined, date: string): Promise<TodoNode[]> {
    const items = await Todo.find({ user: userId, date }).select('_id parent order')
    return items.map(node)
}

/** GET /api/todos?from=YYYY-MM-DD&to=YYYY-MM-DD — every item in the range. */
export async function listTodos(req: AuthRequest, res: Response) {
    const { from, to } = req.query
    if (!isValidDate(from) || !isValidDate(to)) {
        res.status(400).json({ message: 'from and to must both be YYYY-MM-DD' })
        return
    }
    const todos = await Todo.find({ user: req.userId, date: { $gte: from, $lte: to } }).sort({
        date: 1,
        order: 1,
        createdAt: 1,
    })
    res.json({ message: 'OK', data: todos })
}

/**
 * GET /api/todos/summary?date=YYYY-MM-DD — the snapshot for the Today page:
 * how much is open and done on the day, the first few open items (starred
 * first), and how many are still open from earlier days.
 */
export async function todoSummary(req: AuthRequest, res: Response) {
    const { date } = req.query
    if (!isValidDate(date)) {
        res.status(400).json({ message: 'date must be YYYY-MM-DD' })
        return
    }
    const [day, overdue] = await Promise.all([
        Todo.find({ user: req.userId, date }).sort({ flagged: -1, order: 1, createdAt: 1 }),
        Todo.countDocuments({ user: req.userId, date: { $lt: date }, done: false }),
    ])
    const open = day.filter((t) => !t.done)
    res.json({
        message: 'OK',
        data: {
            date,
            open: open.length,
            done: day.length - open.length,
            total: day.length,
            overdue,
            top: open
                .filter((t) => !t.parent)
                .slice(0, 3)
                .map((t) => ({ _id: t._id, text: t.text, flagged: t.flagged })),
        },
    })
}

/** GET /api/todos/overdue?before=YYYY-MM-DD — open items left on earlier days. */
export async function listOverdue(req: AuthRequest, res: Response) {
    const { before } = req.query
    if (!isValidDate(before)) {
        res.status(400).json({ message: 'before must be YYYY-MM-DD' })
        return
    }
    const todos = await Todo.find({ user: req.userId, date: { $lt: before }, done: false }).sort({
        date: 1,
        order: 1,
    })
    res.json({ message: 'OK', data: todos })
}

/** POST /api/todos — add an item to a day, optionally under a parent. */
export async function createTodo(req: AuthRequest, res: Response) {
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : ''
    if (!text) {
        res.status(400).json({ message: 'text is required' })
        return
    }
    let date: string | undefined = isValidDate(req.body.date) ? req.body.date : undefined
    let parent: string | null = null

    if (req.body.parent) {
        if (!isId(req.body.parent)) {
            res.status(400).json({ message: 'parent is not a valid id' })
            return
        }
        const p = await Todo.findOne({ _id: req.body.parent, user: req.userId })
        if (!p) {
            res.status(404).json({ message: 'Parent not found' })
            return
        }
        // A child always lives on its parent's day.
        date = p.date
        parent = String(p._id)
    }
    if (!date) {
        res.status(400).json({ message: 'date must be YYYY-MM-DD' })
        return
    }

    const nodes = await dayNodes(req.userId, date)
    const todo = await Todo.create({
        user: req.userId,
        date,
        text,
        notes: typeof req.body.notes === 'string' ? req.body.notes : undefined,
        flagged: req.body.flagged === true,
        parent,
        order: nextOrder(nodes, parent),
    })

    // Adding an open child to a ticked-off parent re-opens the parent.
    if (parent) await reopenAncestors(req.userId, nodes, parent)

    res.status(201).json({ message: 'Created', data: todo })
}

/** Clear `done` on `id` and everything above it. */
async function reopenAncestors(userId: string | undefined, nodes: TodoNode[], id: string) {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const chain: string[] = []
    let cur: string | null = id
    while (cur && !chain.includes(cur)) {
        chain.push(cur)
        cur = byId.get(cur)?.parent ?? null
    }
    await Todo.updateMany(
        { user: userId, _id: { $in: chain }, done: true },
        { $set: { done: false }, $unset: { doneAt: 1 } }
    )
}

/**
 * PUT /api/todos/:id — edit text, notes, star, done or parent. Ticking an item
 * ticks its whole branch; un-ticking re-opens its parents.
 */
export async function updateTodo(req: AuthRequest, res: Response) {
    const todo = await Todo.findOne({ _id: req.params.id, user: req.userId })
    if (!todo) {
        res.status(404).json({ message: 'To-do not found' })
        return
    }
    const nodes = await dayNodes(req.userId, todo.date)
    const id = String(todo._id)

    if (typeof req.body.text === 'string' && req.body.text.trim()) todo.text = req.body.text.trim()
    if (typeof req.body.notes === 'string') todo.notes = req.body.notes.trim() || undefined
    if (typeof req.body.flagged === 'boolean') todo.flagged = req.body.flagged
    if (typeof req.body.order === 'number') todo.order = req.body.order

    if ('parent' in req.body) {
        const parent = req.body.parent
        if (parent === null) {
            if (todo.parent) {
                todo.parent = null
                if (typeof req.body.order !== 'number') todo.order = nextOrder(nodes, null)
            }
        } else if (isId(parent)) {
            const p = nodes.find((n) => n.id === parent)
            if (!p) {
                res.status(400).json({ message: 'Parent must be on the same day' })
                return
            }
            if (wouldCycle(nodes, id, parent)) {
                res.status(400).json({ message: 'An item cannot sit inside itself' })
                return
            }
            if (String(todo.parent ?? '') !== parent) {
                todo.parent = new Types.ObjectId(parent)
                if (typeof req.body.order !== 'number') todo.order = nextOrder(nodes, parent)
            }
        }
    }

    let cascade: 'done' | 'open' | null = null
    if (typeof req.body.done === 'boolean' && req.body.done !== todo.done) {
        todo.done = req.body.done
        todo.doneAt = req.body.done ? new Date() : undefined
        cascade = req.body.done ? 'done' : 'open'
    }

    await todo.save()

    if (cascade === 'done') {
        const branch = descendantIds(nodes, id)
        if (branch.length)
            await Todo.updateMany(
                { user: req.userId, _id: { $in: branch }, done: false },
                { $set: { done: true, doneAt: new Date() } }
            )
    } else if (cascade === 'open' && todo.parent) {
        await reopenAncestors(req.userId, nodes, String(todo.parent))
    }

    res.json({ message: 'Saved', data: todo })
}

/** PUT /api/todos/reorder — `{ ids }`: sets each item's order to its index. */
export async function reorderTodos(req: AuthRequest, res: Response) {
    const ids = idList(req.body.ids)
    await Todo.bulkWrite(
        ids.map((id, i) => ({
            updateOne: { filter: { _id: id, user: req.userId }, update: { $set: { order: i } } },
        }))
    )
    res.json({ message: 'Saved' })
}

/** DELETE /api/todos/:id — removes the item and everything under it. */
export async function deleteTodo(req: AuthRequest, res: Response) {
    const todo = await Todo.findOne({ _id: req.params.id, user: req.userId })
    if (!todo) {
        res.status(404).json({ message: 'To-do not found' })
        return
    }
    const nodes = await dayNodes(req.userId, todo.date)
    const ids = [String(todo._id), ...descendantIds(nodes, String(todo._id))]
    // Read before deleting, so the client can offer to undo — parents first,
    // the order they have to go back in.
    const found = await Todo.find({ user: req.userId, _id: { $in: ids } }).lean()
    const byId = new Map(found.map((t) => [String(t._id), t]))
    const docs = ids.flatMap((id) => byId.get(id) ?? [])
    await Todo.deleteMany({ user: req.userId, _id: { $in: ids } })
    res.json({ message: 'Deleted', data: { ids, docs } })
}

/**
 * Work out the branches named by `ids`: each topmost item with everything under
 * it, grouped by the day it sits on.
 */
async function branchesFor(userId: string | undefined, ids: string[]) {
    const roots = await Todo.find({ user: userId, _id: { $in: ids } })
    const dates = [...new Set(roots.map((r) => r.date))]
    const all = await Todo.find({ user: userId, date: { $in: dates } }).sort({ order: 1 })
    const nodes = all.map(node)
    const top = topmostIds(
        nodes,
        roots.map((r) => String(r._id))
    )
    // Keep the order the caller gave.
    top.sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
    const byId = new Map(all.map((t) => [String(t._id), t]))
    return top.map((rootId) => ({
        root: byId.get(rootId)!,
        branch: descendantIds(nodes, rootId).map((d) => byId.get(d)!),
    }))
}

/**
 * POST /api/todos/move — `{ ids, date, openOnly? }`: moves each item (with its
 * branch) to another day, landing at the end of the list. A child moved on its
 * own becomes a top-level item there. `openOnly` skips ticked-off items, for
 * "move what's left to tomorrow".
 */
export async function moveTodos(req: AuthRequest, res: Response) {
    const ids = idList(req.body.ids)
    const date = req.body.date
    if (!isValidDate(date) || ids.length === 0) {
        res.status(400).json({ message: 'ids and a YYYY-MM-DD date are required' })
        return
    }
    let branches = await branchesFor(req.userId, ids)
    if (req.body.openOnly === true) branches = branches.filter((b) => !b.root.done)
    branches = branches.filter((b) => b.root.date !== date || b.root.parent)

    const target = await dayNodes(req.userId, date)
    let order = nextOrder(target, null)
    const ops = branches.flatMap(({ root, branch }) => {
        const later = date > root.date
        return [
            {
                updateOne: {
                    filter: { _id: root._id, user: req.userId },
                    update: {
                        $set: { date, parent: null, order: order++ },
                        ...(later ? { $inc: { rolled: 1 } } : {}),
                    },
                },
            },
            ...branch.map((c) => ({
                updateOne: { filter: { _id: c._id, user: req.userId }, update: { $set: { date } } },
            })),
        ]
    })
    if (ops.length) await Todo.bulkWrite(ops)
    res.json({ message: 'Moved', data: { moved: branches.length } })
}

/**
 * POST /api/todos/copy — `{ ids, date, parent? }`: copies each item and its
 * branch onto a day (unticked), at the end of the list or under `parent`.
 */
export async function copyTodos(req: AuthRequest, res: Response) {
    const ids = idList(req.body.ids)
    let date = req.body.date
    let parent: string | null = null
    if (isId(req.body.parent)) {
        const p = await Todo.findOne({ _id: req.body.parent, user: req.userId })
        if (!p) {
            res.status(404).json({ message: 'Parent not found' })
            return
        }
        date = p.date
        parent = String(p._id)
    }
    if (!isValidDate(date) || ids.length === 0) {
        res.status(400).json({ message: 'ids and a YYYY-MM-DD date are required' })
        return
    }

    const branches = await branchesFor(req.userId, ids)
    const target = await dayNodes(req.userId, date)
    let order = nextOrder(target, parent)
    const created: unknown[] = []

    for (const { root, branch } of branches) {
        // Copy top-down so each child can point at its parent's new id.
        const newIds = new Map<string, Types.ObjectId>()
        const make = (t: ITodo, newParent: Types.ObjectId | string | null, o: number) => {
            const _id = new Types.ObjectId()
            newIds.set(String(t._id), _id)
            return {
                _id,
                user: req.userId,
                date,
                text: t.text,
                notes: t.notes,
                flagged: t.flagged,
                done: false,
                parent: newParent,
                order: o,
            }
        }
        const docs = [make(root, parent, order++)]
        for (const c of branch) {
            const np = newIds.get(String(c.parent))
            docs.push(make(c, np ?? null, c.order))
        }
        created.push(...(await Todo.insertMany(docs)))
    }

    if (parent) await reopenAncestors(req.userId, target, parent)
    res.status(201).json({ message: 'Copied', data: created })
}
