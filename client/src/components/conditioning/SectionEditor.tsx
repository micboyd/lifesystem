import { useEffect, useRef, useState } from 'react'
import Button from '../Button'
import DropdownMenu, { type MenuEntry } from '../DropdownMenu'
import Input from '../Input'
import Textarea from '../Textarea'
import { FIELD_LABEL } from '../fieldStyles'
import { mark, sectionLines, stepDuration } from '../../lib/repSteps'
import {
    copyBlock,
    isBlank,
    MAX_SECTION_REPS,
    newBlock,
    newIntervals,
    repsSeconds,
    sectionName,
    sectionReps,
    sectionSeconds,
    shift,
    type Block,
    type Section,
    type Span,
} from '../../lib/sessionEdit'
import EffortFields, { DecimalInput } from './EffortFields'

const ICON_BUTTON =
    'grid h-11 w-11 shrink-0 place-items-center text-neutral-600 hover:bg-neutral-200 hover:text-neutral-900 disabled:pointer-events-none disabled:opacity-30 lg:h-10 lg:w-10'

/** − 10 + */
function Times({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
    const clamp = (n: number) => Math.min(max, Math.max(1, n || 1))
    return (
        <div className="flex items-center gap-2">
            <span className={FIELD_LABEL}>Repeat</span>
            <div className="flex items-center bg-white shadow-[inset_0_0_0_1px_#a3a3a3]">
                <button
                    type="button"
                    aria-label="One fewer"
                    disabled={value <= 1}
                    onClick={() => onChange(clamp(value - 1))}
                    className={ICON_BUTTON}
                >
                    <i className="fa-solid fa-minus text-xs" aria-hidden="true" />
                </button>
                <input
                    aria-label="Times"
                    inputMode="numeric"
                    value={value}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => onChange(clamp(Number(e.target.value.replace(/\D/g, ''))))}
                    className="w-9 bg-transparent text-center text-[15px] font-medium tabular-nums text-neutral-900"
                />
                <button
                    type="button"
                    aria-label="One more"
                    disabled={value >= max}
                    onClick={() => onChange(clamp(value + 1))}
                    className={ICON_BUTTON}
                >
                    <i className="fa-solid fa-plus text-xs" aria-hidden="true" />
                </button>
            </div>
            <span className="text-[13px] text-neutral-600">{value === 1 ? 'time' : 'times'}</span>
        </div>
    )
}

/** One step or interval set: what, how long and how hard, then any recovery. */
function BlockEditor({
    block,
    max,
    menu,
    onChange,
}: {
    block: Block
    /** The most repeats that still fit in the section. */
    max: number
    menu: MenuEntry[]
    onChange: (next: Block) => void
}) {
    const { rep, times } = block
    const { rest, ...work } = rep
    return (
        <li className="flex flex-col gap-4 bg-[#f7f7f7] p-4">
            <div className="flex items-center justify-between gap-2">
                <Times value={times} max={max} onChange={(n) => onChange({ ...block, times: n })} />
                <DropdownMenu
                    align="right"
                    items={menu}
                    trigger={
                        <button type="button" aria-label={`Options for ${rep.do || 'this step'}`} className={ICON_BUTTON}>
                            <i className="fa-solid fa-ellipsis" aria-hidden="true" />
                        </button>
                    }
                />
            </div>
            <EffortFields
                label="What"
                placeholder="e.g. Run"
                effort={work}
                onChange={(e) => onChange({ ...block, rep: rest ? { ...e, rest } : e })}
            />
            {rest ? (
                <div className="border-l-2 border-neutral-300 pl-4">
                    <EffortFields
                        label="Then recover"
                        placeholder="e.g. Walk"
                        effort={rest}
                        onChange={(e) => onChange({ ...block, rep: { ...work, rest: e } })}
                        aside={
                            <button
                                type="button"
                                aria-label="Remove recovery"
                                onClick={() => onChange({ ...block, rep: work })}
                                className={ICON_BUTTON}
                            >
                                <i className="fa-solid fa-xmark" aria-hidden="true" />
                            </button>
                        }
                    />
                </div>
            ) : (
                <button
                    type="button"
                    onClick={() => onChange({ ...block, rep: { ...work, rest: { do: 'Walk', seconds: 60 } } })}
                    className="min-h-9 self-start text-[13px] font-medium text-neutral-900 hover:underline"
                >
                    + Add recovery after it
                </button>
            )}
        </li>
    )
}

