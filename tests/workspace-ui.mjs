import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createStore } from "../apps/workspace/lib/store.mjs";
import { createIdentity } from "../apps/workspace/lib/identity.mjs";

// Isolated metadata and test account; this suite never calls a cloud provider.
const root = process.cwd(),
  base = "http://127.0.0.1:4184";
const output = path.join(root, ".qa/screenshots/workspace-ui");
await mkdir(output, { recursive: true });
const fixture = await mkdtemp(path.join(root, ".qa/workspace-ui-"));
const env = {
  ...process.env,
  NODE_ENV: "development",
  CHOIR_TEST_BUILD: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  LOCAL_REVIEW: "false",
  CHOIR_STORAGE: "local",
  CHOIR_LOCAL_DATA: fixture,
  BETTER_AUTH_URL: base,
  BETTER_AUTH_SECRET: "workspace-ui-isolated-test-secret-01234567890",
  COS_BUCKET: "choir-fixture-1250000000",
  COS_REGION: "ap-guangzhou",
  COS_SECRET_ID: "fixture-id",
  COS_SECRET_KEY: "fixture-secret",
  MAKERS_PROJECT_ID: "",
  MAKERS_API_TOKEN: "",
  CHOIR_AGENT_CHANNEL_PROBE: "1",
};
const store = createStore(env),
  identity = createIdentity(store);
