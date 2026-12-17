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
    function gradeViews(page) {
      const options = page.getByLabel("查看内容");
      const tabs = page.getByRole("group", { name: "成绩视图" });
      return {
        inputValue: () => options.inputValue(),
        selectOption: async value => {
          await options.waitFor({ state: "attached" });
          if (await options.isVisible()) return options.selectOption(value);
          const label = await options.locator('option[value="' + value + '"]').innerText();
          await tabs.getByRole("button", { name: label.trim(), exact: true }).click();
        },
      };
    }
    async function openNav(page, name) {
      await page.locator(".workspace > header").waitFor();
      const toggle = page.getByRole("button", { name: "打开导航" });
      if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
      await page.getByRole("navigation", { name: "主导航" }).getByRole("button", { name, exact: true }).click();
    }
    const openRadar = async (page, teacher = false) => {
      await openNav(page, "成绩分析");
      if (teacher) await page.getByRole("button", { name: "学生", exact: true }).click();
      await page.getByRole("button", { name: "考核雷达图", exact: true }).click();
    };
    const adminPage = await admin.newPage();
    const pageErrors = [];
    adminPage.on("pageerror", error => pageErrors.push(error.message));
    await adminPage.goto("/");
    for (const width of [1440, 900, 390]) {
      await adminPage.setViewportSize({ width, height: 900 });
      await adminPage.getByRole("heading", { name: "工作台", exact: true }).waitFor();
      await adminPage.getByRole("heading", { name: "成绩分布", exact: true }).waitFor();
      assert(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "首页横向溢出 " + width);
      if (width === 1440) await adminPage.screenshot({ path: path.join(data, "workspace-home.png"), fullPage: true });
    }
    await adminPage.setViewportSize({ width: 1440, height: 900 });
    for (const label of ["学生管理", "教师管理", "班级管理", "考试管理", "学生成绩档案", "系统管理", "账号设置"]) {
      await adminPage.getByRole("navigation").getByRole("button", { name: label, exact: true }).click();
      await adminPage.getByRole("heading", { name: label, exact: true }).waitFor();
      assert(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + "横向溢出");
    }
    assert.deepEqual(pageErrors, []);
    await adminPage.getByRole("navigation").getByRole("button", { name: "成绩查询", exact: true }).click();
    const adminPanel = adminPage.getByRole("region", { name: "成绩查询面板" });
    const adminView = gradeViews(adminPage);
    assert.equal(await adminView.inputValue(), "details");
    await adminView.selectOption("statistics");
    await adminPanel.getByText("请选择统计科目。").waitFor();
    await adminView.selectOption("details");
    await adminPanel.getByRole("columnheader", { name: "学号" }).waitFor();
    await adminPage.close();
    const page = await browser.newPage({ baseURL });
    await page.goto("/");
    await page.getByLabel("账号", { exact: true }).fill("T0001");
    await page.getByLabel("密码", { exact: true }).fill("Teacher123");
    await page.getByRole("button", { name: "登录" }).click();
    await page.getByRole("heading", { name: "工作台", exact: true }).waitFor();
    assert.equal(await page.getByRole("navigation").getByRole("button", { name: "系统管理", exact: true }).count(), 0);
    await openNav(page, "成绩管理");
    const missing = count => page.getByRole("button", { name: "未录入 " + count, exact: true });
    await page.getByLabel("班级", { exact: true }).selectOption("0");
    await page.getByText("日常成绩 / 独立考试", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("考试场次", { exact: true }).count(), 0);
    assert(await page.getByRole("button", { name: "录入成绩", exact: true }).isDisabled());
    // Seed pre-existing independent scores through the compatibility API.
    const addLegacy = async (exam, score) => {
      const session = await (await page.request.get("/api/session")).json();
      const snapshot = await (await page.request.get("/api/snapshot")).json();
      const response = await page.request.post("/api/action/grade", {
        headers: { "x-csrf-token": session.csrf },
        data: { params: { id: "001", exam, score, mode: "new" }, revision: snapshot.revision },
      });
      assert(response.ok(), await response.text());
      await page.getByRole("button", { name: "刷新", exact: true }).click();
    };
    await addLegacy("期中", 0);
    await missing(1).waitFor();
    await missing(1).click();
    assert.deepEqual(await page.locator("tbody tr td:first-child").allTextContents(), ["002"]);
    await page.reload();
    await openNav(page, "成绩管理");
    await missing(1).click();
    assert.deepEqual(await page.locator("tbody tr td:first-child").allTextContents(), ["002"]);
    await missing(1).click();
    await addLegacy("期末", 90);
    const openFirst = (operation = "录入") => page.getByRole("row").filter({ hasText: "001" })
      .getByRole("button", { name: operation, exact: true }).click();
    await openFirst("修改");
    const form = page.getByRole("dialog");
    const score = form.getByRole("spinbutton");
    const exams = form.getByLabel("选择考试");
    await exams.locator("option").first().waitFor({ state: "attached" });
    await exams.selectOption({ index: 0 });
    await form.getByLabel("更正原因").fill("核对试卷后更正");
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
    assert.deepEqual(classTrend.data, [], "独立录分和批量导入不能产生班级考试趋势");
    await addLegacy("复测", 95);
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
    await openNav(page, "成绩管理");
    await page.getByLabel("考试场次", { exact: true }).selectOption(String(weekly.id));
    await missing(2).waitFor();
    await openFirst();
    const roundPicker = form.getByLabel("考试场次");
    assert.equal(await roundPicker.inputValue(), String(weekly.id));
    await roundPicker.selectOption(String(rounds.find(item => item.type === "月考").id));
    assert.match(await roundPicker.locator("option:checked").textContent(), /月考/);
    await roundPicker.selectOption(String(weekly.id));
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
    await pupilPage.getByRole("heading", { name: "个人首页", exact: true }).waitFor();
    assert.equal(await pupilPage.getByRole("navigation").getByRole("button", { name: "考试任务", exact: true }).count(), 0);
    await openNav(pupilPage, "我的成绩");
    for (const viewer of [page, pupilPage]) {
      const panel = viewer.getByRole("region", { name: "成绩查询面板" });
      assert.equal(await panel.getByLabel("查看内容").inputValue(), "details");
      await panel.getByRole("table").waitFor();
      assert.equal(await viewer.getByRole("navigation").getByText("考核雷达图").count(), 0);
      await openRadar(viewer, viewer === page);
      await viewer.getByLabel("查看考核轮次").selectOption(String(weekly.id));
      await viewer.getByRole("img", { name: /本轮各科成绩雷达图/ }).waitFor();
      assert.deepEqual((await viewer.locator(".radar-values dd").allTextContents()).sort(), ["0 / 100 分","81 / 100 分","未录入"].sort());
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
    await pupilPage.emulateMedia({ reducedMotion: "no-preference" });
    await pupilPage.setViewportSize({ width: 390, height: 844 });
    await pupilPage.reload();
    await openNav(pupilPage, "我的成绩");
    const pupilView = gradeViews(pupilPage);
    await pupilView.selectOption("ranking");
    assert(await pupilPage.getByLabel("考试场次", { exact: true }).isDisabled());
    await pupilPage.getByLabel("科目", { exact: true }).selectOption("数学");
    await pupilPage.getByLabel("考试场次", { exact: true }).selectOption(String(weekly.id));
    await pupilPage.getByText("我的排名", { exact: false }).waitFor();
    await openRadar(pupilPage);
    await pupilPage.getByLabel("查看考核轮次").selectOption(String(weekly.id));
    await pupilPage.locator(".radar-shape polygon").waitFor();
    assert.equal(await pupilPage.locator(".radar-shape").evaluate(el => getComputedStyle(el).animationName), "radar-reveal");
    assert.deepEqual((await pupilPage.locator(".radar-values dd").allTextContents()).sort(), ["0 / 100 分","85 / 100 分","98 / 100 分"].sort());
    await pupilPage.screenshot({ path: path.join(data, "mobile-radar.png"), fullPage: true, animations: "disabled" });
    // Managed assessments have their own draft data and frozen enrollment.
    const teacher = await signedIn("T0001", "Teacher123");
    const managed = async (client, route, body, expected = 200) => {
      const response = body ? await client.request.post("/api/assessments/" + route, {
        headers: { "x-csrf-token": client.csrf }, data: body,
      }) : await client.request.get("/api/assessments" + (route ? "/" + route : ""));
      assert.equal(response.status(), expected, await response.text());
      return response;
    };
    const change = async (client, params, status) => {
      const snapshot = await (await client.request.get("/api/snapshot")).json();
      return managed(client, "change", { ...params, revision: snapshot.revision }, status);
    };
    const teacherPage = await teacher.context.newPage();
    await teacherPage.goto("/");
    await openNav(teacherPage, "考试任务");
    await teacherPage.getByText("添加考试分类", { exact: true }).click();
    const categoryInput = teacherPage.getByLabel("分类名称");
    const categorySave = teacherPage.getByRole("button", { name: "保存分类", exact: true });
    const fieldBox = await categoryInput.boundingBox(), saveBox = await categorySave.boundingBox();
    assert(Math.abs((fieldBox.y + fieldBox.height / 2) - (saveBox.y + saveBox.height / 2)) < 1);
    await teacherPage.locator(".assessment-setup").screenshot({ path: path.join(data, "assessment-form-alignment.png") });
    await categoryInput.fill("函数专题");
    await teacherPage.getByRole("button", { name: "保存分类", exact: true }).click();
    await teacherPage.getByText("已保存", { exact: true }).waitFor();
    await teacherPage.getByRole("button", { name: "新建考试", exact: true }).click();
    await teacherPage.getByLabel("考试名称", { exact: true }).fill("函数专题小测");
    await teacherPage.getByLabel("考试分类").selectOption("函数专题");
    await teacherPage.getByLabel("学年学期").fill("2026—2027学年 第一学期");
    await teacherPage.getByLabel("考试日期").fill("2026-12-06");
    await teacherPage.getByLabel("录分测试班", { exact: true }).check();
    await teacherPage.getByRole("button", { name: "创建考试", exact: true }).click();
    await teacherPage.getByRole("button", { name: "函数专题小测", exact: true }).click();
    await teacherPage.getByRole("button", { name: "打开成绩管理", exact: true }).click();
    await teacherPage.getByRole("button", { name: "批量导入", exact: true }).click();
    await teacherPage.getByRole("link", { name: "下载 CSV 模板", exact: true }).waitFor();
    const term = "2026—2027学年 第一学期";
    const list = async client => (await (await managed(client, "")).json()).data.exams;
    const id = (await list(teacher)).find(exam => exam.title === "函数专题小测").id;
    const request = { id, classId: 0 };
    assert.equal((await list(pupil)).length, 0);
    await managed(pupil, "detail?id=" + id, null, 403);
    const unpublishedRadar = await (await pupil.request.get("/api/exam-radar?id=001")).json();
    assert(!unpublishedRadar.data.some(e => e.id === id));
    const template = await (await managed(teacher, "export?id=" + id + "&classId=0&template=1")).text();
    assert.match(template, /"001","张三","数学",""/);
    const file = template.replace('"数学",""', '"数学","0"').replace('"数学",""', '"数学","缺考"');
    const wrongCsv = file.replace("张三", "错误姓名");
    const wrong = await (await managed(teacher, "preview", { ...request, text: wrongCsv })).json();
    assert.equal(wrong.data.rows[0].error, "姓名不匹配");
    await managed(teacher, "commit", { token: wrong.data.token }, 409);
    const unsignedAdmin = { request: admin.request, csrf };
    await change(unsignedAdmin, { kind: "publish", id }, 422);
    const pre = await (await managed(teacher, "preview", { ...request, text: file })).json();
    assert(pre.data.rows.every(r => !r.error), JSON.stringify(pre.data.rows));
    await managed(teacher, "commit", { token: pre.data.token });
    await managed(teacher, "commit", { token: pre.data.token }, 409);
    await change(language, { ...request, kind: "grades", student: "001", value: 88 }, 403);
    await change(teacher, { ...request, kind: "submit" });
    await change(unsignedAdmin, { ...request, kind: "return", course: "数学" });
    await change(teacher, { ...request, kind: "grades", student: "002", value: "缓考" });
    await change(teacher, { ...request, kind: "submit" });
    await change(unsignedAdmin, { kind: "publish", id });
    assert.equal(await teacherPage.locator(".assessment-distribution").count(), 0);
    await teacherPage.getByRole("button", { name: "成绩管理", exact: true }).click();
    const teacherView = gradeViews(teacherPage);
    await teacherView.selectOption("statistics");
    await teacherPage.getByRole("columnheader", { name: "排名" }).waitFor();
    await openNav(teacherPage, "成绩分析");
    await teacherPage.getByRole("button", { name: "考试分数分布", exact: true }).click();
    await teacherPage.getByText("实际参评 1 人", { exact: false }).waitFor();
    await teacherPage.getByRole("button", { name: "同类考试均分", exact: true }).click();
    await teacherPage.getByText("0.0 / 100 分 · 1 人", { exact: true }).waitFor();
    assert.equal(await teacherPage.locator(".assessment-distribution").count(), 0);
    await teacherPage.getByRole("button", { name: "班级成绩趋势", exact: true }).click();
    await teacherPage.locator(".grade-trend polyline").waitFor({ state: "attached" });
    assert.equal(await teacherPage.locator(".grade-trend circle").count(), 2);
    await teacherPage.getByLabel("考试类别").selectOption("周测");
    await teacherPage.getByText("当前仅有一场考试有分数。").waitFor();
    assert.equal(await teacherPage.locator(".grade-trend circle").count(), 1);
    await teacherPage.getByLabel("考试类别").selectOption("函数专题");
    await teacherPage.getByText("当前仅有一场考试有分数。").waitFor();
    assert.equal(await teacherPage.locator(".grade-trend polyline").count(), 0);
    assert.equal((await list(pupil)).length, 1);
    const publishedRadar = await (await pupil.request.get("/api/exam-radar?id=001")).json();
    assert.equal(publishedRadar.data.find(e => e.id === id).scores["数学"], 0);
    await change(pupil, { ...request, kind: "request", student: "001", course: "数学", reason: "请复核第二题" });
    await teacherPage.getByRole("button", { name: "刷新", exact: true }).click();
    await openNav(teacherPage, "成绩复核");
    await teacherPage.getByText("处理复核", { exact: true }).click();
    await teacherPage.getByLabel("成绩状态").selectOption("score");
    await teacherPage.getByRole("spinbutton").fill("86");
    await teacherPage.getByLabel("处理说明").fill("已核对并更正");
    await teacherPage.getByRole("button", { name: "保存处理结果" }).click();
    await teacherPage.getByText("此状态下暂无复核申请。").waitFor();
    await teacherPage.getByLabel("复核状态").selectOption("done");
    await teacherPage.getByText("处理结果：已核对并更正").waitFor();
    await openNav(teacherPage, "成绩分析");
    await teacherPage.getByRole("button", { name: "班级成绩趋势", exact: true }).click();
    const second = { title: "函数综合小测", category: "函数专题", date: "2026-12-07", term, classIds: [0] };
    await change(teacher, { kind: "create", ...second });
    const secondId = (await list(teacher)).find(e => e.title === second.title).id;
    const entryPage = await teacher.context.newPage();
    await entryPage.clock.setFixedTime(new Date("2026-12-08T12:00:00+08:00"));
    await entryPage.goto("/");
    await openNav(entryPage, "成绩管理");
    const gradeScope = entryPage.getByLabel("考试场次", { exact: true });
    await gradeScope.locator('option[value="' + secondId + '"]').waitFor({ state: "attached" });
    assert.equal(await gradeScope.inputValue(), secondId);
    assert.match(await gradeScope.locator("option:checked").textContent(), /^函数综合小测 · /);
    assert.match(await gradeScope.locator('option[value="' + id + '"]').textContent(), /^函数专题小测 · /);
    await gradeScope.selectOption(id);
    await entryPage.getByRole("button", { name: "未录入 0", exact: true }).waitFor();
    await gradeScope.selectOption(secondId);
    await entryPage.getByRole("button", { name: "未录入 2", exact: true }).waitFor();
    const examExport = entryPage.waitForResponse(response => new URL(response.url()).pathname === "/api/assessments/export");
    await entryPage.getByRole("button", { name: "导出 CSV", exact: true }).click();
    assert.match(await (await examExport).text(), /"函数综合小测"/);
    await entryPage.getByRole("region", { name: "成绩查询面板" }).screenshot({ path: path.join(data, "named-exam-scope.png") });
    await entryPage.getByRole("row").filter({ hasText: "001" }).getByRole("button", { name: "录入", exact: true }).click();
    const entryForm = entryPage.getByRole("dialog");
    const targetExam = entryForm.getByLabel("考试场次", { exact: true });
    assert.equal(await targetExam.inputValue(), secondId);
    await entryPage.setViewportSize({ width: 390, height: 844 });
    assert(await entryForm.evaluate(el => el.scrollWidth <= el.clientWidth));
    await entryForm.screenshot({ path: path.join(data, "mobile-exam-entry.png") });
    await entryPage.setViewportSize({ width: 1280, height: 720 });
    assert.equal(await targetExam.locator('option[value="' + id + '"]').count(), 0);
    assert.equal(await entryForm.getByLabel("考试名称").count(), 0);
    await entryForm.getByRole("button", { name: "关闭" }).click();
    await entryPage.getByRole("row").filter({ hasText: "001" }).getByRole("button", { name: "修改", exact: true }).click();
    assert.equal(await targetExam.inputValue(), id);
    await entryForm.getByLabel("更正原因").waitFor();
    await entryForm.getByRole("button", { name: "关闭" }).click();
    await entryPage.getByRole("button", { name: /^未录入 \d+$/ }).click();
    assert.equal(await gradeScope.inputValue(), secondId);
    await entryPage.getByRole("button", { name: "未录入 2", exact: true }).waitFor();
    await entryPage.getByRole("button", { name: "录入成绩", exact: true }).click();
    await entryForm.getByRole("spinbutton").fill("72");
    await entryForm.getByRole("button", { name: "保存并录入下一位" }).click();
    await entryForm.locator('option[value="002"]:checked').waitFor({ state: "attached" });
    assert.equal(await targetExam.inputValue(), secondId);
    await entryForm.getByRole("spinbutton").fill("97");
    await entryForm.getByRole("button", { name: "保存", exact: true }).click();
    await entryForm.waitFor({ state: "hidden" });
    await entryPage.getByRole("button", { name: "未录入 0", exact: true }).waitFor();
    const secondGrades = (await (await managed(teacher, "detail?id=" + secondId)).json()).data.rows;
    assert.deepEqual(secondGrades.map(row => [row.student, row.value]), [["001", 72], ["002", 97]]);
    await openNav(entryPage, "授权学生");
    const authorizedExam = entryPage.getByLabel("考试场次", { exact: true });
    assert.equal(await authorizedExam.inputValue(), secondId);
    await entryPage.getByRole("row").filter({ hasText: "001" }).getByRole("cell", { name: "72", exact: true }).waitFor();
    await authorizedExam.selectOption(id);
    await entryPage.getByRole("row").filter({ hasText: "001" }).getByRole("cell", { name: "86", exact: true }).waitFor();
    await openNav(entryPage, "成绩分析");
    const averagesTable = entryPage.getByRole("heading", { name: "数学各场考试成绩" }).locator("..");
    await averagesTable.getByRole("row").filter({ hasText: "函数综合小测" }).getByRole("cell", { name: "84.5 / 100", exact: true }).waitFor();
    await averagesTable.getByRole("button", { name: "函数专题小测", exact: true }).click();
    await entryPage.getByRole("heading", { name: "授权学生", exact: true }).waitFor();
    assert.equal(await authorizedExam.inputValue(), id);
    const scopeURL = (exam, course) => "/api/grade-scope?" + new URLSearchParams({ exam, course });
    assert.equal((await pupil.request.get(scopeURL(secondId, "数学"))).status(), 403);
    const queryPage = await admin.newPage();
    await queryPage.goto("/");
    await queryPage.getByRole("navigation").getByRole("button", { name: "成绩查询", exact: true }).click();
    await queryPage.getByText("当前成绩取自学生档案，同科分数也可能来自不同场次。").waitFor();
    const queryCourse = queryPage.getByLabel("科目", { exact: true });
    const queryExam = queryPage.getByLabel("考试场次", { exact: true });
    assert(await queryExam.isDisabled());
    await queryCourse.selectOption("数学");
    await queryExam.selectOption(secondId);
    const firstResult = queryPage.getByRole("row").filter({ hasText: "001" });
    await firstResult.getByRole("cell", { name: "72", exact: true }).waitFor();
    await queryPage.getByRole("button", { name: "数学成绩", exact: true }).click();
    assert.equal(await queryPage.getByRole("columnheader", { name: "数学成绩", exact: true }).getAttribute("aria-sort"), "descending");
    await queryPage.getByLabel("搜索学号或姓名").fill("002");
    assert.deepEqual(await queryPage.locator("tbody tr td:first-child").allTextContents(), ["002"]);
    await queryPage.getByLabel("搜索学号或姓名").clear();
    await queryExam.selectOption(id);
    await firstResult.getByRole("cell", { name: "86", exact: true }).waitFor();
    await queryCourse.selectOption("语文");
    assert.equal(await queryExam.inputValue(), "");
    assert.equal(await queryExam.locator('option[value="' + secondId + '"]').count(), 0);
    await queryExam.selectOption(String(weekly.id));
    await firstResult.getByRole("cell", { name: "85", exact: true }).waitFor();
    await gradeViews(queryPage).selectOption("statistics");
    await queryCourse.selectOption("数学");
    await queryExam.selectOption(secondId);
    const rankedRows = queryPage.getByRole("table").locator("tbody tr");
    await rankedRows.first().getByRole("cell", { name: "97", exact: true }).waitFor();
    assert.deepEqual(await rankedRows.first().locator("td").allTextContents(), ["1", "002", "李四", "97"]);
    await queryPage.screenshot({ path: path.join(data, "admin-exam-ranking.png"), fullPage: true });
    await queryPage.close();
    const classTrendQuery = "/api/grade-trend?scope=class&id=0&course=" + encodeURIComponent("数学");
    const teacherClassTrend = async () => (await (await teacher.request.get(classTrendQuery)).json()).data;
    assert.deepEqual((await teacherClassTrend()).map(p => [p.score, p.count]), [[86, 1]]);
    await openNav(entryPage, "成绩管理");
    await gradeScope.selectOption(secondId);
    await entryPage.getByLabel("班级", { exact: true }).selectOption("0");
    await entryPage.getByRole("button", { name: "提交本班本科成绩", exact: true }).click();
    await entryPage.getByText("本班本科成绩已提交", { exact: true }).waitFor();
    const approvalPage = await admin.newPage();
    await approvalPage.goto("/");
    await openNav(approvalPage, "考试管理");
    await approvalPage.getByRole("button", { name: "审核发布", exact: true }).click();
    await approvalPage.getByLabel("选择考试").selectOption(secondId);
    approvalPage.once("dialog", dialog => dialog.accept());
    await approvalPage.getByRole("button", { name: "发布成绩", exact: true }).click();
    await approvalPage.getByText("已保存", { exact: true }).waitFor();
    await approvalPage.close();
    const rankingPage = await pupil.context.newPage();
    await rankingPage.goto("/");
    await openNav(rankingPage, "我的成绩");
    await gradeViews(rankingPage).selectOption("ranking");
    await rankingPage.getByLabel("科目", { exact: true }).selectOption("数学");
    await rankingPage.getByLabel("考试场次", { exact: true }).selectOption(secondId);
    await rankingPage.getByText("第 2 名（2 人参评）", { exact: true }).waitFor();
    await rankingPage.close();
    const exported = await (await managed(teacher, "export?id=" + id + "&classId=0")).text();
    assert.match(exported, /"数学","86","函数专题小测"/);
    assert.match(exported, /"数学","缓考","函数专题小测"/);
    assert(!exported.includes('"数学","72"'));
    await api("snapshot");
    await action("class", { id: -1, name: "转入测试班", inactive: false });
    await action("student", { id: "001", name: "张三", classId: 1, teachers: ["T0001","T0002","T0003"] });
    const transferredRank = (await (await pupil.request.get(scopeURL(secondId, "数学"))).json()).data;
    assert.equal(transferredRank.rankedCount, 2);
    assert.deepEqual(transferredRank.rows.map(row => [row.id, row.rank]), [["001", 2]]);
    const transcript = await (await managed(pupil, "export?term=" + encodeURIComponent(term))).text();
    assert.match(transcript, /"函数专题小测","函数专题","录分测试班","数学","86"/);
    assert.match(transcript, /"函数综合小测","函数专题","录分测试班","数学","72"/);
    const archived = await (await managed(teacher, "detail?id=" + id)).json();
    assert.equal(archived.data.rows.find(r => r.student === "001").classId, 0);
    assert.equal(archived.data.summaries.find(r => r.id === id).count, 1);
    assert.deepEqual((await teacherClassTrend()).map(p => [p.exam, p.time, p.score, p.count]), [
      ["函数专题小测", "2026-12-06", 86, 1],
      ["函数综合小测", "2026-12-07", 84.5, 2],
    ]);
    await teacherPage.getByRole("button", { name: "刷新", exact: true }).click();
    await teacherPage.locator(".grade-trend polyline").waitFor({ state: "attached" });
    assert.equal(await teacherPage.locator(".grade-trend circle").count(), 2);
    await pupilPage.setViewportSize({ width: 390, height: 844 });
    await pupilPage.reload();
    await openNav(pupilPage, "我的成绩");
    await pupilView.selectOption("published");
    await pupilPage.getByRole("link", { name: "下载本学期成绩单" }).waitFor();
    assert.equal(await pupilPage.getByRole("button", { name: "查看考生成绩分析", exact: true }).count(), 0);
    await openNav(pupilPage, "成绩分析");
    await pupilPage.getByRole("button", { name: "考核雷达图", exact: true }).click();
    await pupilPage.getByLabel("查看考核轮次").selectOption(secondId);
    await pupilPage.getByLabel("对比上次同类考试").check();
    await pupilPage.getByText("变化 -14 分").waitFor();
    await pupilPage.screenshot({ path: path.join(data, "exam-comparison.png"), fullPage: true, animations: "disabled" });
    await change(unsignedAdmin, { kind: "create", title: "年级期末考", category: "期末考", date: "2026-12-25", term });
    const allExam = (await list(unsignedAdmin)).find(e => e.title === "年级期末考");
    assert.equal(allExam.classes.length, 2);
    const allDetail = await (await managed(unsignedAdmin, "detail?id=" + allExam.id)).json();
    assert.equal(allDetail.data.groups.length, 4);
    assert(allDetail.data.groups.every(g => g.done === 0 && !g.submitted));
    assert(!(await list(pupil)).some(e => e.id === allExam.id));
    const overview = await admin.newPage();
    overview.on("pageerror", error => pageErrors.push(error.message));
    await overview.goto("/");
    await overview.locator(".chart-fill").last().waitFor();
    await overview.getByRole("button", { name: "年级期末考", exact: true }).first().waitFor();
    await overview.screenshot({ path: path.join(data, "workspace-overview.png"), fullPage: true });
    assert.deepEqual(pageErrors, []);
    console.log("PASS: custom category and assessment, CSV validation and atomic import, permissions, draft isolation, approval, review, transfer archive and comparison");
    console.log("PASS: shared rounds, independent subjects, duplicate protection, zero and missing scores, teacher/student radar, reduced motion, scope isolation");
    console.log("PASS: zero score, next student, reload, historical correction, CSV preview and overwrite, audit");
  } finally {
    await browser?.close();
    server.kill();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
