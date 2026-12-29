import { describe, expect, it } from 'vitest'
import { readUnit } from './ingredientUnitController'
import { baseName } from '../lib/ingredientNames'

describe('baseName', () => {
    it('drops the prep notes after a comma', () => {
        expect(baseName('Broccoli, small florets')).toBe('Broccoli')
        expect(baseName('  red   onion ')).toBe('red onion')
        expect(baseName('Butter beans (tin, drained)')).toBe('Butter beans')
        expect(baseName('Chopped tomatoes (tin)')).toBe('Chopped tomatoes')
    })
})

describe('readUnit', () => {
    it('keys it the way the shopping list does', () => {
        expect(readUnit({ name: 'Red onions, sliced', unit: ' Head ', grams: '150.4' })).toEqual({
            name: 'Red onions',
            key: 'red onion',
            unit: 'head',
            grams: 150,
        })
    })
    it('says what is missing', () => {
        expect(readUnit({ unit: 'head', grams: 300 })).toBe('name is required')
        expect(readUnit({ name: 'Broccoli', grams: 300 })).toMatch(/unit/)
        expect(readUnit({ name: 'Broccoli', unit: 'head', grams: 0 })).toMatch(/grams/)
        expect(readUnit(null)).toBe('name is required')
    })
})
