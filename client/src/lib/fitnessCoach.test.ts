import { describe, expect, it } from 'vitest'
import { addDaysIso, type WatchDay } from './garminTrends'
import {
    buildCoachReport,
    buildOverallReport,
    clock,
    fatCuts,
    eta,
    hm,
    ladderOf,
    pace,
    raceTime,
    span,
    statusName,
    vo2Band,
    weekly,
    type CoachSnapshot,
} from './fitnessCoach'
import { bedtime, clockLabel } from './bedtime'

const TODAY = '2026-12-20'

/** `n` days ending today, each built by `make(i)` where i = days ago. */
function history(n: number, make: (ago: number) => Partial<WatchDay>): WatchDay[] {
    return Array.from({ length: n }, (_, k) => {
        const ago = n - 1 - k
        return { date: addDaysIso(TODAY, -ago), ...make(ago) }
    })
}

const SNAP: CoachSnapshot = {
    today: TODAY,
    failed: [],
    profile: { gender: 'MALE', birthDate: '1994-12-06', weightKg: 104, heightCm: 177.8, lactateThresholdHeartRate: 182, thresholdSpeed: 2.667 },
    zones: { zone1Floor: 105, zone2Floor: 125, zone3Floor: 146, zone4Floor: 167, zone5Floor: 188, maxHeartRateUsed: 209 },
    vo2max: { calendarDate: '2026-11-06', vo2MaxPreciseValue: 39.6 },
    training: {
        status: { trainingStatusFeedbackPhrase: 'PRODUCTIVE_1' },
        acute: { dailyTrainingLoadAcute: 232, dailyTrainingLoadChronic: 202, dailyAcuteChronicWorkloadRatio: 1.1 },
        balance: {
            monthlyLoadAerobicLow: 443,
            monthlyLoadAerobicHigh: 367,
            monthlyLoadAnaerobic: 11,
            monthlyLoadAerobicLowTargetMin: 95,
            monthlyLoadAerobicLowTargetMax: 260,
            monthlyLoadAerobicHighTargetMin: 205,
            monthlyLoadAerobicHighTargetMax: 369,
            monthlyLoadAnaerobicTargetMin: 0,
            monthlyLoadAnaerobicTargetMax: 164,
        },
    },
    endurance: { overallScore: 4197, classificationLowerLimitIntermediate: 5100, classificationLowerLimitTrained: 5800 },
    hill: { overallScore: 9, strengthScore: 1, enduranceScore: 1 },
    fitnessAge: {
        chronologicalAge: 32,
        fitnessAge: 32.8,
        achievableFitnessAge: 25.7,
        components: {
            bmi: { value: 32.9, targetValue: 21, potentialAge: 27.2, priority: 1 },
            vigorousDaysAvg: { value: 2.5, targetValue: 3, potentialAge: 32.4 },
            vigorousMinutesAvg: { value: 57.5, targetValue: 75 },
        },
    },
    readiness: { calendarDate: TODAY, score: 17, recoveryTime: 1481 },
    activities: Array.from({ length: 8 }, (_, i) => ({
        activityId: String(i),
        name: 'Run',
        typeKey: i % 2 ? 'treadmill_running' : 'running',
        startLocal: `${addDaysIso(TODAY, -i * 4)} 18:00:00`,
        durationS: 1800,
        avgHr: i < 6 ? 158 : 140,
        cadence: 141,
        zoneS: [60, 300, 900, 500, 0],
    })),
}

/** Short, late, irregular sleep; HRV in band; steady resting HR. */
const DAYS = history(200, (ago) => ({
    steps: 8000,
    sleepMin: 390,
    sleepNeedMin: 480,
    sleepScore: 70,
    bedtime: ago % 2 ? 60 : 22 * 60 + 30,
    wakeTime: 7 * 60,
    deepMin: 40,
    remMin: 60,
    lightMin: 290,
    awakeMin: 20,
    hrv: 42,
    hrvLow: 31,
    hrvHigh: 51,
    restingHr: 57,
    modMin: 10,
    vigMin: ago % 3 === 0 ? 20 : 0,
    stress: 30,
    bbHigh: 72,
    acuteLoad: 230,
    chronicLoad: 200,
    endurance: 4100,
}))

