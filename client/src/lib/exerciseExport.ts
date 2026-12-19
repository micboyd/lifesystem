/**
 * Exporting the exercise library — as JSON in the same shape "Import
 * exercises" takes (so a file can be pasted straight back in), or as CSV for a
 * spreadsheet. Both list every exercise in library order.
 */
import type { Exercise } from '../types'

export interface ExportedExercise {
    name: string
    description?: string
    muscleGroup?: string
    equipment?: string
    videoUrl?: string
}

function inOrder(exercises: Exercise[]): Exercise[] {
    return [...exercises].sort((a, b) => a.order - b.order)
}

/** Only the fields the import reads; blanks are left out. */
export function exercisesToJson(exercises: Exercise[]): ExportedExercise[] {
    return inOrder(exercises).map((e) => ({
        name: e.name,
        ...(e.description?.trim() ? { description: e.description } : {}),
        ...(e.muscleGroup?.trim() ? { muscleGroup: e.muscleGroup } : {}),
        ...(e.equipment?.trim() ? { equipment: e.equipment } : {}),
        ...(e.videoUrl?.trim() ? { videoUrl: e.videoUrl } : {}),
    }))
}

const CSV_COLUMNS = ['name', 'description', 'muscleGroup', 'equipment', 'videoUrl'] as const

/** One CSV field: quoted when it holds a comma, quote or line break. */
function csvField(value: string | undefined): string {
    const v = value ?? ''
    return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

/** RFC 4180 CSV with a header row and CRLF line endings. */
export function exercisesToCsv(exercises: Exercise[]): string {
    const rows = inOrder(exercises).map((e) => CSV_COLUMNS.map((c) => csvField(e[c])).join(','))
    return [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n'
}

/** Save text as a file through the browser. */
export function downloadText(text: string, fileName: string, type: string) {
    const url = URL.createObjectURL(new Blob([text], { type }))
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
}
