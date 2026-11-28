import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5172",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command: "npm --prefix ../backend run start:e2e",
      url: "http://localhost:3100/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { ARENA_MOCK_DELAY_MS: "220" },
    },
    {
      command: "npm run dev -- --host localhost --port 5172 --strictPort",
      url: "http://localhost:5172",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: { VITE_API_URL: "http://localhost:3100" },
    },
  ],
})
