import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { planFinanceImport } from '../../../src/finance/plan'
import { CASES } from './fixtures'

const expected = JSON.parse(readFileSync(path.join(__dirname, 'expected.json'), 'utf8'))

describe('shared finance planner matches the pinned server planner', () => {
    for (const c of CASES) {
        it(c.name, () => {
            const result = planFinanceImport(c.doc, c.state as never)
            expect(JSON.parse(JSON.stringify(result))).toEqual(expected[c.name])
        })
    }
})
