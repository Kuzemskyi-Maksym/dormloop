import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

/** Every test works in its own dorm, so tests can run side by side, also on the live site. */
async function newDorm(page: Page, washers = 1) {
  const res = await page.request.post("/api/dorms", {
    data: { dormName: "E2E", laundryName: "E2E laundry", washers, dryers: 0 },
  });
  expect(res.ok()).toBeTruthy();
  const { dormId, secret } = (await res.json()) as { dormId: string; secret: string };
  const admin = await page.request.get(`/api/admin/${dormId}`, { headers: { "x-admin-secret": secret } });
  const code = ((await admin.json()) as { laundries: { code: string }[] }).laundries[0]!.code;
  return { dormId, secret, code };
}

/** A separate browser context is a separate phone: its own storage and its own identity. */
async function phone(browser: Browser, url: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(url);
  return page;
}
const machine = (page: Page, n = 1) => page.getByTestId(`machine-${n}`);

async function take(page: Page, room: string, programme = "30 хв", n = 1) {
  await machine(page, n).getByRole("button", { name: "Займаю" }).click();
  await page.getByText(programme, { exact: true }).click();
  await page.getByLabel("Номер кімнати").fill(room);
  await page.getByRole("button", { name: "Запустити таймер" }).click();
  await expect(machine(page, n)).toHaveAttribute("data-status", "busy");
}

test("two phones see each other's changes without reloading", async ({ page, browser }) => {
  const { code } = await newDorm(page);
  const [anna, bohdan] = await Promise.all([phone(browser, `/l/${code}`), phone(browser, `/l/${code}`)]);
  await expect(machine(bohdan)).toHaveAttribute("data-status", "free");

  await take(anna, "214");
  await expect(machine(bohdan)).toContainText("кімн. 214", { timeout: 5000 });
  await expect(machine(bohdan).getByRole("button")).toHaveCount(0);

  await bohdan.getByRole("button", { name: "Я наступний" }).click();
  await bohdan.getByLabel("Номер кімнати").fill("307");
  await bohdan.getByRole("dialog").getByRole("button", { name: "Я наступний" }).click();
  await expect(anna.getByTestId("queue-washer")).toContainText("кімн. 307", { timeout: 5000 });

  await machine(anna).getByRole("button", { name: "Звільнив" }).click();
  await expect(bohdan.getByTestId("called-alert")).toBeVisible({ timeout: 5000 });
  await expect(machine(anna)).toContainText("тримаємо для черги");
  await take(bohdan, "307");
  await expect(machine(anna)).toContainText("кімн. 307", { timeout: 5000 });
});

test("the owner is told when the wash ends", async ({ page, browser }) => {
  test.setTimeout(110_000);
  const { code } = await newDorm(page);
  const anna = await phone(browser, `/l/${code}`);
  await machine(anna).getByRole("button", { name: "Займаю" }).click();
  await anna.getByText("Інша", { exact: true }).click();
  await anna.getByLabel("Тривалість").fill("1");
  await anna.getByLabel("Номер кімнати").fill("214");
  await anna.getByRole("button", { name: "Запустити таймер" }).click();
  await expect(anna.getByTestId("done-alert")).toBeVisible({ timeout: 70_000 });
  await expect(anna).toHaveTitle(/Готово/);
  await machine(anna).getByRole("button", { name: "Забрав речі" }).click();
  await expect(machine(anna)).toHaveAttribute("data-status", "free");
  // Picking up my own laundry must not look as if somebody else had moved it.
  await anna.waitForTimeout(2000);
  await expect(anna.getByText("Твої речі переставили")).toHaveCount(0);
});

test("the server refuses to free somebody else's machine", async ({ page, browser }) => {
  const { code } = await newDorm(page);
  const anna = await phone(browser, `/l/${code}`);
  await take(anna, "214");
  const view = await (await page.request.get(`/api/l/${code}`)).json();
  const res = await page.request.post(`/api/l/${code}`, {
    headers: { "x-device-id": "somebody-else-entirely" },
    data: { type: "release", machineId: view.machines[0].id },
  });
  expect(res.status()).toBe(403);
  expect(await res.json()).toEqual({ error: "not_yours" });
});

test("an admin sets up a dorm, prints a poster and marks a machine as broken", async ({ page, browser }) => {
  await page.goto("/new");
  await page.getByLabel("Назва гуртожитку").fill("Гуртожиток тест");
  await page.getByLabel("Назва пральні").fill("Пральня, 2 поверх");
  await page.getByRole("button", { name: "Створити" }).click();
  await expect(page.getByRole("heading", { name: "Гуртожиток тест" })).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Постер/ }).click()]);
  expect((await readFile(await download.path())).subarray(0, 5).toString()).toBe("%PDF-");

  const resident = await phone(browser, (await page.getByRole("link", { name: "Сторінка пральні" }).getAttribute("href"))!);
  await page.getByTestId("admin-machine-1").getByRole("button", { name: "Зламалась" }).click();
  await expect(machine(resident)).toHaveAttribute("data-status", "broken", { timeout: 5000 });

  const stranger = await phone(browser, `${page.url().split("#")[0]}#wrong`);
  await expect(stranger.getByRole("heading", { name: "Посилання не підходить" })).toBeVisible();
});

test("the things board is shared by the dorm", async ({ page, browser }) => {
  const { code } = await newDorm(page);
  const [anna, bohdan] = await Promise.all([phone(browser, `/l/${code}/things`), phone(browser, `/l/${code}/things`)]);
  await anna.getByLabel("Яка річ").fill("Праска Tefal");
  await anna.getByLabel("Номер кімнати").fill("214");
  await anna.getByRole("button", { name: "Додати на дошку" }).click();
  await expect(bohdan.getByTestId("items-offer")).toContainText("Праска Tefal", { timeout: 5000 });
  await expect(bohdan.getByRole("button", { name: "Прибрати" })).toHaveCount(0);
  await anna.getByRole("button", { name: "Прибрати" }).click();
  await expect(bohdan.getByText("Праска Tefal")).toHaveCount(0, { timeout: 5000 });
});

test("the demo works in two tabs of one browser, in English", async ({ page, context }) => {
  await page.goto("/?lang=en");
  await page.getByRole("link", { name: "Try the demo" }).click();
  await expect(page.getByText("The residents are made up")).toBeVisible();
  const [second] = await Promise.all([context.waitForEvent("page"), page.getByRole("link", { name: "Open as a second phone" }).click()]);
  await expect(second.getByText("This is the second phone")).toBeVisible();
  // The live demo may be in use by a visitor, so only the harmless part is checked: separate identities.
  await expect(second.getByTestId("machine-4")).toBeVisible();
  const ids = await page.evaluate(() => [localStorage.getItem("dormloop.device"), localStorage.getItem("dormloop.device.2")]);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBeTruthy();
  expect(ids[0]).not.toBe(ids[1]);
});

test("the page still works when the browser blocks storage", async ({ page, browser }) => {
  const { code } = await newDorm(page);
  const context = await browser.newContext();
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", { get: () => { throw new DOMException("blocked", "SecurityError"); } });
  });
  const blocked = await context.newPage();
  await blocked.goto(`/l/${code}`);
  await take(blocked, "214");
  await expect(machine(blocked).getByRole("button", { name: "Звільнив" })).toBeVisible();
});

for (const path of ["/", "/new", "/l/demo", "/l/demo/things", "/l/nosuch1", "/admin/00000000-0000-4000-8000-000000000001#demo"]) {
  test(`fits a small phone without errors: ${path}`, async ({ page }) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("404")) problems.push(m.text());
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(problems).toEqual([]);
  });
}
