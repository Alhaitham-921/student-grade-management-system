import assert from "node:assert/strict";

const port = Number(process.env.PORT || 3200);
const base = "http://127.0.0.1:" + port + "/api/";
const portable = process.env.SGMS_PORTABLE_MODE === "demo";
const adminPassword = portable ? "admin" : process.env.SGMS_DEMO_ADMIN_PASSWORD;
const teacherPassword = process.env.SGMS_DEMO_TEACHER_PASSWORD;
for (const password of portable ? [teacherPassword] : [adminPassword, teacherPassword]) {
  assert(password && password !== "admin" && Buffer.byteLength(password) >= 6 && Buffer.byteLength(password) <= 19,
    "请配置 6 至 19 字节的独立演示密码");
}
const subjects = [
  ["语文", "陈清禾", "顾书宁", "何静舟"],
  ["数学", "林向晨", "沈知远", "许修齐"],
  ["英语", "周映荷", "江雨微", "唐嘉敏"],
  ["物理", "陆闻川", "魏明理"],
  ["化学", "秦思衡", "韩安澄"],
  ["道德与法治", "谢知行", "梁景和"],
  ["历史", "苏时予", "宋书衡"],
  ["地理", "叶行舟", "程万里"],
  ["生物", "罗青禾", "方栩宁"],
];
let counter = 2700;
const teachersByCourse = subjects.map(([course, ...names]) => (portable ? names.slice(0, 1) : names).map(name => ({
  id: "T" + ++counter, name, course,
})));
const surnames = "赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦许何吕施张孔曹严金陶姜戚谢邹喻柏余潘葛奚范彭";
const givenNames = ["雨桐", "思远", "若溪", "星宇", "知夏", "明轩", "书瑶", "晨安", "雅宁", "云舒",
  "景初", "沐阳", "以棠", "念安", "嘉禾", "泽宇"];
const classes = (portable ? [10, 10, 10] : [39, 40, 41, 40, 39, 40, 41]).map((size, group) => ({
  name: "九年级" + (group + 1) + "班",
  teachers: teachersByCourse.map((list, subject) => list[(group + subject) % list.length]),
  students: Array.from({ length: size }, (_, index) => ({
    id: "26090" + (group + 1) + String(index + 1).padStart(2, "0"),
    name: surnames[(index + group * 7) % surnames.length] + givenNames[(index * 3 + group) % givenNames.length],
  })),
}));

