module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/tests/**/*.test.[jt]s?(x)'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  clearMocks: true,
  maxWorkers: 2,
  collectCoverageFrom: ['src/utils/**/*.ts', 'src/store/**/*.ts', 'src/services/**/*.ts'],
};
