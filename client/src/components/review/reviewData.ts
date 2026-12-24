import { listBirthdays } from '../../services/birthdays'
import { listEvents } from '../../services/events'
import { listStarlingSpend } from '../../services/finances'
import { listPlanEntries as listTraining } from '../../services/fitnessPlan'
import { getGarminHistory } from '../../services/garmin'
import { listPlanEntries as listMeals } from '../../services/mealPlan'
import { listReminders } from '../../services/reminders'
import { listOverdue, listTodos } from '../../services/todos'
import { addDays } from '../../lib/calendar'
import { weekAhead } from '../../lib/weekAhead'
import { everydaySpendBetween, reviewWindow } from '../../lib/weeklyReview'
import { MAX_PERIOD_DAYS } from '../consistency/useConsistency'
import { listAllGoals } from '../../services/goals'

/** What's planned for the rest of the week after the review, and that first day's to-dos. */
export async function loadAhead(today: string) {
    const { aheadFrom: from, aheadTo: to } = reviewWindow(today)
    const [training, meals, events, reminders, birthdays, overdue, todos] = await Promise.all([
        listTraining(from, to),
        listMeals(from, to),
        listEvents(from, to),
        listReminders(from, to),
        listBirthdays(),
        listOverdue(today),
        listTodos(from),
    ])
    return {
        ahead: weekAhead({
            from,
            to,
            training,
            meals,
            events,
            reminders,
            birthdays,
            overdueTodos: overdue.length,
        }),
        firstDayTodos: todos.map((t) => t.text),
    }
}

/** Everyday spending in the reviewed week and the one before it. */
export async function loadSpend(today: string) {
    const { start, end } = reviewWindow(today)
    const beforeStart = addDays(start, -7)
    const items = await listStarlingSpend(beforeStart, end)
    return {
        week: everydaySpendBetween(items, start, end),
        before: everydaySpendBetween(items, beforeStart, addDays(start, -1)),
    }
}

export async function loadWatchDays() {
    return (await getGarminHistory()).days
}

/** Calendar events over the same stretch the training and food records cover. */
export function loadPastEvents(today: string) {
    return listEvents(addDays(today, -MAX_PERIOD_DAYS), today)
}

/** Active goals, judged on the server the way get_weekly_review judges them. */
export async function loadGoals() {
    return (await listAllGoals()).goals.filter((g) => g.status === 'active')
}