describe('formatting', () => {
    it('reads times the way a person would', () => {
        expect(hm(425)).toBe('7h 05m')
        expect(clock(24 * 60 + 30)).toBe('00:30')
        expect(clock(-30)).toBe('23:30')
        expect(pace(2.667)).toBe('6:15 /km')
        expect(raceTime(1817)).toBe('30:17')
        expect(raceTime(9692)).toBe('2:41:32')
        expect(statusName('PRODUCTIVE_1')).toBe('Productive')
        expect(statusName('NO_STATUS')).toBeNull()
    })
})

describe('vo2Band', () => {
    it('uses the age and sex bands', () => {
        expect(vo2Band(39.6, 32, false)).toEqual({ band: 'Poor', next: { band: 'Fair', at: 40.5 } })
        expect(vo2Band(39.6, 32, true).band).toBe('Good')
        expect(vo2Band(60, 25, false).next).toBeNull()
    })
})

describe('weekly', () => {
    it('averages by Monday week and drops thin weeks', () => {
        const pts = weekly(
            history(10, (ago) => ({ restingHr: ago < 3 ? 50 : 60 })),
            'restingHr',
            addDaysIso(TODAY, -9),
            TODAY
        )
        // 2026-12-20 is a Sunday: the week of the 14th is full, the week of the 7th has 3 days.
        expect(pts.map((p) => p.date)).toEqual(['2026-12-07', '2026-12-14'])
        expect(pts[1].value).toBeCloseTo((4 * 60 + 3 * 50) / 7)
    })
})

