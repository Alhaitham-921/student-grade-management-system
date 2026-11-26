import assert from "node:assert/strict";

const port = Number(process.env.PORT || 3000);
const base = `http://127.0.0.1:${port}/api/`;
const teachers = [
  { id: "T0921", name: "赵明远", course: "数学", password: process.env.SGMS_DEMO_MATH_PASSWORD },
  { id: "T0922", name: "苏清禾", course: "C语言", password: process.env.SGMS_DEMO_C_PASSWORD },
];
const classes = [
  {
    name: "演示软件1班", prefix: "261201",
    students: ["方子墨", "程雨桐", "周思源", "陆晓宁", "叶知远"],
    grades: [
      [[80, 83, 72, 62, 55], [91, 88, 76, 64, 0], [93, 93, 84, 72, 58]],
      [[78, 86, 67, 52, 64], [88, 91, 72, 65, 69], [96, 92, 83, 75, 71]],
    ],
  },
  {
    name: "演示软件2班", prefix: "261202",
    students: ["许嘉言", "沈安然", "唐书宇", "林清妍", "顾星野"],
    grades: [
      [[75, 90, 64, 87, 70], [82, 94, 59, 86, 76], [88, 97, 73, 92, 81]],
      [[83, 87, 67, 79, null], [90, 91, 73, 84, null], [92, 95, 80, 89, null]],
    ],
  },
];
const idFor = (group, index) => group.prefix + String(index + 1).padStart(2, "0");
const expectedGrades = (group, index) =>
  Object.fromEntries(teachers.flatMap(({ course }, subject) => {
    const score = group.grades[subject].at(-1)[index];
    return score === null ? [] : [[course, score]];
  }));

class Client {
  cookie = "";
  csrf = "";
  revision = 0;