await identity.provision({
  email: "design@example.test",
  username: "designtest",
  name: "团务管理员",
  password: "Design-test-only-928!",
  department: "operations",
  validUntil: "2099-01-01",
  admin: true,
});
const filenames = [
  "2026 春季音乐会筹备清单.pdf",
  "换届交接指南.docx",
  "排练场地与设备使用说明.pdf",
  "2026 学年团务工作计划.xlsx",
  "音乐会宣传物料规范.pdf",
  "Never Enough.mscz",
  "长文件名测试：排练记录与现场工作总结以及下一学年团务交接事项说明（最终修订版本）.pdf",
];
for (let i = 0; i < filenames.length; i++) {
  const id = `design-${i}`;
  await store.put(`resources/${id}`, {
    id,
    title: filenames[i],
    filename: filenames[i],
    category: i === 5 ? "score" : i === 1 ? "handbook" : "archive",
    department: "all",
    bytes: (2.4 + i / 10) * 1024 * 1024,
    updated: `2026-10-${String(28 - i).padStart(2, "0")}T08:00:00.000Z`,
    summary:
      i === 1
        ? "面向新一届团委成员的交接指南，包含各岗位职责、工作流程与注意事项。"
        : "节目确认、排练统筹与现场分工。",
    previewMode: "none",
    version: "",
    year: "",
    mime: "application/octet-stream",
    automaticKeywords:
      i === 1
        ? [
            { id: "word-handover", value: "换届" },
            { id: "word-guide", value: "交接" },
            { id: "word-team", value: "团务" },
          ]
        : [],
  });
  await store.put(`ready/${id}`, { at: "fixture" });
}
const server = spawn(
  process.execPath,
  [
    path.join(root, "node_modules/next/dist/bin/next"),
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "4184",
  ],
  {
    cwd: path.join(root, "apps/workspace"),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "",
  browser;
server.stdout.on("data", (x) => (logs += x));
server.stderr.on("data", (x) => (logs += x));
const checks = [],
  firstRows = [];
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(base + "/login")).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  assert(ready, logs.slice(-2000));
  browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : undefined),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  // Reject any accidental external resource request in this interface-only test.
  await context.route(/^https:\/\//, (route) => route.abort());
  const page = await context.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/login");
  await page.screenshot({ path: path.join(output, "login-desktop.png") });
  await page.getByLabel("账号或邮箱", { exact: true }).fill("designtest");
  await page.getByLabel("密码", { exact: true }).fill("Design-test-only-928!");
  await page.getByRole("button", { name: "登录工作区 →" }).click();
  await page.waitForURL(base + "/");
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    for (const route of [
      "/",
      "/library",
      "/scores",
      "/handbook",
      "/tools",
      "/admin/resources",
      "/security",
      "/admin/agent-channel",
    ]) {
      await page.goto(base + route, { waitUntil: "networkidle" });
      assert.equal(
        await page.locator("h1").count(),
        1,
        `${route}: one functional title`,
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `${route}: horizontal overflow at ${width}`,
      );
      if (["/", "/library", "/scores", "/handbook"].includes(route)) {
        const y = (await page.locator(".library-row").first().boundingBox()).y;
        assert(
          y < (width < 768 ? 400 : 430),
          `${route}: first file too low at ${width}: ${y}`,
        );
        firstRows.push({ width, route, y });
      }
      if (route === "/library") {
        assert.equal(await page.locator(".library-row").count(), 7);
        await page
          .getByRole("button", {
            name: "查看详情 换届交接指南.docx",
            exact: true,
          })
          .click();
        await page
          .getByRole("button", { name: "修改关键词 换届", exact: true })
          .waitFor();
        if (width === 390 || width === 1440)
          await page.screenshot({
            path: path.join(output, `library-${width}.png`),
            fullPage: true,
          });
      } else if (width === 390 || width === 1440)
        await page.screenshot({
          path: path.join(
            output,
            `${route === "/" ? "home" : route.slice(1).replaceAll("/", "-")}-${width}.png`,
          ),
          fullPage: true,
        });
      if (route === "/admin/resources") {
        if (width >= 768)
          assert.equal(
            await page.locator('.sidebar a[aria-current="page"]').innerText(),
            "资料管理",
          );
        else {
          await page.getByRole("button", { name: "打开工作区导航" }).click();
          assert.equal(
            await page
              .getByRole("dialog")
              .locator('a[aria-current="page"]')
              .innerText(),
            "资料管理",
          );
          await page.keyboard.press("Escape");
          assert(
            await page
              .getByRole("button", { name: "打开工作区导航" })
              .evaluate((el) => el === document.activeElement),
          );
        }
      }
    }
  }
  checks.push(
    "8 routes at 360/390/768/1440px: one heading, no overflow, first file near the top, correct management selection, mobile navigation Escape/focus",
  );
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(base + "/library");
    const first = page.locator(".library-row").first();
    await first.waitFor();
    const before = (await first.boundingBox()).y;
    const boxes = page.getByRole("checkbox");
    await boxes.first().check();
    assert(
      Math.abs((await first.boundingBox()).y - before) < 1,
      "batch actions must not push the list down",
    );
    for (let i = 1; i < 6; i++) await boxes.nth(i).check();
    await page.getByText("已选 6 项", { exact: true }).waitFor();
    assert(await page.getByRole("button", { name: "下载所选 ↓" }).isVisible());
    await boxes.nth(6).check();
    await page.getByText("已选 7 项", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "下载所选 ↓" }).count(), 0);
    await page.screenshot({
      path: path.join(output, `batch-${width}.png`),
      fullPage: true,
    });
    await page.getByRole("button", { name: "取消选择" }).click();
    assert(await boxes.nth(6).isEnabled());
  }
  checks.push(
    "bulk toolbar stays in place at mobile/desktop widths; six-item limit is explicit and enforced",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const more = page.getByLabel(`更多操作 ${filenames[0]}`, { exact: true });
  assert.equal(
    await page
      .getByRole("button", { name: `删除文件 ${filenames[0]}`, exact: true })
      .count(),
    0,
  );
  await more.click();
  await page
    .getByRole("button", { name: `删除文件 ${filenames[0]}`, exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("heading", { name: "删除这份资料？" })
    .waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "取消", exact: true })
    .click();
  assert(await more.evaluate((el) => el === document.activeElement));
  await more.click();
  await page.keyboard.press("Escape");
  assert.equal(await more.evaluate((el) => el.parentElement.open), false);
  checks.push(
    "deletion stays in overflow, requires confirmation, supports cancel and keyboard focus return",
  );
  await page.goto(base + "/");
  await page.getByLabel("搜索资料", { exact: true }).fill("交接");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await page.waitForURL(/\/library\?q=/);
  await page.getByText("搜索结果 · 2 份", { exact: true }).waitFor();
  assert.equal(await page.locator(".library-row").count(), 2);
  await page.getByLabel("搜索资料", { exact: true }).fill("没有这个资料");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await page
    .getByRole("heading", { name: "没有找到匹配资料", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "查看全部资料", exact: true }).click();
  await page.getByText("全部资料 · 7 份", { exact: true }).waitFor();
  assert.equal(await page.locator(".library-row").count(), 7);
  await store.delete("ready/design-1");
  await page.goto(base + "/handbook");
  await page
    .getByRole("heading", { name: "还没有归档资料", exact: true })
    .waitFor();
  assert(
    await page
      .locator(".empty")
      .getByRole("link", { name: "上传文件", exact: true })
      .isVisible(),
  );
  checks.push(
    "home search transfers the query, no-result search can reset, empty collection offers upload",
  );
  await page.goto(base + "/admin/resources");
  const fileInput = page.getByLabel("选择文件", { exact: true });
  const file = {
    name: "新音乐会海报.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(2048),
  };
  await fileInput.setInputFiles(file);
  assert.equal(
    await page.getByLabel("文件名称", { exact: true }).inputValue(),
    "新音乐会海报",
  );
  await page.screenshot({
    path: path.join(output, "upload-selected-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "移除所选文件" }).click();
  assert.equal(await page.getByLabel("文件名称", { exact: true }).count(), 0);
  await fileInput.setInputFiles(file);
  let releaseAuthorization, releasePut, releaseSaving;
  const authorized = new Promise((r) => (releaseAuthorization = r)),
    put = new Promise((r) => (releasePut = r)),
    saving = new Promise((r) => (releaseSaving = r));
  await page.route(base + "/api/admin/uploads", async (route) => {
    if (route.request().postDataJSON().uploadId) {
      await saving;
      await route.fulfill({
        status: 201,
        json: {
          id: "interface-only",
          documentVersion: "interface-only",
          generation: { state: "unsupported" },
        },
      });
    } else {
      await authorized;
      await route.fulfill({
        json: {
          uploadId: "interface-only",
          url: "https://choir-fixture-1250000000.cos.ap-guangzhou.myqcloud.com/interface-only.png",
          headers: {
            "Content-Type": "application/octet-stream",
            "x-cos-forbid-overwrite": "true",
          },
        },
      });
    }
  });
  await page.route(
    "https://choir-fixture-1250000000.cos.ap-guangzhou.myqcloud.com/interface-only.png",
    async (route) => {
      await put;
      await route.fulfill({ status: 200, body: "" });
    },
  );
  await page.getByRole("button", { name: "上传", exact: true }).click();
  await page
    .getByRole("status")
    .getByText("正在准备上传…", { exact: true })
    .waitFor();
  assert(await fileInput.isDisabled());
  releaseAuthorization();
  await page
    .getByRole("status")
    .getByText(/正在上传 \d+%/)
    .waitFor();
  releasePut();
  await page
    .getByRole("status")
    .getByText("正在核对并保存…", { exact: true })
    .waitFor();
  await page.screenshot({
    path: path.join(output, "upload-saving-mobile.png"),
    fullPage: true,
  });
  releaseSaving();
  await page.getByText("上传完成", { exact: true }).waitFor();
  assert(
    await page
      .getByRole("link", { name: "查看这份资料", exact: true })
      .isVisible(),
  );
  checks.push(
    "custom file picker, filename initialization, clear/reselect, authorization/transfer/saving/completed states and disabled busy controls",
  );
  for (let i = 0; i < 16; i++) {
    const id = `pagination-${i}`;
    await store.put(`resources/${id}`, {
      id, filename: `分页资料 ${i}.pdf`, category: "archive", department: "all",
      bytes: 100, updated: "2026-01-01T00:00:00.000Z",
      summary: "", automaticKeywords: [{ id: "topic", value: `分页关键词 ${i}` }],
    });
    await store.put(`ready/${id}`, {});
  }
  let releaseIndex;
  const waitForIndex = new Promise(resolve => { releaseIndex = resolve; });
  const cards = url => url.pathname === "/api/resources" && url.searchParams.get("view") === "cards";
  await page.route(cards, async route => {
    await waitForIndex;
    await route.continue();
  });
  await page.goto(base + "/library");
  await page.getByRole("heading", { name: "资料档案", exact: true }).waitFor();
  assert(await page.getByRole("searchbox", { name: "搜索资料", exact: true }).isVisible());
  assert.equal(await page.locator(".library-row").count(), 0);
  releaseIndex();
  await page.getByText("全部资料 · 22 份", { exact: true }).waitFor();
  assert.equal(await page.locator(".library-row").count(), 20);
  await page.getByRole("button", { name: "加载更多资料" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".library-row").length === 22);
  await page.getByRole("searchbox", { name: "搜索资料", exact: true }).fill("分页关键词 15");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await page.getByText("搜索结果 · 1 份", { exact: true }).waitFor();
  let releaseDetail;
  const waitForDetail = new Promise(resolve => { releaseDetail = resolve; });
  await page.route("**/api/resources/pagination-15", async route => {
    await waitForDetail;
    await route.continue();
  });
  await page.getByRole("button", { name: "查看详情 分页资料 15.pdf", exact: true }).click();
  await page.getByText("正在加载详情…", { exact: true }).waitFor();
  releaseDetail();
  await page.getByRole("button", { name: "修改关键词 分页关键词 15", exact: true }).waitFor();
  checks.push("the library shell renders before its request, lists paginate, search reaches beyond the first page, and detail loads on expansion");
  assert.deepEqual(errors, []);
  await writeFile(
    path.join(root, ".qa/workspace-ui-results.json"),
    JSON.stringify({ checks, firstRows, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, firstRows, errors }, null, 2));
} catch (error) {
  console.error(logs.slice(-2500));
  throw error;
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  server.stdout.destroy();
  server.stderr.destroy();
  server.unref();
}
