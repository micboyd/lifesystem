import { useEffect, useState } from 'react'
import Button from '../Button'
import ConfirmModal from '../ConfirmModal'
import { useToast } from '../../context/ToastContext'
import { disconnectApp, listConnectedApps, tokenError, type ConnectedApp } from '../../services/accessTokens'

function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/**
 * Apps connected by signing in (OAuth), such as Claude's AdminLife
 * connector. Shown only when there are some. Disconnecting ends every token
 * the app holds; it can connect again by signing in.
 */
export default function ConnectedApps() {
    const toast = useToast()
    const [apps, setApps] = useState<ConnectedApp[]>([])
    const [target, setTarget] = useState<ConnectedApp | null>(null)

    function refresh() {
        listConnectedApps()
            .then(setApps)
            .catch(() => setApps([]))
    }
    useEffect(refresh, [])

    async function handleDisconnect() {
        if (!target) return
        const app = target
        setTarget(null)
        try {
            await disconnectApp(app._id)
            toast.show(`Disconnected ${app.name}.`, 'success')
            refresh()
        } catch (err) {
            toast.error(tokenError(err, 'Couldn’t disconnect it.'))
        }
    }

    if (apps.length === 0) return null
    return (
        <div className="flex flex-col gap-1">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-neutral-500">Connected apps</p>
            <ul className="flex flex-col divide-y divide-neutral-100">
                {apps.map((a) => (
                    <li key={a._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-neutral-900">
                                {a.name}
                                <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-neutral-600">
                                    {a.scopes.includes('write') ? 'Read + write' : 'Read only'}
                                </span>
                            </p>
                            <p className="mt-0.5 text-[13px] text-neutral-500">
                                Connected {formatDate(a.connectedAt)} ·{' '}
                                {a.lastUsedAt ? `Last used ${formatDate(a.lastUsedAt)}` : 'Not used yet'}
                            </p>
                        </div>
                        <Button variant="danger" size="sm" onClick={() => setTarget(a)}>
                            Disconnect
                        </Button>
                    </li>
                ))}
            </ul>
            <ConfirmModal
                open={!!target}
                title="Disconnect app?"
                message={<>“{target?.name}” loses access straight away. To use it again, connect it and sign in.</>}
                confirmLabel="Disconnect"
                danger
                onConfirm={handleDisconnect}
                onClose={() => setTarget(null)}
            />
        </div>
    )
}
