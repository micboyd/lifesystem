import { useEffect, useState } from 'react'
import { useDataVersion } from '../../context/DataSyncContext'
import { blockOn, untilLabel } from '../../lib/blocks'
import { listBlocks } from '../../services/blocks'
import type { Block } from '../../types'
import BlockPanels, { type BlockPanel } from './BlockPanels'

/** Home's one line for the block today falls in. Nothing when there is none. */
export default function CurrentBlock({ today }: { today: string }) {
    const version = useDataVersion('blocks')
    const [blocks, setBlocks] = useState<Block[]>([])
    const [panel, setPanel] = useState<BlockPanel | null>(null)

    useEffect(() => {
        let active = true
        listBlocks(today, today)
            .then((list) => active && setBlocks(list))
            .catch(() => active && setBlocks([]))
        return () => {
            active = false
        }
    }, [today, version])

    const block = blockOn(blocks, today)
    return (
        <>
            {block && (
                <button
                    type="button"
                    onClick={() => setPanel({ kind: 'details', block })}
                    className="mt-1 block min-h-11 max-w-full break-words py-2 text-left text-[15px] leading-snug text-neutral-600 hover:text-neutral-900 sm:mt-2"
                >
                    {block.name}, {untilLabel(block, today)}
                </button>
            )}
            <BlockPanels panel={panel} onChange={setPanel} />
        </>
    )
}
