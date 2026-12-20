import { existsSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { planFinanceImport } from './financeImport'
import { CASES } from '../../../shared/test/golden/finance/fixtures'

/**
 * Pins what the server's finance planner does today, case by case, so the
 * shared (Zod) port can be checked against exactly the same outputs.
 */
const FILE = path.resolve(__dirname, '../../../shared/test/golden/finance/expected.json')

describe('finance planner golden cases', () => {
    const results = Object.fromEntries(
        CASES.map((c) => [c.name, planFinanceImport(c.doc, c.state as never)])
    )
    if (process.env.GOLDEN_UPDATE === '1' || !existsSync(FILE)) {
        writeFileSync(FILE, JSON.stringify(results, null, 2) + '\n')
    }
    const expected = JSON.parse(readFileSync(FILE, 'utf8'))
    for (const c of CASES) {
        it(c.name, () => {
            expect(JSON.parse(JSON.stringify(results[c.name]))).toEqual(expected[c.name])
        })
    }
})