  async request(route, body, expectedStatus = 200) {
    const response = await fetch(base + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        cookie: this.cookie,
        "content-type": "application/json",
        "x-csrf-token": this.csrf,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const result = response.headers.get("content-type")?.includes("application/json")
      ? await response.json()
      : await response.text();
    if (response.status !== expectedStatus || (expectedStatus === 200 && result.error))
      throw Error(`${route} (${response.status}): ${result.error ?? "响应状态不符"}`);
    this.csrf = result.csrf ?? this.csrf;
    this.revision = result.revision ?? this.revision;
    return result;
  }

  async login(username, password) {
    await this.request("session");
    return (await this.request("login", { username, password })).data;
  }

  async snapshot() {
    return (await this.request("snapshot")).data;
  }

  async action(op, params) {
    return this.request("action/" + op, { params, revision: this.revision });
  }

  async trend(scope, id, course, expectedStatus = 200) {
    return (await this.request(
      "grade-trend?" + new URLSearchParams({ scope, id, course }),
      undefined,
      expectedStatus,
    )).data;
  }
}

if (![process.env.SGMS_ADMIN_PASSWORD, ...teachers.map((teacher) => teacher.password)].every(Boolean))
  throw Error("请设置 SGMS_ADMIN_PASSWORD、SGMS_DEMO_MATH_PASSWORD 和 SGMS_DEMO_C_PASSWORD");
for (const teacher of teachers)
  assert(Buffer.byteLength(teacher.password) >= 6 && Buffer.byteLength(teacher.password) <= 19,
    "教师密码须为 6–19 个 UTF-8 字节");

const admin = new Client();
const administrator = await admin.login("admin", process.env.SGMS_ADMIN_PASSWORD);
assert.equal(administrator.role, 0);
assert(!administrator.mustChangePassword, "请先修改管理员初始密码");

const initial = await admin.snapshot();
const studentIds = classes.flatMap((group) => group.students.map((_, index) => idFor(group, index)));
const accountIds = [...studentIds, ...teachers.map(({ id }) => id)];
assert(!initial.users.some(({ username }) => accountIds.includes(username)) &&
  !initial.classes.some(({ name }) => classes.some((group) => group.name === name)),
  "演示账号或班级已存在。本次未写入数据。");
assert(initial.users.length + accountIds.length <= 300 &&
  initial.students.length + studentIds.length <= 250 && initial.classes.length + classes.length <= 50,
  "剩余容量不足。本次未写入数据。");

for (const teacher of teachers) await admin.action("teacher", teacher);
for (const group of classes) {
  await admin.action("class", { id: -1, name: group.name });
  group.id = (await admin.snapshot()).classes.find(({ name }) => name === group.name).id;
  for (const [index, name] of group.students.entries()) {
    await admin.action("student", {
      id: idFor(group, index), name, classId: group.id, teachers: teachers.map(({ id }) => id),
    });
  }
}

for (const [subject, teacher] of teachers.entries()) {
  const client = new Client();
  assert.equal((await client.login(teacher.id, teacher.password)).course, teacher.course);
  for (const group of classes) {
    const [first, ...updates] = group.grades[subject];
    const records = first.flatMap((score, index) => score === null ? [] : [
      `${idFor(group, index)},${group.students[index]},${teacher.course},${score}`,
    ]);
    const csv = "学号,姓名,科目,成绩\r\n" + records.join("\r\n");
    const { data: preview } = await client.request("csv/preview", { classId: group.id, text: csv });
    assert.deepEqual(preview.errors, []);
    assert.equal(preview.rows.length, records.length);
    await client.request("csv/commit", { token: preview.token });
    for (const round of updates) {
      for (const [index, score] of round.entries()) {
        if (score !== null) await client.action("grade", { id: idFor(group, index), score });
      }
    }
  }
  teacher.client = client;
}

const shared = await admin.snapshot();
const logged = await admin.request("audit");
assert(logged.data.includes("student=26120101 course=数学"));
for (const group of classes) {
  for (const [index, name] of group.students.entries()) {
    const id = idFor(group, index);
    const record = shared.students.find((student) => student.id === id);
    assert.equal(record.name, name);
    assert.equal(record.classId, group.id);
    assert.deepEqual(Object.fromEntries(record.grades.map(({ course, score }) => [course, score])),
      expectedGrades(group, index));

    const student = new Client();
    assert.equal((await student.login(id, id)).role, 2);
    const view = await student.snapshot();
    assert.deepEqual(view.students, [record]);
    assert.equal(view.classes[0].name, group.name);
    for (const [subject, teacher] of teachers.entries()) {
      const scores = group.grades[subject].map((round) => round[index]).filter((score) => score !== null);
      assert.deepEqual((await student.trend("student", id, teacher.course)).map(({ score }) => score), scores);
    }
  }

  for (const [subject, teacher] of teachers.entries()) {
    const assigned = (await teacher.client.snapshot()).students.filter(({ classId }) => classId === group.id);
    assert.deepEqual(assigned, shared.students.filter(({ classId }) => classId === group.id));
    const scores = group.grades[subject].at(-1).filter((score) => score !== null);
    const average = scores.reduce((total, score) => total + score, 0) / scores.length;
    for (const client of [admin, teacher.client]) {
      const points = await client.trend("class", group.id, teacher.course);
      assert(points.length > scores.length);
      assert.equal(points.at(-1).count, scores.length);
      assert.equal(points.at(-1).score, average);
    }
    const exported = await teacher.client.request("export?classId=" + group.id);
    const expected = group.grades[subject].at(-1).flatMap((score, index) =>
      score === null ? [] : [`"${idFor(group, index)}","${teacher.course}","${score}"`]);
    assert.deepEqual(exported.trim().split(/\r?\n/).slice(1), expected);
    console.log(`${group.name} · ${teacher.course} · ${scores.length} 人 · 平均分 ${average}`);
  }
}

const firstStudent = new Client();
await firstStudent.login(studentIds[0], studentIds[0]);
await firstStudent.trend("student", studentIds[1], teachers[0].course, 403);
await firstStudent.trend("class", classes[0].id, teachers[0].course, 403);
await teachers[0].client.trend("class", classes[0].id, teachers[1].course, 403);
await admin.request("danger/preview", { op: "delete", id: studentIds[0] });
console.log("已验证三个角色的同一份数据、成绩历史、CSV 导入与导出、操作日志和权限范围。");