/** How long the section is: added up from its reps, or typed when they can't be. */
function SectionLength({ section, onChange }: { section: Section; onChange: (minutes?: number) => void }) {
    const reps = repsSeconds(section)
    if (section.minutes === undefined && reps !== undefined) {
        return (
            <div className="flex flex-wrap items-center gap-x-3 text-[13px] text-neutral-600">
                <span>
                    Lasts <span className="font-medium text-neutral-900">{stepDuration(reps)}</span>, added up from the steps
                </span>
                <button
                    type="button"
                    onClick={() => onChange(Math.round((reps / 60) * 100) / 100)}
                    className="min-h-9 underline hover:text-neutral-900"
                >
                    Set it myself
                </button>
            </div>
        )
    }
    return (
        <div className="flex flex-col gap-1.5">
            <span className={FIELD_LABEL}>Section length</span>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-neutral-600">
                <span className="flex items-center gap-1.5">
                    <DecimalInput
                        label="Section length in minutes"
                        className="w-20"
                        placeholder="10"
                        value={section.minutes}
                        onChange={onChange}
                    />
                    min
                </span>
                {reps !== undefined ? (
                    <button type="button" onClick={() => onChange(undefined)} className="min-h-9 underline hover:text-neutral-900">
                        Use {stepDuration(reps)} from the steps
                    </button>
                ) : (
                    !section.minutes && <span>Not every step has a time, so give a rough length.</span>
                )}
            </div>
        </div>
    )
}

/**
 * One section of the session. Closed, it reads as the plan does — when it
 * starts, what's in it, how long it takes; tapped, it opens to be changed.
 */
