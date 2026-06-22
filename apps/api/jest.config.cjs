/** @type {import('jest').Config} */
module.exports = {
  rootDir: ".",
  moduleFileExtensions: ["ts", "js", "json"],
  forceExit: true,
  detectOpenHandles: true,
  // Caps heap per worker/project so Jest doesn't exhaust available RAM
  workerIdleMemoryLimit: "512MB",

  projects: [
    {
      displayName: "unit",
      preset: "ts-jest",
      testEnvironment: "node",
      rootDir: ".",
      testMatch: [
        "<rootDir>/src/**/*.spec.ts",
      ],
      testPathIgnorePatterns: [
        "<rootDir>/src/integration/",
        "<rootDir>/src/e2e/",
      ],
      // Isolate each module so memory is freed between test files
      transform: {
        "^.+\\.ts$": ["ts-jest", { isolatedModules: true }],
      },
    },
    {
      displayName: "integration",
      preset: "ts-jest",
      testEnvironment: "node",
      rootDir: ".",
      testMatch: [
        "<rootDir>/src/integration/**/*.spec.ts",
      ],
      maxWorkers: 1,
      // Critical: isolatedModules prevents ts-jest from holding the full
      // TypeScript program graph in memory across every integration test file
      transform: {
        "^.+\\.ts$": ["ts-jest", { isolatedModules: true }],
      },
    },
    ...(process.env.E2E_RUN === "true"
      ? [
          {
            displayName: "e2e",
            preset: "ts-jest",
            testEnvironment: "node",
            rootDir: ".",
            testMatch: [
              "<rootDir>/src/e2e/**/*.spec.ts",
            ],
            maxWorkers: 1,
            transform: {
              "^.+\\.ts$": ["ts-jest", { isolatedModules: true }],
            },
          },
        ]
      : []),
  ],
};