describe('buildCoachReport', () => {
    const report = buildCoachReport(DAYS, SNAP, TODAY)
    const byKey = Object.fromEntries(report.areas.map((a) => [a.key, a]))

    it('sleep: says plainly how much short, and when to be asleep', () => {
        const s = byKey.sleep
        expect(s.tier).toBe('Poor')
        expect(s.value).toBe('6h 30m')
        expect(s.headline).toBe('1h 30m more a night would give you all the sleep you need.')
        expect(s.actions[0]).toMatch(/^Be in bed by \d\d:\d\d to be asleep by \d\d:\d\d\. Right now you usually fall asleep at/)
        expect(s.actions).toContain('Go to bed at the same time every night, weekends too.')
    })

    it('recovery is fine while HRV sits inside the band', () => {
        expect(byKey.recovery.verdict).toBe('good')
        expect(byKey.recovery.headline).toBe('Your body is recovering well.')
    })

    it('VO2 max: poor for a 32-year-old man, with the weight lever and the outdoor-run note', () => {
        const v = byKey.vo2max
        expect(v.tier).toBe('Poor')
        expect(v.headline).toBe('Room to grow for a man your age. Training moves this one.')
        expect(v.actions.join(' ')).toContain('heart rate 167+')
        expect(v.actions.some((a) => a.startsWith('Losing 5 kg'))).toBe(true)
        expect(v.actions.some((a) => a.includes('Treadmill'))).toBe(true)
    })

    it('runs mostly too hard', () => {
        const e = byKey.easyPace
        expect(e.tier).toBe('Poor')
        expect(e.headline).toBe('You work hard on most runs. Slowing some down will help you more.')
        expect(e.actions).toContain('Take shorter, quicker steps.')
    })

    it('workout mix: very hard work counts as missing even though its range starts at zero', () => {
        const b = byKey.balance
        expect(b.headline).toBe('Add some very hard work to round it out.')
        expect(b.actions.some((a) => a.startsWith('Plenty of easy work'))).toBe(true)
    })

    it('training amount in the sweet spot', () => {
        expect(byKey.load.verdict).toBe('good')
        expect(byKey.load.headline).toContain('“Productive”')
    })

    it('weight with no body fat reading: asks for one, BMI targets only as a fallback', () => {
        expect(byKey.body.tier).toBe('Poor')
        expect(byKey.body.headline).toBe('Weigh in on a body fat scale for a proper target. BMI can’t tell muscle from fat.')
        expect(byKey.body.ladder[0].target).toBe('94.5 kg')
    })

    it('today: a poor readiness means rest, in plain words', () => {
        expect(report.today?.call).toBe('rest')
        expect(report.today?.title).toBe('Rest today')
        expect(report.today?.reasons[0]).toBe('Ready to train: 17 of 100')
        expect(report.today?.reasons.some((r) => r.startsWith('Still recovering'))).toBe(true)
    })

    it('a high readiness with VO2 max lagging suggests intervals', () => {
        const fresh = buildCoachReport(DAYS, { ...SNAP, readiness: { calendarDate: TODAY, score: 85 } }, TODAY)
        expect(fresh.today?.call).toBe('push')
        expect(fresh.today?.short).toBe('Hard intervals: 4 × 4 minutes')
    })

    it('daily to-do: bedtime, today’s workout, steps, and the habits that matter now', () => {
        const keys = report.tasks.map((t) => t.key)
        expect(keys.slice(0, 3)).toEqual(['sleep', 'train', 'steps'])
        expect(report.tasks[0].text).toMatch(/^In bed by \d\d:\d\d$/)
        // The same bedtime Today's widget shows.
        const withWake = buildCoachReport(DAYS, SNAP, TODAY, { wakeTime: '07:00' })
        const b = bedtime(DAYS, TODAY, 12 * 60, '07:00')
        expect(withWake.tasks[0].text).toBe(`In bed by ${clockLabel(b.inBed)}`)
        expect(withWake.tasks[0].detail).toContain(`asleep by ${clockLabel(b.asleepBy)}`)
        expect(report.tasks[1].text).toBe('Rest: a gentle walk at most')
        expect(report.tasks[2].text).toBe('Walk 10,000 steps')
        expect(keys).toEqual(['sleep', 'train', 'steps', 'alcohol', 'food'])
        expect(report.tasks[0].detail).toMatch(/^To be asleep by \d\d:\d\d: /)
    })

    it('priorities are the three most urgent areas that need work', () => {
        expect(report.priorities).toHaveLength(3)
        expect(report.priorities.every((p) => p.verdict !== 'good')).toBe(true)
        expect(report.priorities[0].key).toBe('sleep')
    })

    it('copes with nothing at all', () => {
        const empty = buildCoachReport([], null, TODAY)
        expect(empty.today).toBeNull()
        expect(empty.areas.every((a) => a.verdict === 'none')).toBe(true)
        expect(empty.priorities).toEqual([])
        expect(empty.tasks).toEqual([])
    })
})

describe('levels', () => {
    const steps = { Fair: ['f'], Good: ['g'], Excellent: ['e'], Keep: ['k'] }

    it('times each level from the gap and the weekly rate, and doubles it at half consistency', () => {
        const lv = ladderOf({ value: 39.6, cuts: [40.5, 44, 48.3], higher: true, rate: 0.25, fmt: String, steps, assumption: '' })
        expect(lv.tier).toBe('Poor')
        expect(lv.ladder.map((r) => r.weeks)).toEqual([4, 18, 35])
        expect(lv.ladder.map((r) => r.weeksHalf)).toEqual([8, 36, 70])
        expect(lv.route.map((r) => r.when)).toEqual(['Weeks 1–4', 'Months 2–5', 'Months 5–9'])
        expect(lv.route[0].steps).toEqual(['f'])
    })

    it('slows down for the higher levels when tapered', () => {
        const lv = ladderOf({ value: 0, cuts: [10, 20, 30], higher: true, rate: 1, taper: [1, 0.5, 0.25], fmt: String, steps, assumption: '' })
        expect(lv.ladder.map((r) => r.weeks)).toEqual([10, 30, 70])
    })

    it('works downwards for lower-is-better measures', () => {
        const lv = ladderOf({ value: 58, cuts: [70, 62, 55], higher: false, rate: 0.25, fmt: String, steps, assumption: '' })
        expect(lv.tier).toBe('Good')
        expect(lv.ladder.map((r) => r.reached)).toEqual([true, true, false])
        expect(lv.ladder[2].weeks).toBe(12)
    })

    it('holds a level back until its extra condition is met', () => {
        const lv = ladderOf({
            value: 500,
            cuts: [400, 450, 470],
            higher: true,
            rate: 20,
            fmt: String,
            also: { Excellent: { met: false, weeks: 6, text: 'score 85+' } },
            steps,
            assumption: '',
        })
        expect(lv.tier).toBe('Good')
        expect(lv.ladder[2]).toMatchObject({ reached: false, weeks: 6, target: '470, score 85+' })
    })

    it('excellent already: the route is to keep it', () => {
        const lv = ladderOf({ value: 90, cuts: [10, 20, 30], higher: true, rate: 1, fmt: String, steps, assumption: '' })
        expect(lv.route).toEqual([{ tier: 'Excellent', target: 'Stay here', when: 'Ongoing', weeks: 0, steps: ['k'] }])
    })

    it('words times plainly', () => {
        expect(eta(0)).toBe('Now')
        expect(eta(3)).toBe('~3 weeks')
        expect(eta(18)).toBe('~4 months')
        expect(eta(104)).toBe('~2 years')
        expect(span(0, 1)).toBe('This week')
    })
})

