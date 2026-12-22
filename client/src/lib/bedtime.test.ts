import { describe, expect, it } from 'vitest'
import { bedtime, clockLabel, parseClock } from './bedtime'
import type { WatchDay } from './garminTrends'

const today = '2026-12-20'
const night = (date: string, extra: Partial<WatchDay> = {}): WatchDay => ({
    date,
    sleepNeedMin: 480,
    awakeMin: 20,
    wakeTime: 6 * 60 + 45,
    bedtime: 23 * 60 + 10,
    ...extra,
})

describe('bedtime', () => {
    it('works back from the wake setting: up − sleep need, then 30 min to fall asleep', () => {
        const b = bedtime([night(today)], today, 12 * 60, '07:00')
        // 07:00 − 8 h = 23:00 asleep; in bed 22:30. Time awake in the night doesn't move it.
        expect(clockLabel(b.asleepBy)).toBe('23:00')
        expect(clockLabel(b.inBed)).toBe('22:30')
        expect(b.wakeFrom).toBe('settings')
        expect(b.needFrom).toBe('watch')
        expect(b.minutesToBed).toBe(10 * 60 + 30)
        expect(clockLabel(b.lastNight!)).toBe('23:10')
    })

    it('uses the latest sleep need from the watch', () => {
        const days = [night('2026-12-18', { sleepNeedMin: 420 }), night('2026-12-19', { sleepNeedMin: 510 })]
        expect(bedtime(days, today, 600, '06:30').needMin).toBe(510)
    })

    it('falls back to the usual watch wake time, then 07:00 and 8 h', () => {
        expect(bedtime([night(today)], today, 600).wake).toBe(6 * 60 + 45)
        const none = bedtime([], today, 600)
        expect(none.wake).toBe(420)
        expect(none.needMin).toBe(480)
        expect(clockLabel(none.inBed)).toBe('22:30')
        expect(none.lastNight).toBeNull()
    })

    it('ignores nights older than two weeks', () => {
        const b = bedtime([night('2026-11-01', { sleepNeedMin: 600 })], today, 600, '07:00')
        expect(b.needFrom).toBe('default')
    })

    it('rounds bedtime down to a quarter hour', () => {
        const b = bedtime([night(today, { awakeMin: 90, sleepNeedMin: 473 })], today, 600, '07:00')
        // 07:00 − 7 h 53 = 23:07 → 23:00.
        expect(clockLabel(b.asleepBy)).toBe('23:00')
        expect(clockLabel(b.inBed)).toBe('22:30')
    })

    it('says how long ago bedtime passed, through midnight until you wake', () => {
        const at = (now: number) => bedtime([], today, now, '06:30').minutesToBed // in bed 22:00
        expect(at(21 * 60)).toBe(60)
        expect(at(22 * 60 + 15)).toBe(-15)
        expect(at(60)).toBe(-180)
        expect(at(6 * 60 + 35)).toBe(15 * 60 + 25)
    })

    it('copes with a bedtime after midnight', () => {
        const b = bedtime([], today, 23 * 60, '09:30') // in bed 01:00
        expect(clockLabel(b.inBed)).toBe('01:00')
        expect(b.minutesToBed).toBe(120)
    })
})

describe('parseClock', () => {
    it('reads HH:MM and rejects the rest', () => {
        expect(parseClock('06:30')).toBe(390)
        expect(parseClock('')).toBeNull()
        expect(parseClock('25:00')).toBeNull()
    })
})