class Client {
  cookie = "";
  csrf = "";
  revision = 0;
  async request(route, body, status = 200) {
    const response = await fetch(base + route, {
      method: body === undefined ? "GET" : "POST",
      headers: { cookie: this.cookie, "content-type": "application/json", "x-csrf-token": this.csrf },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const result = response.headers.get("content-type")?.includes("application/json")
      ? await response.json() : await response.text();
    assert.equal(response.status, status, route + "：" + (result.error ?? response.status));
    this.csrf = result.csrf ?? this.csrf;
    this.revision = result.revision ?? this.revision;
    return result.data ?? result;
  }
  async login(username, password) {
    await this.request("session");
    return this.request("login", { username, password });
  }
  action(op, params) {
    return this.request("action/" + op, { params, revision: this.revision });
  }
  async change(kind, values) {
    await this.request("session");
    return this.request("assessments/change", { kind, ...values, revision: this.revision });
  }
}

function score(group, student, subject, round) {
  if (portable && round === 3 && group === 0 && subject === 1 && student === 4) return "缺考";
  if (portable && round === 3 && group === 0 && subject === 1 && student === 5) return "缓考";
  if (student > 3 && (student * 29 + group * 7 + subject * 17 + round * 13) % 193 === 0) return "缺考";
  if (student > 3 && (student * 17 + group * 11 + subject * 7 + round * 19) % 257 === 0) return "缓考";
  if (student === 3 && group === 2 && subject === 5 && round === 3) return 0;
  const baseline = 63 + ((group * 11 + student * 37) % 28);
  const affinity = ((student * 19 + subject * 13 + group * 5) % 27) - 13;
  const variation = ((student * 13 + subject * 7 + round * 11) % 13) - 6;
  return Math.max(35, Math.min(100, baseline + affinity + variation + [0, 3, 2, 5][round]));
}

const term = "2026—2027学年 第一学期";
const exams = [
  { date: "2026-09-25", title: "九年级九月月考", category: "月考" },
  { date: "2026-10-23", title: "九年级十月月考", category: "月考" },
  { date: "2026-11-13", title: "九年级期中考试", category: "期中考" },
  { date: "2026-11-27", title: "九年级第十三周周测", category: "周测" },
  { date: "2026-12-18", title: "九年级期末考试", category: "期末考" },
];

const extend = process.argv.includes("--extend");
assert(!extend || portable, "追加考试只支持便携演示模式");
const admin = new Client();
const session = await admin.request("session");
assert.equal(session.testMode, true, "请使用全新独立演示服务");
assert.equal(session.portableDemo, portable, "演示服务模式不匹配");
assert.equal((await admin.login("admin", "admin")).mustChangePassword, !portable);
if (!portable) await admin.action("password", { oldPassword: "admin", password: adminPassword });

if (!extend) await loadBaseDemo();
if (portable) await loadAdditionalExams();

async function loadBaseDemo() {
  const initial = await admin.request("snapshot");
  assert.equal(initial.users.length, 1);
  assert.equal(initial.classes.length, 0);
  assert.equal(initial.students.length, 0);

  for (const teacher of teachersByCourse.flat()) await admin.action("teacher", { ...teacher, password: teacherPassword });
  for (const group of classes) await admin.action("class", { id: -1, name: group.name });
  const registeredClasses = (await admin.request("snapshot")).classes;
  for (const group of classes) {
    group.id = registeredClasses.find(c => c.name === group.name).id;
    for (const student of group.students) {
      await admin.action("student", { ...student, classId: group.id, teachers: group.teachers.map(t => t.id) });
    }
    console.log(group.name + "：" + group.students.length + " 人，已分配九科教师");
  }
  const snapshot = await admin.request("snapshot");
  const studentCount = classes.reduce((total, group) => total + group.students.length, 0);
  assert.equal(snapshot.students.length, studentCount);
  assert.equal(snapshot.users.length, 1 + studentCount + teachersByCourse.flat().length);
  assert.equal(snapshot.classes.length, classes.length);
  assert(snapshot.students.every(s => s.teachers.length === 9));

  const clients = new Map();
  for (const teacher of teachersByCourse.flat()) {
    const client = new Client();
    assert.equal((await client.login(teacher.id, teacherPassword)).course, teacher.course);
    clients.set(teacher.id, client);
  }
  for (const exam of exams) {
    await admin.change("create", { ...exam, term });
    exam.id = (await admin.request("assessments")).exams.find(e => e.title === exam.title).id;
  }


  for (let round = 0; round < 4; round++) {
    const exam = exams[round];
    for (const [groupIndex, group] of classes.entries()) {
      for (const [subject, teacher] of group.teachers.entries()) {
        const client = clients.get(teacher.id);
        const values = group.students.map((_, student) => score(groupIndex, student, subject, round));
        await importGrades(client, group, subject, values, exam);
        await client.change("submit", { id: exam.id, classId: group.id });
        if (round === 3) await importGrades(client, group, subject,
          values.map(v => typeof v === "number" ? v : null));
      }
    }
    await admin.change("publish", { id: exam.id });
    const { groups } = await admin.request("assessments/detail?id=" + exam.id);
    assert.equal(groups.length, classes.length * subjects.length);
    assert.equal(groups.reduce((sum, group) => sum + group.done, 0), studentCount * subjects.length);
    assert(groups.every(group => group.submitted && group.done === group.total));
    console.log(exam.title + "：" + studentCount * subjects.length + " 条成绩和考试状态，已发布");
  }

  const draft = exams[4];
  const first = classes[0];
  for (const subject of [0, 1]) {
    const group = subject === 0 ? first : classes[1];
    const client = clients.get(group.teachers[subject].id);
    const values = group.students.map((_, student) => score(0, student, subject, 2));
    await importGrades(client, group, subject, values, draft);
    await client.change("submit", { id: draft.id, classId: group.id });
  }
  console.log("期末考试草稿：已有两个班级科目提交，等待其余科目");

  const mathSubject = 1;
  const mathGroup = classes[0];
  const mathClient = clients.get(mathGroup.teachers[mathSubject].id);
  await mathClient.change("category", { name: "专题训练" });
  await mathClient.change("create", { title: "二次函数应用专题小测", date: "2026-12-03",
    category: "专题训练", term, classIds: [mathGroup.id] });
  const topic = (await mathClient.request("assessments")).exams.find(exam => exam.title === "二次函数应用专题小测");
  await importGrades(mathClient, mathGroup, mathSubject,
    mathGroup.students.map((_, i) => score(0, i, mathSubject, 3)), topic);
  await mathClient.change("submit", { id: topic.id, classId: mathGroup.id });
  await admin.change("publish", { id: topic.id });

  const samples = classes.map((group, index) => group.students[index === 2 ? 3 : 0]);
  for (const student of samples) {
    const client = new Client();
    assert.equal((await client.login(student.id, student.id)).role, 2);
    const rounds = (await client.request("assessments")).exams;
    assert.equal(rounds.filter(exam => exam.published).length, student === samples[0] ? 5 : 4);
    assert(!rounds.some(exam => exam.id === draft.id));
    const radar = await client.request("exam-radar?id=" + student.id);
    assert.equal(Object.keys(radar.find(exam => exam.id === exams[1].id).scores).length, 9);
    if (student === samples[0])
      await client.change("request", { id: exams[3].id, student: student.id, course: "数学", reason: "请核对第 21 题的步骤分。" });
  }
  console.log("账号已核对：" + samples.map(s => s.id + " " + s.name).join("，"));
  console.log("教师示例：" + [classes[0].teachers[1], classes[2].teachers[2], classes.at(-1).teachers[3]]
    .map(t => t.id + " " + t.course + " " + t.name).join("，"));
}

async function importGrades(client, group, subject, values, exam) {
  const lines = group.students.flatMap((student, i) => values[i] === null ? [] :
    [[student.id, student.name, subjects[subject][0], values[i]].join(",")]);
  const route = exam ? "assessments/" : "csv/";
  const { token, rows, errors } = await client.request(route + "preview", {
    text: "学号,姓名,科目,成绩\r\n" + lines.join("\r\n"), classId: group.id, ...(exam && { id: exam.id }),
  });
  assert.equal(rows.length, lines.length);
  assert(!errors?.length && !rows.some(r => r.error), JSON.stringify(errors ?? rows.filter(r => r.error)));
  await client.request(route + "commit", { token });
}

async function loadAdditionalExams() {
  const snapshot = await admin.request("snapshot");
  for (const group of classes) {
    group.id = snapshot.classes.find(c => c.name === group.name)?.id;
    assert(group.id !== undefined && group.students.every(s => snapshot.students.some(row => row.id === s.id && row.classId === group.id)),
      "请先载入九年级便携演示数据");
    assert(group.teachers.every(t => snapshot.users.some(u => u.username === t.id && u.course === t.course)),
      "演示教师与科目不匹配");
  }

  const additional = [
    { date: "2026-12-23", title: "期末冲刺 · 数学综合卷", subject: 1, counts: [8, 5, 10], submitted: [2] },
    { date: "2026-12-22", title: "期末冲刺 · 英语阅读", subject: 2, counts: [10, 7, 3], submitted: [0] },
    { date: "2026-12-21", title: "物理专题 · 电路分析", subject: 3, counts: [6, 10, 4], submitted: [1] },
    { date: "2026-12-15", title: "十二月学情检测 · 数学", subject: 1, published: true },
    { date: "2026-12-10", title: "英语专题 · 完形填空", subject: 2, published: true },
    { date: "2026-12-08", title: "物理专题 · 电功率", subject: 3, published: true },
    { date: "2026-12-04", title: "代数专题 · 一元二次方程", subject: 1, published: true },
    { date: "2026-11-20", title: "几何专题 · 相似三角形", subject: 1, published: true },
  ];
  const scoreOffsets = [5, 2, 4, 6, 3, 4, 2, 0];
  for (const [index, item] of additional.entries()) {
    const { title, date, subject, counts, submitted, published } = item;
    const teacher = classes[0].teachers[subject];
    const client = new Client();
    await client.login(teacher.id, teacherPassword);
    const existing = (await client.request("assessments")).exams.find(exam => exam.title === title && exam.date === date);
    let exam = existing;
    if (!exam) {
      await client.change("create", { title, date, category: "周测", term, classIds: classes.map(group => group.id) });
      exam = (await client.request("assessments")).exams.find(exam => exam.title === title && exam.date === date);
    }
    if (!exam.published) {
      const detail = await client.request("assessments/detail?id=" + exam.id);
      for (const [i, group] of classes.entries()) {
        const progress = detail.groups.find(row => row.classId === group.id);
        assert(progress, "找不到演示班级的登记进度");
        if (progress.submitted) continue;
        const count = counts?.[i] ?? group.students.length;
        const values = group.students.map((_, j) => j >= count ? null :
          Math.min(100, Math.max(0, (Number(score(i, j, subject, index % 3)) || 60) + scoreOffsets[index])));
        if (progress.done === 0) await importGrades(client, group, subject, values, exam);
        else assert.equal(progress.done, count, "已有登记数量与演示样例不符");
        if (published || submitted.includes(i)) await client.change("submit", { id: exam.id, classId: group.id });
      }
      if (published) await admin.change("publish", { id: exam.id });
    }
    const detail = await admin.request("assessments/detail?id=" + exam.id);
    assert.deepEqual(classes.map(group => detail.groups.find(row => row.classId === group.id).done),
      counts ?? classes.map(group => group.students.length));
    console.log(title + " · " + detail.groups.map(group => group.done + "/" + group.total).join("、"));
  }
}
