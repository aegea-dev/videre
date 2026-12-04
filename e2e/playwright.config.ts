import { defineConfig, devices } from "@playwright/test";

// Every test runs in Chromium and in Firefox: on Linux these are the two
// browsers people open the gallery in, and they differ in what they decode
// and allow (Firefox has no clipboard permissions to grant, for one).
const viewport = { width: 1280, height: 900 };

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["html", { open: "never" }], ["line"]],
  use: {
    headless: true,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport } },
    // Headless Firefox without a GPU has no WebGL, even with
    // webgl.force-enabled (tried), so the MapLibre tests skip there and
    // run in Chromium; the map grid's tests run in both.
    { name: "firefox", use: { ...devices["Desktop Firefox"], viewport } }
  ]
});
