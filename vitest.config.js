import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/unit.test.js',
      'tests/integration.test.js',
      'tests/booking.db.test.js',
      'tests/auth.db.test.js',
      'tests/security.db.test.js',
      'tests/booking.component.test.jsx',
      'tests/account.component.test.jsx',
      'tests/api.client.test.js',
      'tests/task-b03.db.test.js',
      'tests/task-d.db.test.js',
    ],
    coverage: {
      include: ['services/api/src/**/*.js'],
      reporter: ['text', 'html'],
      thresholds: {lines: 60},
    },
  },
});
