import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Request } from "@playwright/test";
import { analyze } from "../src/lib/analysis";
import { advancedScope } from "../src/server/advanced-scope";
import { extractDocument } from "../src/server/documents";
import { expect, test } from "./browser";

const fixtures = resolve("tests/fixtures/documents");

test("파일 GPT 검사는 동의 후 문서의 본문과 입력 방식만 전달한다", async ({
  page,
}) => {
  const buffer = await readFile(resolve(fixtures, "korean.docx"));
  const filename = "student-privacy-marker-7185.docx";
  const expected = (await extractDocument(buffer, filename)).text;
  const requests: Request[] = [];
  await page.route("**/api/advanced/", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { available: true, accessRequired: false },
      });
    const body = route.request().postDataJSON();
    const report = analyze(body.text, body.options);
    return route.fulfill({
      json: {
        report,
        collection: { statistics: "skipped", retention: "not_requested" },
        model: "gpt-fixture",
        eligible: report.counts.eligible,
        reviewedIds: advancedScope(report).map((sentence) => sentence.id),
        notes: [],
      },
    });
  });
  await page.goto("/advanced/");
  page.on("request", (request) => {
    if (request.method() === "POST") requests.push(request);
  });
  const draft = "파일과 무관한 이전 초안입니다.";
  await page.getByRole("textbox", { name: "본문", exact: true }).fill(draft);
  await page.getByLabel("본문을 가져올 문서").setInputFiles({
    name: filename,
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer,
  });
  const consent = page.getByRole("button", {
    name: "동의하고 파일 GPT 검사",
    exact: true,
  });
  await expect(consent).toHaveAccessibleDescription(/미국 OpenAI/);
  await expect(consent).toBeEnabled();
  expect(requests).toHaveLength(0);

  const [imported] = await Promise.all([
    page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/import/",
    ),
    consent.click(),
  ]);
  expect(imported.ok()).toBe(true);
  expect((await imported.json()).text).toBe(expected);
  await expect(
    page.getByRole("heading", { name: "검사 결과", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "GPT 심화 설명 결과" }),
  ).toBeVisible();
  expect(requests.map((request) => request.url())).toEqual([
    new URL("/api/import/", page.url()).href,
    new URL("/api/advanced/", page.url()).href,
  ]);
  expect(requests[0].headers()["x-document-extension"]).toBe("docx");
  expect(requests[0].postDataBuffer()?.equals(buffer)).toBe(true);
  expect(requests[1].headers()["content-type"]).toContain("application/json");
  expect(requests[1].postDataJSON()).toMatchObject({
    text: expected,
    consent: true,
    includeReport: true,
    collection: { inputMethod: "docx", retainContent: false },
  });
  expect(requests[1].postData()).not.toContain("student-privacy-marker-7185");
  expect(requests[1].postData()).not.toContain(draft);
});

for (const ext of ["docx", "hwpx", "pdf", "hwp", "doc"]) {
  test(
    ext + " 파일 바로 검사 후 수정한 본문을 사본에서 다시 읽는다",
    async ({ page }) => {
      const name = "korean." + ext;
      const path = resolve(fixtures, name);
      const before = (await extractDocument(await readFile(path), name)).text;
      const after = before.replace("첫 문단입니다.", "첫 문단을 검토했습니다.");
      expect(after).not.toBe(before);
      const preserve = ext === "docx" || ext === "hwpx";
      const paths: string[] = [];
      const fileExtensions: (string | undefined)[] = [];
      await page.goto("/basic/");
      const origin = new URL(page.url()).origin;
      page.on("request", (request) => {
        if (request.method() !== "POST") return;
        const url = new URL(request.url());
        paths.push(url.origin === origin ? url.pathname : url.href);
        if (url.pathname === "/api/import/")
          fileExtensions.push(request.headers()["x-document-extension"]);
      });

      await page.getByLabel("본문을 가져올 문서").setInputFiles(path);
      const direct = page.getByRole("button", {
        name: "파일 바로 검사",
        exact: true,
      });
      await expect(direct).toBeEnabled();
      expect(paths).toEqual([]);
      await direct.click();
      await expect(
        page.getByRole("heading", { name: "검사 결과", exact: true }),
      ).toBeVisible();
      expect(paths).toEqual(["/api/import/", "/api/check/"]);
      expect(fileExtensions).toEqual([ext]);
      await page
        .getByRole("button", { name: "글 수정하기", exact: true })
        .click();
      const editor = page.getByRole("textbox", { name: "본문", exact: true });
      await expect(editor).toHaveValue(before);
      await editor.fill(after);
      expect(paths).toHaveLength(2);
      const downloadEvent = page.waitForEvent("download");
      await page
        .getByRole("button", {
          name: preserve ? "원본 서식으로 다운로드" : "본문 DOCX 다운로드",
          exact: true,
        })
        .click();
      const downloaded = await downloadEvent;
      const downloadName = downloaded.suggestedFilename();
      const downloadPath = await downloaded.path();
      expect(downloadName.toLowerCase()).toMatch(
        new RegExp("\\." + (preserve ? ext : "docx") + "$"),
      );
      expect(downloadPath).toBeTruthy();
      const revision = await extractDocument(
        await readFile(downloadPath!),
        downloadName,
      );
      expect(revision.text).toBe(after);
      expect(paths).toEqual(["/api/import/", "/api/check/", "/api/revision/"]);
    },
  );
}

test("파일 바로 검사를 취소하거나 스캔본 추출이 실패해도 입력 중인 초안을 보존한다", async ({
  page,
}) => {
  const draft = "파일과 별도로 입력했던 초안입니다.";
  const gate = Promise.withResolvers<void>();
  await page.route("**/api/import/", async (route) => {
    if (route.request().headers()["x-document-extension"] === "docx") {
      await gate.promise;
      return route.fulfill({
        json: { text: "취소된 응답의 첫 문단입니다.", warnings: [] },
      });
    }
    return route.continue();
  });
  const checks: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      ["/api/check/", "/api/advanced/", "/api/revision/"].includes(path)
    ) {
      checks.push(path);
    }
  });
  try {
    await page.goto("/basic/");
    const editor = page.getByRole("textbox", { name: "본문", exact: true });
    const file = page.getByLabel("본문을 가져올 문서");
    const direct = page.getByRole("button", {
      name: "파일 바로 검사",
      exact: true,
    });
    await editor.fill(draft);
    await file.setInputFiles(resolve(fixtures, "korean.docx"));
    await direct.click();
    const progress = page.getByRole("region", { name: "과제 검사 중" });
    await expect(progress.getByRole("status")).toHaveText(
      /파일에서 검사할 본문/,
    );
    await progress.getByRole("button", { name: "검사 취소" }).click();
    await expect(editor).toHaveValue(draft);
    gate.resolve();
    await file.setInputFiles(resolve(fixtures, "image-only.pdf"));
    await direct.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "OCR",
    );
    await expect(editor).toHaveValue(draft);
    await expect(progress).toHaveCount(0);
    expect(checks).toEqual([]);
  } finally {
    gate.resolve();
  }
});
