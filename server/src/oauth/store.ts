import { Types } from 'mongoose'
import type { TokenScope } from '../lib/accessTokens'
import OAuthClient from '../models/OAuthClient'
import OAuthCode from '../models/OAuthCode'
import OAuthGrant from '../models/OAuthGrant'

/**
 * Persistence for the OAuth server, behind an interface so the flows can be
 * tested without a database. Every secret arrives here already hashed.
 */

export interface ClientRecord {
    clientId: string
    clientName: string
    redirectUris: string[]
}

export interface CodeRecord {
    hash: string
    clientId: string
    userId: string
    redirectUri: string
    codeChallenge: string
    scopes: TokenScope[]
    resource: string
    expiresAt: Date
    usedAt: Date | null
    family: string | null
}

export interface GrantRecord {
    id: string
    family: string
    userId: string
    clientId: string
    scopes: TokenScope[]
    resource: string
    accessHash: string
    accessExpiresAt: Date
    refreshHash: string
    refreshExpiresAt: Date
    rotatedAt: Date | null
    revokedAt: Date | null
    lastUsedAt: Date | null
}

export interface OAuthStore {
    createClient(c: ClientRecord, ip: string | null): Promise<void>
    findClient(clientId: string): Promise<ClientRecord | null>
    createCode(c: CodeRecord): Promise<void>
    findCode(hash: string): Promise<CodeRecord | null>
    /** Mark a code used; returns false if it already was (atomic). */
    useCode(hash: string, at: Date): Promise<boolean>
    setCodeFamily(hash: string, family: string): Promise<void>
    createGrant(g: Omit<GrantRecord, 'id'>): Promise<GrantRecord>
    findGrantByAccess(hash: string): Promise<GrantRecord | null>
    findGrantByRefresh(hash: string): Promise<GrantRecord | null>
    /** Mark a grant rotated; returns false if it already was (atomic). */
    rotateGrant(id: string, at: Date): Promise<boolean>
    revokeFamily(family: string, at: Date): Promise<void>
    touchGrant(id: string, at: Date): Promise<void>
}

const str = (v: unknown) => String(v)

function grantOut(g: object): GrantRecord {
    const d = g as unknown as Record<string, unknown>
    return {
        id: str(d._id),
        family: str(d.family),
        userId: str(d.user),
        clientId: d.clientId as string,
        scopes: d.scopes as TokenScope[],
        resource: d.resource as string,
        accessHash: d.accessHash as string,
        accessExpiresAt: d.accessExpiresAt as Date,
        refreshHash: d.refreshHash as string,
        refreshExpiresAt: d.refreshExpiresAt as Date,
        rotatedAt: (d.rotatedAt as Date) ?? null,
        revokedAt: (d.revokedAt as Date) ?? null,
        lastUsedAt: (d.lastUsedAt as Date) ?? null,
    }
}

export const mongoOAuthStore: OAuthStore = {
    async createClient(c, ip) {
        await OAuthClient.create({ ...c, createdIp: ip })
    },
    async findClient(clientId) {
        const c = await OAuthClient.findOne({ clientId }).lean()
        return c ? { clientId: c.clientId, clientName: c.clientName, redirectUris: c.redirectUris } : null
    },
    async createCode(c) {
        await OAuthCode.create({ ...c, user: c.userId })
    },
    async findCode(hash) {
        const c = await OAuthCode.findOne({ hash }).lean()
        if (!c) return null
        return {
            hash: c.hash,
            clientId: c.clientId,
            userId: str(c.user),
            redirectUri: c.redirectUri,
            codeChallenge: c.codeChallenge,
            scopes: c.scopes,
            resource: c.resource,
            expiresAt: c.expiresAt,
            usedAt: c.usedAt ?? null,
            family: c.family ? str(c.family) : null,
        }
    },
    async useCode(hash, at) {
        const r = await OAuthCode.updateOne({ hash, usedAt: null }, { $set: { usedAt: at } })
        return r.modifiedCount === 1
    },
    async setCodeFamily(hash, family) {
        await OAuthCode.updateOne({ hash }, { $set: { family } })
    },
    async createGrant(g) {
        const doc = await OAuthGrant.create({ ...g, user: g.userId, family: new Types.ObjectId(g.family) })
        return grantOut(doc.toObject())
    },
    async findGrantByAccess(hash) {
        const g = await OAuthGrant.findOne({ accessHash: hash }).lean()
        return g ? grantOut(g) : null
    },
    async findGrantByRefresh(hash) {
        const g = await OAuthGrant.findOne({ refreshHash: hash }).lean()
        return g ? grantOut(g) : null
    },
    async rotateGrant(id, at) {
        const r = await OAuthGrant.updateOne({ _id: id, rotatedAt: null }, { $set: { rotatedAt: at } })
        return r.modifiedCount === 1
    },
    async revokeFamily(family, at) {
        await OAuthGrant.updateMany({ family, revokedAt: null }, { $set: { revokedAt: at } })
    },
    async touchGrant(id, at) {
        await OAuthGrant.updateOne({ _id: id }, { $set: { lastUsedAt: at } })
    },
}

/** The same in memory, for tests. */
export function memoryOAuthStore() {
    const clients = new Map<string, ClientRecord>()
    const codes = new Map<string, CodeRecord>()
    const grants: GrantRecord[] = []
    let n = 0
    const store: OAuthStore = {
        async createClient(c) {
            clients.set(c.clientId, { ...c })
        },
        async findClient(id) {
            return clients.get(id) ?? null
        },
        async createCode(c) {
            codes.set(c.hash, { ...c })
        },
        async findCode(hash) {
            const c = codes.get(hash)
            return c ? { ...c } : null
        },
        async useCode(hash, at) {
            const c = codes.get(hash)
            if (!c || c.usedAt) return false
            c.usedAt = at
            return true
        },
        async setCodeFamily(hash, family) {
            const c = codes.get(hash)
            if (c) c.family = family
        },
        async createGrant(g) {
            const rec = { ...g, id: `grant${++n}` }
            grants.push(rec)
            return { ...rec }
        },
        async findGrantByAccess(hash) {
            const g = grants.find((x) => x.accessHash === hash)
            return g ? { ...g } : null
        },
        async findGrantByRefresh(hash) {
            const g = grants.find((x) => x.refreshHash === hash)
            return g ? { ...g } : null
        },
        async rotateGrant(id, at) {
            const g = grants.find((x) => x.id === id)
            if (!g || g.rotatedAt) return false
            g.rotatedAt = at
            return true
        },
        async revokeFamily(family, at) {
            for (const g of grants) if (g.family === family && !g.revokedAt) g.revokedAt = at
        },
        async touchGrant(id, at) {
            const g = grants.find((x) => x.id === id)
            if (g) g.lastUsedAt = at
        },
    }
    return { store, clients, codes, grants }
}
