import { describe, it, expect } from 'vitest'
import { exercisesToCsv, exercisesToJson } from './exerciseExport'
import type { Exercise } from '../types'

const STAMP = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }

function ex(name: string, order: number, over: Partial<Exercise> = {}): Exercise {
    return { _id: `e${order}`, name, description: '', order, ...STAMP, ...over }
}

describe('exercisesToJson', () => {
    it('keeps library order and only the import fields, dropping blanks', () => {
        const out = exercisesToJson([
            ex('Row', 2, { muscleGroup: 'Back', equipment: '' }),
            ex('Bench', 1, {
                description: 'Press',
                muscleGroup: 'Chest',
                equipment: 'Barbell',
                videoUrl: 'https://youtu.be/abc',
            }),
        ])
        expect(out).toEqual([
            {
                name: 'Bench',
                description: 'Press',
                muscleGroup: 'Chest',
                equipment: 'Barbell',
                videoUrl: 'https://youtu.be/abc',
            },
            { name: 'Row', muscleGroup: 'Back' },
        ])
    })
})

describe('exercisesToCsv', () => {
    it('writes a header and one row per exercise', () => {
        expect(exercisesToCsv([ex('Squat', 1, { equipment: 'Barbell' })])).toBe(
            'name,description,muscleGroup,equipment,videoUrl\r\nSquat,,,Barbell,\r\n'
        )
    })

    it('quotes fields with commas, quotes and line breaks', () => {
        const csv = exercisesToCsv([ex('Curl, hammer', 1, { description: 'Say "slow"\nthen hold' })])
        expect(csv.split('\r\n')[1]).toBe('"Curl, hammer","Say ""slow""\nthen hold",,,')
    })

    it('is just the header for an empty library', () => {
        expect(exercisesToCsv([])).toBe('name,description,muscleGroup,equipment,videoUrl\r\n')
    })
})
