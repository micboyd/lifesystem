/** How many deletes can be undone, newest first. Older ones fall off the bottom. */
export const UNDO_LIMIT = 20

/** Push onto a capped stack (newest last), dropping the oldest past `limit`. */
export function pushCapped<T>(stack: T[], item: T, limit = UNDO_LIMIT): T[] {
    const next = [...stack, item]
    return next.length > limit ? next.slice(next.length - limit) : next
}

/** Cmd+Z on a Mac, Ctrl+Z elsewhere — not with Shift (redo) or Alt. */
export function isUndoShortcut(
    e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>
): boolean {
    return (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z'
}

/**
 * True when the element takes text, so Cmd/Ctrl+Z belongs to it (native text
 * undo) rather than to undo-delete.
 */
export function isEditableTarget(el: EventTarget | null): boolean {
    if (!el || typeof (el as Element).closest !== 'function') return false
    const node = el as HTMLElement
    if (node.isContentEditable) return true
    return !!node.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"])'
    )
}
