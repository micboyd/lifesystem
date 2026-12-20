import { useEffect, useState, type FormEvent } from 'react'
import { Card, CardHeader, CardTitle, CardBody } from '../Card'
import Input from '../Input'
import Select from '../Select'
import Checkbox from '../Checkbox'
import Button from '../Button'
import Alert from '../Alert'
import Spinner from '../Spinner'
import ConfirmModal from '../ConfirmModal'
import { useToast } from '../../context/ToastContext'
import {
    createAccessToken,
    listAccessTokens,
    revokeAccessToken,
    tokenError,
} from '../../services/accessTokens'
import type { AccessToken } from '../../types'
import ConnectedApps from './ConnectedApps'

const EXPIRY_OPTIONS = [
    { label: '30 days', value: '30' },
    { label: '90 days', value: '90' },
    { label: '1 year', value: '365' },
    { label: 'Never', value: 'never' },
]

function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/**
 * Personal access tokens: how Claude (through the MCP server) or a script
 * signs in as you. A new token is shown once, to copy; after that only its
 * first few characters are kept on screen. Revoking stops it at once.
 */
export default function AccessTokensCard() {
    const toast = useToast()
    const [tokens, setTokens] = useState<AccessToken[] | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [name, setName] = useState('')
    const [allowWrite, setAllowWrite] = useState(false)
    const [expiry, setExpiry] = useState('365')
    const [busy, setBusy] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)
    /** The token just made, shown until dismissed. Never stored anywhere else. */
    const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null)
    const [copied, setCopied] = useState(false)
    const [revoking, setRevoking] = useState<AccessToken | null>(null)

    function refresh() {
        listAccessTokens()
            .then((list) => {
                setTokens(list)
                setLoadError(null)
            })
            .catch((err) => setLoadError(tokenError(err, 'Couldn’t load your tokens.')))
    }
    useEffect(refresh, [])

    async function handleCreate(e: FormEvent) {
        e.preventDefault()
        setFormError(null)
        setBusy(true)
        try {
            const created = await createAccessToken({
                name: name.trim(),
                scopes: allowWrite ? ['read', 'write'] : ['read'],
                expiresInDays: expiry === 'never' ? null : Number(expiry),
            })
            setFresh({ name: created.name, token: created.token })
            setCopied(false)
            setName('')
            setAllowWrite(false)
            refresh()
        } catch (err) {
            setFormError(tokenError(err, 'Couldn’t create the token.'))
        } finally {
            setBusy(false)
        }
    }

    async function handleCopy() {
        if (!fresh) return
        try {
            await navigator.clipboard.writeText(fresh.token)
            setCopied(true)
        } catch {
            toast.error('Couldn’t copy. Select the token and copy it by hand.')
        }
    }

    async function handleRevoke() {
        if (!revoking) return
        const target = revoking
        setRevoking(null)
        try {
            await revokeAccessToken(target._id)
            toast.show(`Revoked “${target.name}”.`, 'success')
            refresh()
        } catch (err) {
            toast.error(tokenError(err, 'Couldn’t revoke the token.'))
        }
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Access tokens</CardTitle>
            </CardHeader>
            <CardBody>
                <div className="flex flex-col gap-4">
                    <p className="text-sm text-neutral-600">
                        Let Claude (through the AdminLife MCP server) or a script use your data as you. A token
                        can read, or read and change, your data. It can never change your password, email or
                        tokens.
                    </p>

                    <ConnectedApps />

                    {fresh && (
                        <div className="flex flex-col gap-3 rounded-xl bg-neutral-50 px-4 py-3">
                            <Alert variant="warning">
                                Copy “{fresh.name}” now. You won’t be able to see it again.
                            </Alert>
                            <code className="block break-all rounded-lg bg-white px-3 py-2 font-mono text-[13px] text-neutral-900 select-all">
                                {fresh.token}
                            </code>
                            <div className="flex flex-wrap gap-2">
                                <Button size="sm" icon="fa-regular fa-copy" onClick={handleCopy}>
                                    {copied ? 'Copied' : 'Copy'}
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setFresh(null)}>
                                    Done
                                </Button>
                            </div>
                        </div>
                    )}

                    {loadError && <Alert variant="danger">{loadError}</Alert>}
                    {!tokens && !loadError ? (
                        <div className="grid place-items-center py-6">
                            <Spinner size="sm" />
                        </div>
                    ) : tokens && tokens.length > 0 ? (
                        <ul className="flex flex-col divide-y divide-neutral-100">
                            {tokens.map((t) => (
                                <li key={t._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold text-neutral-900">
                                            {t.name}
                                            <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-neutral-600">
                                                {t.scopes.includes('write') ? 'Read + write' : 'Read only'}
                                            </span>
                                        </p>
                                        <p className="mt-0.5 text-[13px] text-neutral-500">
                                            <span className="font-mono">{t.prefix}…</span> · Created {formatDate(t.createdAt)} ·{' '}
                                            {t.lastUsedAt ? `Last used ${formatDate(t.lastUsedAt)}` : 'Never used'} ·{' '}
                                            {t.expiresAt ? `Expires ${formatDate(t.expiresAt)}` : 'No expiry'}
                                        </p>
                                    </div>
                                    <Button variant="danger" size="sm" onClick={() => setRevoking(t)}>
                                        Revoke
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    ) : tokens ? (
                        <p className="text-sm text-neutral-500">No tokens yet.</p>
                    ) : null}

                    <form onSubmit={handleCreate} className="flex flex-col gap-4 border-t border-neutral-100 pt-4">
                        {formError && <Alert variant="danger">{formError}</Alert>}
                        <Input
                            label="Token name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Claude Desktop on my laptop"
                            maxLength={60}
                            icon="fa-solid fa-key"
                        />
                        <Select label="Expires" options={EXPIRY_OPTIONS} value={expiry} onChange={setExpiry} />
                        <Checkbox
                            checked={allowWrite}
                            onChange={setAllowWrite}
                            label="Allow changes (write). Without this the token can only read."
                        />
                        <div>
                            <Button type="submit" disabled={busy || !name.trim()}>
                                {busy ? 'Creating…' : 'Create token'}
                            </Button>
                        </div>
                    </form>
                </div>
            </CardBody>

            <ConfirmModal
                open={!!revoking}
                title="Revoke token?"
                message={
                    <>
                        Anything using “{revoking?.name}” stops working straight away. This can’t be undone; you’d
                        make a new token instead.
                    </>
                }
                confirmLabel="Revoke"
                danger
                onConfirm={handleRevoke}
                onClose={() => setRevoking(null)}
            />
        </Card>
    )
}
