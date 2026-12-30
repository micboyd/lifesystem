import { useEffect, useState } from 'react'
import RouteMap from './RouteMap'
import { listRoutes, type RunRoute } from '../../services/routes'
import { plottedKm, routeInUse } from '../../lib/plotRun'

/** The map attached to a session by "Plot a run". Nothing for a session without one. */
export default function SessionRoute({ sessionId, active }: { sessionId: string; active: boolean }) {
    const [route, setRoute] = useState<RunRoute | null>(null)
    useEffect(() => {
        let live = true
        listRoutes(sessionId)
            .then((rs) => live && setRoute(routeInUse(rs)))
            .catch(() => {})
        return () => {
            live = false
        }
    }, [sessionId])

    if (!route) return null
    return (
        <section className="flex flex-col gap-3" aria-label="Route">
            <RouteMap coords={route.coords} loop={route.kind !== 'oneway'} start={null} hoverM={null} active={active} />
            <p className="text-sm tabular-nums text-neutral-600">
                {plottedKm(route.distanceM)}
            </p>
        </section>
    )
}
