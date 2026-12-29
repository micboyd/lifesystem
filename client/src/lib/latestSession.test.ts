import { describe, expect, it } from 'vitest'
import type { SnapActivity } from './fitnessCoach'
import { addDaysIso } from './garminTrends'
import { latestSession } from './latestSession'

const TODAY = '2026-12-29'

function run(ago: number, o: Partial<SnapActivity> = {}): SnapActivity {
    return {
        activityId: `r${ago}`,
        name: 'Run',
        typeKey: 'treadmill_running',
        startLocal: `${addDaysIso(TODAY, -ago)} 18:00:00`,
        durationS: 1800,
        distanceM: 4500,
        avgSpeed: 2.5,
        avgHr: 150,
        zoneS: [60, 600, 840, 300, 0],
        ...o,
    }
}
const PAST = [run(4), run(8), run(12)]

describe('latestSession', () => {
    it('is quiet without a recent session', () => {
        expect(latestSession([], TODAY)).toBeNull()
        expect(latestSession([run(3)], TODAY)).toBeNull()
    })

    it('says what a hard treadmill session did, and why the trend won’t show it yet', () => {
        const s = latestSession([run(0, { avgHr: 172, zoneS: [60, 300, 480, 840, 240], aerobicTE: 4.1 }), ...PAST], TODAY)!
        expect(s.eyebrow).toBe('Today · Treadmill run · 30 min')
        expect(s.wins).toEqual([
            '18 minutes of hard work, your most in 12 weeks.',
            'Your watch rated it as a session that improves your fitness.',
        ])
        expect(s.note).toMatch(/couple of weeks.*Treadmill runs/)
    })

    it('spots a faster run at the same heart rate', () => {
        const s = latestSession([run(0, { avgSpeed: 2.7, avgHr: 149 }), ...PAST], TODAY)!
        expect(s.headline).toBe('You’re getting quicker')
        expect(s.wins[0]).toBe('Faster for the same effort: 6:10 /km, up from 6:40 /km on 25 Dec at about the same heart rate.')
    })

    it('doesn’t call it quicker when the heart worked harder', () => {
        const s = latestSession([run(0, { avgSpeed: 2.7, avgHr: 165 }), ...PAST], TODAY)!
        expect(s.wins.join()).not.toMatch(/Faster/)
    })

    it('claims no best without enough past sessions', () => {
        const s = latestSession([run(0, { distanceM: 9000, zoneS: [0, 0, 0, 1200, 0] }), run(4)], TODAY)!
        expect(s.wins).toEqual(['20 minutes of hard work. That’s what makes your heart stronger.'])
    })

    it('keeps the run when a cool-down walk came after it', () => {
        const walk = run(0, { typeKey: 'walking', startLocal: `${TODAY} 19:00:00`, zoneS: [900, 0, 0, 0, 0] })
        expect(latestSession([run(0), walk, ...PAST], TODAY)!.eyebrow).toMatch(/Treadmill run/)
    })

    it('says something plain and true about an easy session', () => {
        const s = latestSession([run(0, { zoneS: [600, 1200, 0, 0, 0] }), ...PAST], TODAY)!
        expect(s.wins).toEqual(['30 minutes done. Regular sessions like this are what build fitness.'])
        expect(s.note).toBeNull()
    })
})
