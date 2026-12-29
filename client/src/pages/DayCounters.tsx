import { useSearchParams } from 'react-router-dom'
import { PageHero } from '../components/Blok'
import Container from '../components/Container'
import Tabs from '../components/Tabs'
import DaysSince from '../components/days/DaysSince'
import DaysUntil from '../components/days/DaysUntil'

const UNTIL = 'Days until'
const SINCE = 'Days since'

/** Countdowns to what's ahead and counts up from what's behind; the tab lives in the URL. */
export default function DayCounters() {
    const [params, setParams] = useSearchParams()
    const tab = params.get('tab') === 'since' ? SINCE : UNTIL
    return (
        <Container as="main" className="py-8 sm:py-10">
            <PageHero eyebrow="Counting down and counting up" title="Day counters" />
            <Tabs
                className="mb-6 mt-5 sm:mt-8"
                tabs={[UNTIL, SINCE]}
                value={tab}
                onChange={(t) => setParams(t === SINCE ? { tab: 'since' } : {}, { replace: true })}
            />
            {tab === SINCE ? <DaysSince /> : <DaysUntil />}
        </Container>
    )
}
