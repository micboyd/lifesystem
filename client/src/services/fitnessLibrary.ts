import api from './api'
import type { ApiResponse } from '../types'

/** Which part of the training library a backup covers. */
export type LibraryScope = 'strength' | 'conditioning' | 'both'

/**
 * How an import treats the library:
 * add — only what's new; merge — add new and update what's changed;
 * replace — the file becomes the library (also removes what isn't in it).
 */
export type ImportMode = 'add' | 'merge' | 'replace'

export type LibraryKind = 'exercises' | 'workouts' | 'categories' | 'sessions'

export type RowStatus = 'new' | 'changed' | 'same' | 'missing' | 'duplicate'

/** One item the import would touch, as the preview reports it. */
export interface PreviewRow {
    /** Send back in `exclude` to leave this row alone. */
    ref: string
    key: string
    name: string
    status: RowStatus
    /** Why it can't be left out, when it can't. */
    locked?: string
}

export interface ImportPreview {
    rows: Record<LibraryKind, PreviewRow[]>
    /** Whether the file covers the kind at all; a kind it doesn't is left alone. */
    provided: Record<LibraryKind, boolean>
    warnings: string[]
}

export interface ImportOutcome {
    tally: Record<LibraryKind, { added: number; updated: number; removed: number }>
    warnings: string[]
}

export async function exportLibrary(scope: LibraryScope): Promise<unknown> {
    const res = await api.get<ApiResponse<unknown>>('/fitness-library/export', { params: { scope } })
    return res.data.data
}

export async function previewLibraryImport(
    file: unknown,
    scope: LibraryScope
): Promise<ImportPreview> {
    const res = await api.post<ApiResponse<ImportPreview>>('/fitness-library/import/preview', {
        file,
        scope,
    })
    return res.data.data
}

export async function runLibraryImport(body: {
    file: unknown
    scope: LibraryScope
    mode: ImportMode
    exclude: Partial<Record<LibraryKind, string[]>>
    today: string
}): Promise<ImportOutcome> {
    const res = await api.post<ApiResponse<ImportOutcome>>('/fitness-library/import', body)
    return res.data.data
}

/** What a row does under a mode — mirrors the server's `actionFor`. */
export function actionFor(status: RowStatus, mode: ImportMode): 'add' | 'update' | 'remove' | 'keep' {
    if (status === 'new') return 'add'
    if (status === 'changed') return mode === 'add' ? 'keep' : 'update'
    if (status === 'missing' || status === 'duplicate') return mode === 'replace' ? 'remove' : 'keep'
    return 'keep'
}
