import { z } from 'zod'
import { DateString } from '../nutrition/schema'

export const GetWeeklyReviewInput = z.object({
    today: DateString.optional().describe('Review as of this day. Defaults to today (UK). On a Sunday the week ending today is reviewed; any other day, last week.'),
})
