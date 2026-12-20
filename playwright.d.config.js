import {defineConfig} from '@playwright/test';
export default defineConfig({testDir:'./tests/d-e2e',workers:1,timeout:60000,
  use:{baseURL:process.env.TEST_WEB_URL||'http://localhost:5173',browserName:'chromium'}});
