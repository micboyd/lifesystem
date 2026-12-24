/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'url'

export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: {
        // The judging code (goals, trends, day types, the weekly review) is
        // compiled from the shared package's source, so the page and the MCP
        // run the same functions and the client needs no separate build step.
        alias: {
            '@adminlife/shared/judging': fileURLToPath(new URL('../server/shared/src/judging', import.meta.url)),
        },
    },
    server: {
        proxy: {
            '/api': process.env.API_TARGET ?? 'http://localhost:5000',
        },
    },
    test: {
        environment: 'node',
        include: ['src/**/*.test.ts'],
    },
})
