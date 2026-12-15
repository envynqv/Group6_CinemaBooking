import {defineConfig} from '@playwright/test';export default defineConfig({testDir:'./tests/e2e',use:{baseURL:process.env.TEST_WEB_URL||'http://localhost:5173'},timeout:60000});