describe('buildOverallReport', () => {
    const report = buildCoachReport(DAYS, SNAP, TODAY)
    const overall = buildOverallReport(report)!

    it('VO2 max gets a time to each level, counting the fat-loss boost', () => {
        const v = report.areas.find((a) => a.key === 'vo2max')!
        expect(v.tier).toBe('Poor')
        const [fair, good, excellent] = v.ladder
        expect(fair.weeks).toBeLessThan(good.weeks!)
        expect(good.weeks).toBeLessThan(excellent.weeks!)
        // 0.25 from training + 39.6 × 0.5 / 104 ≈ 0.19 from weight a week.
        const rate = 0.25 + (39.6 * 0.5) / 104
        expect(excellent.weeks).toBe(Math.ceil(0.9 / rate + 3.5 / (rate * 0.8) + 4.3 / (rate * 0.6)))
        expect(excellent.weeksHalf).toBe(excellent.weeks! * 2)
    })

    it('levels drive the verdict, except a resting-HR alarm', () => {
        for (const a of report.areas.filter((x) => x.tier && x.key !== 'restingHr'))
            expect(a.verdict).toBe(a.tier === 'Poor' ? 'work' : a.tier === 'Fair' ? 'ok' : 'good')
    })

    it('summarises where things stand and moves forward over time', () => {
        expect(overall.rows.length).toBe(report.areas.filter((a) => a.tier).length)
        expect(Object.values(overall.counts).reduce((a, b) => a + b, 0)).toBe(overall.rows.length)
        const full = overall.projection.full.map((c) => c.score)
        const half = overall.projection.half.map((c) => c.score)
        for (let i = 1; i < full.length; i++) {
            expect(full[i]).toBeGreaterThanOrEqual(full[i - 1])
            expect(full[i]).toBeGreaterThanOrEqual(half[i])
        }
        expect(overall.projection.full[0].label).toBe('Now')
        expect(overall.projection.full[0].moves).toEqual([])
        for (const cp of overall.projection.full) expect(cp.gains).toEqual(cp.moves.map((m) => `${m.title} → ${m.to}`))
        expect(overall.headline).toMatch(/^\d+ of \d+ areas are going well, and \d+ ha(s|ve) room to grow\.$/)
    })

    it('nothing rated, no report', () => {
        expect(buildOverallReport(buildCoachReport([], null, TODAY))).toBeNull()
    })
})

