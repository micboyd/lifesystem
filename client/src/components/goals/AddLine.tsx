import { useState, type Ref } from 'react'
import { BarButton } from '../Blok'

/** The underlined "add" line used under lists on this page. */
export default function AddLine({
    placeholder,
    onAdd,
    inputRef,
}: {
    placeholder: string
    onAdd: (text: string) => Promise<unknown>
    inputRef?: Ref<HTMLInputElement>
}) {
    const [text, setText] = useState('')
    const [saving, setSaving] = useState(false)

    async function submit() {
        const t = text.trim()
        if (!t || saving) return
        setSaving(true)
        try {
            await onAdd(t)
            setText('')
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="mt-3 flex items-center gap-2 border-b border-neutral-300 pb-1 focus-within:border-neutral-900">
            <i
                className="fa-solid fa-plus w-9 text-center text-[12px] text-neutral-500"
                aria-hidden="true"
            />
            <input
                ref={inputRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        void submit()
                    }
                }}
                placeholder={placeholder}
                aria-label={placeholder.replace('…', '')}
                className="h-10 flex-1 bg-transparent text-[15px] outline-none placeholder:text-neutral-500"
            />
            {text.trim() && (
                <BarButton solid onClick={submit}>
                    {saving ? 'Adding…' : 'Add'}
                </BarButton>
            )}
        </div>
    )
}
