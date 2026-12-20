import path from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
    resolve: { alias: { '@adminlife/shared': path.resolve(import.meta.dirname, '../server/shared/src/index.ts') } },
})