describe('weight from body fat', () => {
    // 49 scale readings like the real ones: ~28.5% at ~104 kg, and lower body fat back in the spring.
    const body = [
        ...Array.from({ length: 5 }, (_, i) => ({ date: addDaysIso(TODAY, -200 + i), weightKg: 100, bodyFat: 27 })),
        ...Array.from({ length: 5 }, (_, i) => ({ date: addDaysIso(TODAY, -25 + i), weightKg: 104, bodyFat: 28.6, muscleKg: 39.4 })),
        { date: addDaysIso(TODAY, -2), weightKg: 104 },
    ]
    const withScale = buildCoachReport(DAYS, { ...SNAP, body }, TODAY)
    const w = withScale.areas.find((a) => a.key === 'body')!

    it('keeps the muscle: lean for you is lean mass at 18% body fat, not BMI', () => {
        expect(w.value).toBe('28.6%')
        expect(w.tier).toBe('Poor')
        expect(w.headline).toBe('About 13.4 kg of fat to lose. Lean for you is about 90.6 kg.')
        expect(w.actions).toContain('Ignore BMI’s 78.7 kg. It can’t tell muscle from fat.')
        expect(w.ladder.map((r) => r.target)).toEqual(['24% at 97.7 kg', '18% at 90.6 kg', '12% at 84.4 kg'])
        // 0.5 kg a week: 104 → 90.6 kg is 27 weeks.
        expect(w.ladder[1].weeks).toBe(27)
        expect(w.trend).toEqual({ text: 'Body fat up 1.6% in 3 months', good: false })
    })

    it('with a lowest weight set, Excellent is that weight, with the body fat it means', () => {
        const r = buildCoachReport(DAYS, { ...SNAP, body }, TODAY, { lowestWeight: 90, trainingAge: 'intermediate' })
        const b = r.areas.find((a) => a.key === 'body')!
        // Lean mass 74.3 kg: 24% is 97.7 kg; Good is halfway to 90; Excellent is 90 at 17.5%.
        expect(b.ladder.map((x) => x.target)).toEqual([
            '97.7 kg · about 24% body fat',
            '93.9 kg · about 20.9% body fat',
            '90 kg · about 17.5% body fat',
        ])
        // 0.5 kg a week from 104 kg.
        expect(b.ladder.map((x) => x.weeks)).toEqual([13, 21, 28])
        expect(b.headline).toBe('14 kg to go to your 90 kg goal.')
        expect(b.target).toBe('90 kg')
        expect(b.callout).toBe('At 90 kg you’d be about 17.5% body fat with the muscle you have now: lean and healthy.')
        expect(b.route.find((x) => x.tier === 'Excellent')?.steps[0]).toBe('Slow down as you get close to 90 kg, then eat to hold it there.')
    })

    it('a lowest weight too high to be lean at adds the muscle you’d need', () => {
        const r = buildCoachReport(DAYS, { ...SNAP, body }, TODAY, { lowestWeight: 95 })
        const b = r.areas.find((a) => a.key === 'body')!
        expect(b.ladder[2].target).toMatch(/^95 kg · about 21.8% body fat, then \d+(\.\d)? kg more muscle to get to 18%$/)
        expect(b.callout).toMatch(/To be lean at 95 kg, add about/)
    })

    it('a lowest weight below very-lean changes nothing', () => {
        const r = buildCoachReport(DAYS, { ...SNAP, body }, TODAY, { lowestWeight: 80 })
        expect(r.areas.find((a) => a.key === 'body')!.ladder[2].target).toBe('12% at 84.4 kg')
    })

    it('BMI fallback never goes under the lowest weight', () => {
        const r = buildCoachReport(DAYS, SNAP, TODAY, { lowestWeight: 90 })
        const b = r.areas.find((a) => a.key === 'body')!
        expect(b.ladder.every((x) => Number(x.target.replace(' kg', '')) >= 90)).toBe(true)
        expect(b.target).toBe('90')
    })

    it('falls back to app weigh-ins, then to BMI', () => {
        const app = buildCoachReport(DAYS, SNAP, TODAY, { weighIns: [{ date: addDaysIso(TODAY, -3), weight: 90, bodyFat: 17 }] })
        expect(app.areas.find((a) => a.key === 'body')!.tier).toBe('Good')
        const none = buildCoachReport(DAYS, SNAP, TODAY)
        expect(none.areas.find((a) => a.key === 'body')!.unit).toBe('kg')
    })

    it('women get their own body fat levels', () => {
        expect(fatCuts(true)).toEqual([32, 26, 20])
    })
})
