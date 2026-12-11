import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['tests/**/*.test.ts'],maxWorkers:1,testTimeout:15000,hookTimeout:20000}});
