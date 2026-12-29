import { useState } from 'react'
import { useInvalidate } from '../../context/DataSyncContext'
import { blockRange } from '../../lib/blocks'
import { formatDateShort } from '../../lib/calendar'
import { deleteBlock } from '../../services/blocks'
import type { Block } from '../../types'
import Button from '../Button'
import ConfirmModal from '../ConfirmModal'
import Drawer from '../Drawer'
import { Section } from '../calendar/eventUi'
import { LeadText, StatStrip } from '../session/SessionUI'
import BlockEditor from './BlockEditor'

/** What is open: a block's details, the form on a block, or the form on new dates. */
export type BlockPanel =
    | { kind: 'details'; block: Block }
    | { kind: 'edit'; block: Block }
    | { kind: 'new'; startDate: string; endDate: string }

interface Props {
    panel: BlockPanel | null
    onChange: (panel: BlockPanel | null) => void
}

/** A block's details and its form. Saves and deletes refresh every screen showing blocks. */
export default function BlockPanels({ panel, onChange }: Props) {
    const invalidate = useInvalidate()
    const [confirming, setConfirming] = useState(false)
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState('')

    // Keep the last block while the drawer slides shut.
    const viewed = panel?.kind === 'details' ? panel.block : null
    const [shown, setShown] = useState<Block | null>(viewed)
    if (viewed && viewed !== shown) {
        setShown(viewed)
        setError('')
    }

    async function remove(block: Block) {
        setDeleting(true)
        setError('')
        try {
            await deleteBlock(block.id)
            invalidate('blocks')
            onChange(null)
        } catch {
            setError('Could not delete the block.')
        } finally {
            setDeleting(false)
        }
    }

    return (
        <>
            <Drawer
                open={!!viewed}
                onClose={() => !confirming && onChange(null)}
                size="xl"
                title="Block"
                footer={
                    <>
                        <Button variant="danger" className="mr-auto" disabled={deleting} onClick={() => setConfirming(true)}>
                            {deleting ? 'Deleting…' : 'Delete'}
                        </Button>
                        <Button icon="fa-solid fa-pen" onClick={() => shown && onChange({ kind: 'edit', block: shown })}>
                            Edit
                        </Button>
                    </>
                }
            >
                {shown && (
                    <div className="flex flex-col gap-6">
                        <h2 className="break-words text-[22px] font-semibold leading-tight tracking-[-0.02em] text-neutral-950">{shown.name}</h2>
                        <StatStrip
                            stats={[
                                { icon: 'fa-regular fa-calendar', label: 'From', value: formatDateShort(shown.startDate) },
                                { icon: 'fa-regular fa-calendar-check', label: 'To', value: formatDateShort(shown.endDate) },
                            ]}
                        />
                        {shown.note && (
                            <Section title="Note">
                                <LeadText>{shown.note}</LeadText>
                            </Section>
                        )}
                        {error && <p className="text-xs text-red-600">{error}</p>}
                    </div>
                )}
            </Drawer>
            <ConfirmModal
                open={confirming}
                title="Delete block?"
                message={
                    shown && (
                        <>
                            <span className="font-semibold text-neutral-900">{shown.name}</span> ({blockRange(shown)}) will be deleted.
                        </>
                    )
                }
                confirmLabel="Delete"
                danger
                onConfirm={() => shown && void remove(shown)}
                onClose={() => setConfirming(false)}
            />
            <BlockEditor
                target={panel?.kind === 'details' ? null : panel}
                onClose={() => onChange(null)}
                onSaved={() => {
                    invalidate('blocks')
                    onChange(null)
                }}
            />
        </>
    )
}
