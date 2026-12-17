import { describe, expect, it } from 'vitest'
import { readLevel, toLevel } from './workoutLevel'

describe('workout level', () => {
    it('reads known levels in any case', () => {
        expect(toLevel('Hard')).toBe('hard')
        expect(toLevel('brutal')).toBeUndefined()
    })
    it('leaves the field out when an import does not give one', () => {
        expect(readLevel({})).toEqual({})
        expect(readLevel({ level: 'brutal' })).toEqual({})
        expect(readLevel({ level: null })).toEqual({ level: null })
        expect(readLevel({ level: 'easy' })).toEqual({ level: 'easy' })
    })
})