export default function SectionEditor({
    section,
    span,
    open,
    canMoveUp,
    canMoveDown,
    onToggle,
    onChange,
    onMove,
    onCopy,
    onRemove,
    onRemoveBlock,
}: {
    section: Section
    span: Span
    open: boolean
    canMoveUp: boolean
    canMoveDown: boolean
    onToggle: () => void
    onChange: (next: Section) => void
    onMove: (by: -1 | 1) => void
    onCopy: () => void
    onRemove: () => void
    onRemoveBlock: (key: string) => void
}) {
    const ref = useRef<HTMLLIElement>(null)
    // Opening one section closes another above it; keep this one in view.
    useEffect(() => {
        if (open) ref.current?.scrollIntoView({ block: 'nearest' })
    }, [open])
    const [cue, setCue] = useState(!!section.detail)

    const reps = sectionReps(section)
    const lines = reps.length ? sectionLines({ name: section.name, reps }) : []
    const length = sectionSeconds(section)
    const count = section.blocks.reduce((n, b) => n + b.times, 0)
    const room = MAX_SECTION_REPS - count
    const setBlocks = (blocks: Block[]) => onChange({ ...section, blocks })

    return (
        <li ref={ref} className={`scroll-my-4 border ${open ? 'border-neutral-900' : 'border-neutral-300 hover:border-neutral-900'}`}>
            <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className="flex min-h-14 w-full items-start gap-3 px-4 py-3.5 text-left"
            >
                <span className="w-10 shrink-0 pt-0.5 text-[13px] tabular-nums text-neutral-500">
                    {span.start !== undefined ? mark(span.start) : '–'}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block font-medium text-neutral-900">
                        {section.name.trim() || reps.length ? sectionName(section) : 'New section'}
                    </span>
                    {!open &&
                        (lines.length ? lines : [section.detail]).filter(Boolean).map((l, i) => (
                            <span key={i} className="mt-0.5 block text-[13px] text-neutral-600">
                                {l}
                            </span>
                        ))}
                </span>
                <span className="shrink-0 pt-0.5 text-[13px] tabular-nums text-neutral-600">
                    {length ? stepDuration(length) : 'No length'}
                </span>
                <i
                    className={`fa-solid fa-chevron-down mt-1.5 shrink-0 text-[11px] text-neutral-500 transition-transform ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                />
            </button>

            {open && (
                <div className="flex flex-col gap-4 px-4 pb-4">
                    <Input
                        id={`${section.key}-name`}
                        label="Section name"
                        placeholder="e.g. Intervals"
                        value={section.name}
                        onChange={(e) => onChange({ ...section, name: e.target.value })}
                    />

                    {section.blocks.length > 0 && (
                        <ol className="flex flex-col gap-2">
                            {section.blocks.map((b, i) => (
                                <BlockEditor
                                    key={b.key}
                                    block={b}
                                    max={b.times + Math.max(0, room)}
                                    onChange={(next) => setBlocks(section.blocks.map((x) => (x.key === b.key ? next : x)))}
                                    menu={[
                                        ...(i > 0
                                            ? [{ label: 'Move up', icon: 'fa-solid fa-arrow-up', onClick: () => setBlocks(shift(section.blocks, i, -1)) }]
                                            : []),
                                        ...(i < section.blocks.length - 1
                                            ? [{ label: 'Move down', icon: 'fa-solid fa-arrow-down', onClick: () => setBlocks(shift(section.blocks, i, 1)) }]
                                            : []),
                                        ...(room >= b.times
                                            ? [
                                                  {
                                                      label: 'Duplicate',
                                                      icon: 'fa-regular fa-copy',
                                                      onClick: () => setBlocks(section.blocks.flatMap((x) => (x.key === b.key ? [x, copyBlock(x)] : [x]))),
                                                  },
                                              ]
                                            : []),
                                        { label: 'Remove', icon: 'fa-solid fa-trash-can', danger: true, onClick: () => onRemoveBlock(b.key) },
                                    ]}
                                />
                            ))}
                        </ol>
                    )}

                    <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" disabled={room < 1} onClick={() => setBlocks([...section.blocks, newBlock()])}>
                            Add step
                        </Button>
                        <Button variant="secondary" size="sm" disabled={room < 6} onClick={() => setBlocks([...section.blocks.filter((b) => !isBlank(b.rep)), newIntervals()])}>
                            Add intervals
                        </Button>
                        {!cue && (
                            <Button variant="secondary" size="sm" onClick={() => setCue(true)}>
                                Add a cue
                            </Button>
                        )}
                    </div>

                    {cue && (
                        <Textarea
                            id={`${section.key}-cue`}
                            label="Cue"
                            rows={2}
                            placeholder="Relaxed shoulders, short quick steps."
                            value={section.detail}
                            onChange={(e) => onChange({ ...section, detail: e.target.value })}
                        />
                    )}

                    <SectionLength section={section} onChange={(minutes) => onChange({ ...section, minutes })} />

                    <div className="-mx-2 -mb-2 flex items-center border-t border-hairline pt-2">
                        <button type="button" aria-label="Move section up" disabled={!canMoveUp} onClick={() => onMove(-1)} className={ICON_BUTTON}>
                            <i className="fa-solid fa-arrow-up" aria-hidden="true" />
                        </button>
                        <button type="button" aria-label="Move section down" disabled={!canMoveDown} onClick={() => onMove(1)} className={ICON_BUTTON}>
                            <i className="fa-solid fa-arrow-down" aria-hidden="true" />
                        </button>
                        <button type="button" aria-label="Duplicate section" onClick={onCopy} className={ICON_BUTTON}>
                            <i className="fa-regular fa-copy" aria-hidden="true" />
                        </button>
                        <button type="button" aria-label="Remove section" onClick={onRemove} className={ICON_BUTTON}>
                            <i className="fa-solid fa-trash-can" aria-hidden="true" />
                        </button>
                        <Button variant="secondary" size="sm" className="ml-auto mr-2" onClick={onToggle}>
                            Done
                        </Button>
                    </div>
                </div>
            )}
        </li>
    )
}
