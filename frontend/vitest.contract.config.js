import { defineConfig } from 'vitest/config';
// Contract tests drive the real frontend API client against a RUNNING backend (VITE_API_URL).
export default defineConfig({
  test: { environment: 'jsdom', globals: true, include: ['tests/contract/**/*.test.js'], testTimeout: 60000, hookTimeout: 60000 },
});
