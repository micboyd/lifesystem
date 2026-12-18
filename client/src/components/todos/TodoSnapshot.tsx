import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDataVersion } from '../../context/DataSyncContext'
import { todoSummary } from '../../services/todos'
import type { TodoSummary } from '../../types'

/**
 * The Today page's quiet line about to-dos: "3 to-dos left · 1 from earlier",
 * linking to the To-dos module. Says nothing at all on a day with no list.
 */
export default function TodoSnapshot({
    date,
    className = '',
}: {
    date: string
    className?: string
}) {
    const version = useDataVersion('todos')
    const [summary, setSummary] = useState<TodoSummary | null>(null)
    useEffect(() => {
        let live = true
        todoSummary(date)
            .then((s) => live && setSummary(s))
            .catch(() => live && setSummary(null))
        return () => {
            live = false
        }
    }, [date, version])

    const empty = !summary || (summary.total === 0 && summary.overdue === 0)
    const main = !summary
        ? null
        : summary.total === 0
          ? 'No to-dos today'
          : summary.open === 0
            ? 'All to-dos done'
            : `${summary.open} to-do${summary.open === 1 ? '' : 's'} left`

    return (
        <Link
            to="/todos"
            className={`inline-flex items-center gap-2 whitespace-nowrap text-[13px] text-neutral-600 hover:text-neutral-900 ${className}`}
            title={summary?.top.length ? summary.top.map((t) => t.text).join(' · ') : undefined}
        >
            <i className="fa-solid fa-list-check text-[11px]" aria-hidden="true" />
            {empty ? (
                <span>To-dos</span>
            ) : (
                <span>
                    {main}
                    {summary!.overdue > 0 && (
                        <span className="text-[#7a4e14]"> · {summary!.overdue} from earlier</span>
                    )}
                </span>
            )}
            <i className="fa-solid fa-arrow-right text-[10px]" aria-hidden="true" />
        </Link>
    )
}
