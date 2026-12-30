import { defineConfig, devices } from "@playwright/test";

// BASE_URL=https://… npm run e2e   runs the same tests against the deployed site.
const live = process.env.BASE_URL;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 4,
  reporter: "list",
  expect: { timeout: 10_000 },
  use: { baseURL: live ?? "http://localhost:3100", locale: "uk-UA", timezoneId: "Europe/Kyiv", trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: live
    ? undefined
    : { command: "node node_modules/next/dist/bin/next start -p 3100", url: "http://localhost:3100/api/l/demo", reuseExistingServer: false, timeout: 60_000 },
});
