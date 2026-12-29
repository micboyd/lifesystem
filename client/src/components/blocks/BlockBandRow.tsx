import { bandCells, blockRange } from '../../lib/blocks'
import { dateKey, todayKey } from '../../lib/calendar'
import { PAST_BLOCK } from '../../lib/eventColors'
import { CALENDAR_COLOR_CLASSES } from '../../types'
import type { Block } from '../../types'

interface Props {
    year: number
    month: number
    /** Days in the month. */
    days: number
    blocks: Block[]
    /** Classes for today's column, so its line runs on through an empty day. */
    todayClass: string
    /** The grid has a Total column to fill. */
    totalCol: boolean
    onOpen: (block: Block) => void
}

/**
 * The year view's block band: one slim row under a month's day numbers, with
 * each block drawn across its days. Months no block touches have no row.
 */
export default function BlockBandRow({ year, month, days, blocks, todayClass, totalCol, onOpen }: Props) {
    const cells = bandCells(blocks, dateKey(year, month, 1), days)
    if (cells.length === 0) return null
    const today = todayKey()

    return (
        <tr>
            <th
                scope="row"
                className="sticky left-0 z-10 whitespace-nowrap bg-white pr-2 text-left align-middle text-[13px] font-medium text-neutral-900 sm:pr-3"
            >
                Block
            </th>
            {cells.map(({ day, span, block }) => {
                const key = dateKey(year, month, day)
                if (!block) {
                    const weekday = new Date(year, month, day).getDay()
                    const weekend = weekday === 0 || weekday === 6
                    return <td key={day} className={`p-0 ${key === today ? todayClass : weekend ? 'bg-neutral-50' : ''}`} />
                }
                const colors = CALENDAR_COLOR_CLASSES[block.color]
                const starts = block.startDate === key
                const ends = block.endDate === dateKey(year, month, day + span - 1)
                return (
                    <td key={day} colSpan={span} className="p-0">
                        <button
                            type="button"
                            onClick={() => onOpen(block)}
                            title={`${block.name}, ${blockRange(block)}`}
                            aria-label={`${block.name}, ${blockRange(block)}`}
                            className={`block h-7 w-full py-[3px] text-left transition hover:brightness-95 ${starts ? 'pl-1' : ''} ${ends ? 'pr-1' : ''} ${block.endDate < today ? PAST_BLOCK : ''}`}
                        >
                            <span
                                className={`relative flex h-full items-center ${colors.light} ${colors.text} ${starts ? 'rounded-l-[4px]' : ''} ${ends ? 'rounded-r-[4px]' : ''}`}
                            >
                                {starts && <span className={`absolute inset-y-0 left-0 w-[3px] rounded-l-[4px] ${colors.bg}`} aria-hidden="true" />}
                                {/* Sticks beside the row label, so the name stays in view while the month is swiped. */}
                                <span className="sticky left-[78px] block max-w-full truncate px-2 text-[11px] font-medium leading-[1.15] sm:left-[104px]">
                                    {block.name}
                                </span>
                            </span>
                        </button>
                    </td>
                )
            })}
            {totalCol && <td className="bg-neutral-50/50" />}
        </tr>
    )
}
