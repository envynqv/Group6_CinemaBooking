import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'tests/unit.test.js',
      'tests/integration.test.js',
      'tests/booking.db.test.js',
      'tests/booking.component.test.jsx',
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
