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
        // Only zod-free files (judging/, the read views) are imported this way.
        alias: [{ find: /^@adminlife\/shared\/(.*)$/, replacement: `${fileURLToPath(new URL('../server/shared/src', import.meta.url))}/$1` }],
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
