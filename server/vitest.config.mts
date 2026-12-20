import path from 'path'
import { defineConfig } from 'vitest/config'

// Tests run against shared's source, so they don't need `npm run build` in shared first.
export default defineConfig({
    resolve: {
        alias: { '@adminlife/shared': path.resolve(import.meta.dirname, 'shared/src/index.ts') },
    },
    // shared/ has its own tests (npm test --prefix shared).
    test: { exclude: ['**/node_modules/**', '**/dist/**', 'shared/**'] },
})
