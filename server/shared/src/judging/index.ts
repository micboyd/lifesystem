/**
 * The pure judging code the app's pages and the MCP share. Each module is
 * exported under its own name, since several define small helpers with the
 * same name (mondayOf, addDays) that the rest of shared also has.
 */
export * as dates from './dates'
export * as weightTrend from './weightTrend'
export * as nutritionTrend from './nutritionTrend'
export * as planPace from './planPace'
export * as strengthTrend from './strengthTrend'
export * as exerciseProgress from './exerciseProgress'
export * as fitnessGoals from './fitnessGoals'
export * as nutritionTargets from './nutritionTargets'
export * as nutritionCore from './nutrition'
export * as nutritionConfig from './nutritionConfig'
export * as overload from './overload'
export * as savingsPlans from './savingsPlans'
export * as alcohol from './alcohol'
export * as energy from './energy'
export * as consistency from './consistency'
export * as weeklyReview from './weeklyReview'
export * as spendSplit from './spendSplit'
export type * as judgingTypes from './types'
export * as goals from './goals'
export * as trainingPlans from './trainingPlans'
