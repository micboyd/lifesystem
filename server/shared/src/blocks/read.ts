/** What get_blocks returns, and what the app reads. */

export interface BlockView {
    id: string
    name: string
    /** First and last day, both included. */
    startDate: string
    endDate: string
    color: string
    note?: string
    /** Today (UK) falls inside it. */
    current: boolean
}
