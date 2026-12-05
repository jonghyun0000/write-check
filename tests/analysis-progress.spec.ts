import { expect, test } from "./browser";
import { analyze } from "../src/lib/analysis";

const draft =
  "도서관에서 소음과 좌석 위치를 기록했다. 이번 조사에서는 창가와 복도의 차이를 살펴보았다.";
const skipped = { statistics: "skipped", retention: "not_requested" };

test("GPT 분석에서 기본 점검으로 넘어가도 경과 초가 이어지고 완료 시 결과를 연다", async ({
  page,
}) => {
  const advancedGate = Promise.withResolvers<void>();
  const basicGate = Promise.withResolvers<void>();
  await page.route("**/api/advanced/", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: { available: true, accessRequired: false },
      });
    }
    await advancedGate.promise;
    return route.fulfill({
      status: 503,
      json: { error: "연결을 복구하고 있습니다." },
    });
  });
  await page.route("**/api/check/", async (route) => {
    await basicGate.promise;
    const body = route.request().postDataJSON();
    return route.fulfill({
      json: { report: analyze(body.text, body.options), collection: skipped },
    });
  });

  try {
    await page.goto("/advanced/");
    await page.getByRole("textbox", { name: "본문", exact: true }).fill(draft);
    await page.clock.install();
    await page.getByRole("button", { name: "동의하고 GPT 분석하기" }).click();

    const screen = page.getByRole("region", { name: "과제 검사 중" });
    const timer = screen.getByRole("timer", { name: "경과 시간" });
    await expect(screen.getByRole("heading")).toBeFocused();
    await expect(screen.getByRole("status")).toHaveText(
      "GPT 고급 분석 결과를 기다리고 있습니다.",
    );
    await expect(timer).toHaveAttribute("aria-live", "off");
    await expect(timer).toBeInViewport();
    await expect(
      screen.getByRole("button", { name: "검사 취소" }),
    ).toBeInViewport();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(26_000);
    expect(Number((await timer.textContent())?.replace("초", ""))).toBeLessThan(
      26,
    );
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect
      .poll(async () => Number((await timer.textContent())?.replace("초", "")))
      .toBeGreaterThanOrEqual(26);
    await expect(screen.getByText(/아직 처리 중입니다/)).toBeVisible();

    advancedGate.resolve();
    await expect(screen.getByRole("status")).toHaveText(/같은 글로 기본 점검/);
    expect(
      Number((await timer.textContent())?.replace("초", "")),
    ).toBeGreaterThanOrEqual(26);
    await page.clock.fastForward(3_000);
    await expect
      .poll(async () => Number((await timer.textContent())?.replace("초", "")))
      .toBeGreaterThanOrEqual(29);
    basicGate.resolve();
    await expect(
      page.getByRole("heading", { name: "검사 결과", exact: true }),
    ).toBeVisible();
    await expect(screen).toHaveCount(0);
  } finally {
    advancedGate.resolve();
    basicGate.resolve();
  }
});

test("기본 점검을 키보드로 취소하고 원문으로 다시 검사할 수 있다", async ({
  page,
}) => {
  const firstGate = Promise.withResolvers<void>();
  let calls = 0;
  await page.route("**/api/check/", async (route) => {
    const body = route.request().postDataJSON();
    calls++;
    if (calls === 1) await firstGate.promise;
    return route.fulfill({
      json: { report: analyze(body.text, body.options), collection: skipped },
    });
  });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/basic/");
    const editor = page.getByRole("textbox", { name: "본문", exact: true });
    const submit = page.getByRole("button", {
      name: "문장 점검하기",
      exact: true,
    });
    await editor.fill(draft);
    await submit.click();
    const screen = page.getByRole("region", { name: "과제 검사 중" });
    await expect(screen.getByRole("status")).toHaveText(
      "문장별 기본 점검 결과를 기다리고 있습니다.",
    );
    expect(
      await screen.evaluate(
        (node) => node.getAnimations({ subtree: true }).length,
      ),
    ).toBe(0);
    await expect(screen.getByRole("heading")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      screen.getByRole("button", { name: "검사 취소" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(screen).toHaveCount(0);
    await expect(editor).toHaveValue(draft);
    firstGate.resolve();
    await submit.click();
    await expect(
      page.getByRole("heading", { name: "검사 결과", exact: true }),
    ).toBeVisible();
    expect(calls).toBe(2);
  } finally {
    firstGate.resolve();
  }
});
