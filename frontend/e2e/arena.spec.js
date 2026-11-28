import { expect, test } from "@playwright/test"

test("a prompt streams both answers and lands on the global card", async ({ page }) => {
  await page.goto("/")

  await expect(page.getByRole("heading", { name: /model arena/i })).toBeVisible()

  await page.getByTestId("composer-input").fill("Why does a retry need an idempotency key?")
  await page.getByTestId("send-battle").click()

  await expect(page.getByTestId("live-bout")).toBeVisible()
  await expect(page.locator(".live-corner__stream").first()).toContainText("[mock Cohere]")
  await expect(page.locator(".live-corner__stream").nth(1)).toContainText("[mock Groq]")

  await expect(page.getByRole("region", { name: /judges' scorecard/i })).toBeVisible()
  await expect(page.getByText("Winner", { exact: true })).toBeVisible()

  await page.getByTestId("leaderboard-open").click()
  const board = page.getByTestId("leaderboard-panel")
  await expect(board).toBeVisible()
  await expect(board.locator(".board__table tbody tr")).toHaveCount(2)
  await expect(board).toContainText("Cohere")
  await expect(board).toContainText("Groq")

  // The public card never exposes prompt text.
  await expect(board).not.toContainText("idempotency")
})

test("a short prompt is rejected before a provider call", async ({ page }) => {
  await page.route("**/api/battle/stream", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "problem must be a non-empty string", code: "INVALID_PROMPT" }),
    })
  })
  await page.route("**/api/invoke", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "problem must be a non-empty string", code: "INVALID_PROMPT" }),
    })
  })

  await page.goto("/")
  await page.getByTestId("composer-input").fill(" ")
  await expect(page.getByTestId("send-battle")).toBeDisabled()
})
