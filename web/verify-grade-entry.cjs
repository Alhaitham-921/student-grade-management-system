// Run after building the web app and worker. The fixture is isolated from user data.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { createInterface } = require("node:readline");

async function main() {
  const build = path.resolve(__dirname, "../build");
  const worker = fs.readdirSync(build).filter(name => name.startsWith("web-")).sort().reverse()
    .map(name => path.join(build, name, "sgms-worker.exe")).find(file => fs.existsSync(file));
  assert(worker, "请先构建网页端");
  const data = fs.mkdtempSync(path.join(build, "grade-entry-"));
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const baseURL = "http://127.0.0.1:" + port;
  const server = spawn(process.execPath, [path.join(__dirname, "server.mjs")], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", SGMS_DATA: data, SGMS_WORKER: worker, SGMS_DEMO: "1" },
    windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  });
  let browser;
  try {
    const lines = createInterface({ input: server.stdout });
    const [message] = await Promise.race([once(lines, "line"), once(server, "exit").then(() => { throw Error("测试服务启动失败"); })]);
    assert(message.includes(data));
    browser = await chromium.launch({ channel: process.env.SGMS_BROWSER || "msedge" });
    const admin = await browser.newContext({ baseURL });
    let csrf, revision;
    async function api(route, body) {
      const response = await admin.request.fetch("/api/" + route, {
        method: body ? "POST" : "GET", headers: { "x-csrf-token": csrf || "" }, data: body,
      });
      const result = await response.json();
      assert(!result.error, result.error);
      csrf = result.csrf ?? csrf;
      revision = result.revision ?? revision;
      return result;
    }
    const action = (op, params) => api("action/" + op, { params, revision });
    assert((await api("session")).testMode);
    await api("login", { username: "admin", password: "admin" });
    await action("password", { oldPassword: "admin", password: "GradeTest123" });
    await action("class", { id: -1, name: "录分测试班", inactive: false });
    await action("teacher", { id: "T0001", name: "张老师", course: "数学", password: "Teacher123" });
    for (const [id, name] of [["001", "张三"], ["002", "李四"]]) {
      await action("student", { id, name, classId: 0, teachers: ["T0001"] });
    }
    const page = await browser.newPage({ baseURL });
    await page.goto("/");
    await page.getByLabel("账号", { exact: true }).fill("T0001");
    await page.getByLabel("密码", { exact: true }).fill("Teacher123");
    await page.getByRole("button", { name: "登录" }).click();
    const missing = count => page.getByRole("button", { name: "未录入 " + count, exact: true });
    await page.getByLabel("班级", { exact: true }).selectOption("0");
    await missing(2).click();
    await page.getByRole("button", { name: "录入 / 修改", exact: true }).first().click();
    const form = page.getByRole("dialog");
    const score = form.getByRole("spinbutton");
    await form.getByLabel("考试名称").fill("期中");
    await score.fill("0");
    await form.getByRole("button", { name: "保存并录入下一位" }).click();
    await form.locator('option[value="002"]:checked').waitFor({ state: "attached" });
    assert.equal(await form.getByLabel("考试名称").inputValue(), "期中");
    await form.getByRole("button", { name: "关闭" }).click();
    await missing(1).waitFor();
    assert.deepEqual(await page.locator("tbody tr td:first-child").allTextContents(), ["002"]);
    await page.reload();
    await missing(1).click();
    assert.deepEqual(await page.locator("tbody tr td:first-child").allTextContents(), ["002"]);
    await missing(1).click();
    const openFirst = () => page.getByRole("row").filter({ hasText: "001" }).getByRole("button", { name: "录入 / 修改" }).click();
    await openFirst();
    await form.getByLabel("录入方式").selectOption("new");
    await form.getByLabel("考试名称").fill("期末");
    await score.fill("90");
    await form.getByRole("button", { name: "保存", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    await openFirst();
    const exams = form.getByLabel("选择考试");
    await exams.locator("option").first().waitFor({ state: "attached" });
    await exams.selectOption({ index: 0 });
    await score.fill("86");
    await form.getByRole("button", { name: "保存", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    const history = async () => (await (await page.request.get("/api/grade-trend", {
      params: { scope: "student", id: "001", course: "数学" },
    })).json()).data.map(p => [p.exam, p.score]);
    assert.deepEqual(await history(), [["期中", 86], ["期末", 90]]);
    await page.getByLabel("班级", { exact: true }).selectOption("0");
    const upload = text => page.locator('input[type="file"]').setInputFiles({
      name: "成绩.csv", mimeType: "text/csv", buffer: Buffer.from(text),
    });
    await upload("学号,姓名,科目,成绩\n001,错误姓名,数学,95\n002,李四,数学,78");
    await form.getByText("姓名不匹配").waitFor();
    assert.equal(await form.getByRole("button", { name: "确认导入" }).count(), 0);
    await form.getByRole("button", { name: "关闭" }).click();
    await upload("学号,姓名,科目,成绩\n001,张三,数学,95\n002,李四,数学,78");
    await form.getByText("已有成绩，不能覆盖").waitFor();
    await form.getByRole("checkbox").click();
    await form.getByRole("cell", { name: "更正已有成绩", exact: true }).waitFor();
    assert(await form.getByRole("checkbox").isChecked());
    await form.getByRole("button", { name: "确认导入" }).click();
    await form.waitFor({ state: "hidden" });
    await missing(0).waitFor();
    assert.deepEqual(await history(), [["期中", 86], ["期末", 95]]);
    const classTrend = await api("grade-trend?" + new URLSearchParams({ scope: "class", id: "0", course: "数学" }));
    assert.deepEqual(classTrend.data.map(p => [p.score, p.count]), [[86, 1], [95, 1], [86.5, 2]]);
    await openFirst();
    await form.getByLabel("录入方式").selectOption("new");
    await form.getByLabel("考试名称").fill("复测");
    await score.fill("95");
    await form.getByRole("button", { name: "保存", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    assert.deepEqual(await history(), [["期中", 86], ["期末", 95], ["复测", 95]]);
    const audit = (await api("audit")).data;
    assert.match(audit, /score-correction\tstudent=001 course=数学 before=0 after=86/);
    assert.match(audit, /score-correction\tstudent=001 course=数学 before=90 after=95/);
    await api("snapshot");
    for (const [id, course] of [["T0002","语文"],["T0003","英语"]])
      await action("teacher", { id, name: "测试教师", course, password: "Teacher123" });
    await action("student", { id: "001", name: "张三", classId: 0, teachers: ["T0001","T0002","T0003"] });
    for (const type of ["周测","月考","期中考","期末考"])
      await action("exam-round", { date: "2026-12-04", type });
    const rounds = (await api("snapshot")).data.rounds;
    const weekly = rounds.find(r => r.type === "周测");
    assert.deepEqual(new Set(weekly.courses), new Set(["数学","语文","英语"]));
    await page.reload();
    await page.getByLabel("考核轮次", { exact: true }).selectOption(String(weekly.id));
    await missing(2).waitFor();
    await openFirst();
    await score.fill("0");
    await form.getByRole("button", { name: "保存", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    await missing(1).waitFor();
    async function signedIn(username, password) {
      const context = await browser.newContext({ baseURL });
      const request = context.request;
      const session = await (await request.get("/api/session")).json();
      const login = await (await request.post("/api/login", { headers: { "x-csrf-token": session.csrf }, data: { username, password } })).json();
      assert(login.data);
      return { context, request, csrf: login.csrf };
    }
    const language = await signedIn("T0002", "Teacher123");
    const submit = async (client, params) => {
      const snapshot = await (await client.request.get("/api/snapshot")).json();
      return client.request.post("/api/action/grade", { headers: { "x-csrf-token": client.csrf },
        data: { revision: snapshot.revision, params } });
    };
    const entry = { id: "001", roundId: weekly.id, mode: "new", score: 81 };
    assert.equal((await submit(language, entry)).status(), 200);
    assert.equal((await submit(language, entry)).status(), 409);
    assert.equal((await language.request.get("/api/exam-radar?id=002")).status(), 403);
    const pupil = await signedIn("001", "001");
    assert.equal((await pupil.request.get("/api/exam-radar?id=002")).status(), 403);
    const pupilPage = await pupil.context.newPage();
    await pupilPage.goto("/");
    for (const viewer of [page, pupilPage]) {
      await viewer.getByRole("button", { name: "考核雷达图", exact: true }).click();
      await viewer.getByLabel("查看考核轮次").selectOption(String(weekly.id));
      await viewer.getByRole("img", { name: /本轮各科成绩雷达图/ }).waitFor();
      assert.deepEqual((await viewer.locator(".radar-values dd").allTextContents()).sort(), ["0 分","81 分","未录入"].sort());
      assert.equal(await viewer.locator(".radar-shape circle").count(), 2);
      await viewer.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(await viewer.locator(".radar-shape").evaluate(el => getComputedStyle(el).animationName), "none");
      await viewer.getByLabel("查看考核轮次").selectOption(String(rounds.find(r => r.type === "月考").id));
      assert.equal(await viewer.locator(".radar-shape circle").count(), 0);
    }
    const english = await signedIn("T0003", "Teacher123");
    assert.equal((await submit(english, { ...entry, score: 98 })).status(), 200);
    const languageHistory = await (await language.request.get("/api/grade-trend", {
      params: { scope: "student", id: "001", course: "语文" },
    })).json();
    const original = languageHistory.data.find(item => item.roundId === weekly.id);
    assert.equal((await submit(language, { id: "001", mode: "correct", record: original.record, score: 85 })).status(), 200);
    await pupilPage.setViewportSize({ width: 390, height: 844 });
    await pupilPage.emulateMedia({ reducedMotion: "no-preference" });
    await pupilPage.reload();
    await pupilPage.getByRole("button", { name: "打开导航" }).click();
    await pupilPage.getByRole("button", { name: "考核雷达图", exact: true }).click();
    await pupilPage.getByLabel("查看考核轮次").selectOption(String(weekly.id));
    await pupilPage.locator(".radar-shape polygon").waitFor();
    assert.equal(await pupilPage.locator(".radar-shape").evaluate(el => getComputedStyle(el).animationName), "radar-reveal");
    assert.deepEqual((await pupilPage.locator(".radar-values dd").allTextContents()).sort(), ["0 分","85 分","98 分"].sort());
    await pupilPage.screenshot({ path: path.join(data, "mobile-radar.png"), fullPage: true, animations: "disabled" });
    console.log("PASS: shared rounds, independent subjects, duplicate protection, zero and missing scores, teacher/student radar, reduced motion, scope isolation");
    console.log("PASS: zero score, next student, reload, historical correction, CSV preview and overwrite, audit");
  } finally {
    await browser?.close();
    server.kill();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
