/** @type {import('jest').Config} */
module.exports = {
  rootDir: ".",
  moduleFileExtensions: ["ts", "js", "json"],
  forceExit: true,
  detectOpenHandles: true,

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
          },
        ]
      : []),
  ],
};
