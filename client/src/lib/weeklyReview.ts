import { pickFocus as sharedPickFocus, type Focus, type ReviewFacts } from '@adminlife/shared/judging/weeklyReview'
import { formatMoney } from './money'

// Moved to @adminlife/shared so the review page and the MCP's weekly review agree.
export * from '@adminlife/shared/judging/weeklyReview'

/** The shared focus, with money written the page's way (masked while hidden). */
export function pickFocus(facts: ReviewFacts): Focus | null {
    return sharedPickFocus({ money: formatMoney, ...facts })
}
