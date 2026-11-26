import assert from "node:assert/strict";

const base = "http://127.0.0.1:" + (process.env.PORT || 3000) + "/api/";
const courses = ["高等数学", "大学英语", "C语言", "数据结构", "数据库原理", "计算机网络", "软件工程"];
const teachers = ["陈思远", "许知秋", "林明哲", "周若宁", "沈文博", "顾星遥", "赵致远"]
  .map((name, index) => ({ id: "T" + (2601 + index), name, course: courses[index], password: process.env.SGMS_FIXTURE_PASSWORD }));
const surnames = ["赵", "钱", "孙", "李", "周", "吴", "郑", "王", "冯", "陈"];
const givenNames = ["子涵", "一诺", "思源", "雨桐", "知远"];
const groups = [48, 49, 51, 52].map((count, group) => ({
  name: "2026级软件" + (group + 1) + "班",
  students: Array.from({ length: count }, (_, index) => ({
    id: "260" + (group + 1) + String(index + 1).padStart(3, "0"),
    name: index < 2 ? "李同名" : surnames[(index + group) % 10] + givenNames[Math.floor(index / 10) % 5],
  })),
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

function scoreFor(group, subject, index) {
  const boundaries = [0, 100, 59.5, 60, 75.25, 90, 90, 0];
  if (index < boundaries.length) return boundaries[index];
  if ((index === 8 && subject === 0) || (index === 9 && group === 3)) return null;
  return 40 + ((group * 13 + subject * 17 + index * 23) % 61);
}

const password = process.env.SGMS_FIXTURE_PASSWORD;
assert(password && Buffer.byteLength(password) >= 6 && Buffer.byteLength(password) <= 19);
const admin = new Client();
assert.equal((await admin.request("session")).testMode, true, "需要独立演示服务");
assert.equal((await admin.login("admin", "admin")).mustChangePassword, true, "需要全新演示库");
await admin.action("password", { oldPassword: "admin", password });
const initial = await admin.snapshot();
assert.equal(initial.users.length, 1);
assert.equal(initial.students.length, 0);

for (const teacher of teachers) await admin.action("teacher", teacher);
for (const group of groups) {
  await admin.action("class", { id: -1, name: group.name });
  group.id = (await admin.snapshot()).classes.find(({ name }) => name === group.name).id;
  for (const student of group.students) {
    await admin.action("student", {
      ...student, classId: group.id, teachers: teachers.map(({ id }) => id),
    });
  }
}
console.log("4 classes, 7 teachers and 200 students created");

for (const [subject, teacher] of teachers.entries()) {
  const client = new Client();
  assert.equal((await client.login(teacher.id, password)).course, teacher.course);
  await client.snapshot();
  const header = "学号,姓名,科目,成绩\r\n";
  for (const [index, group] of groups.entries()) {
    const records = group.students.flatMap(({ id, name }, studentIndex) => {
      const score = scoreFor(index, subject, studentIndex);
      return score === null ? [] : [`${id},${name},${teacher.course},${score}`];
    });
    if (!subject && !index) {
      const { id, name } = group.students[0];
      const wrongClass = groups[1].students[0];
      const bad = [
        `${id},${name},${teacher.course},101`,
        `${id},${name},${teacher.course},-1`,
        `${id},${name},${courses[1]},80`,
        `${id},错误姓名,${teacher.course},80`,
        `${wrongClass.id},${wrongClass.name},${teacher.course},80`,
        ...[records[1], records[1]],
      ];
      for (const row of [...bad.slice(0, 5), bad.slice(5).join("\r\n")]) {
        const { data } = await client.request("csv/preview", { classId: group.id, text: header + row });
        assert(data.errors.length > 0);
        await client.request("csv/commit", { token: data.token }, 409);
      }
    }
    const { data: preview } = await client.request("csv/preview", {
      classId: group.id, text: "\uFEFF" + header + records.join("\r\n"),
    });
    assert.deepEqual(preview.errors, []);
    assert.equal(preview.rows.length, records.length);
    await client.request("csv/commit", { token: preview.token });
    if (!subject && !index) await client.request("csv/commit", { token: preview.token }, 409);
    const id = group.students[0].id;
    await client.action("grade", { id, score: 72.5, exam: "期中考试" });
    await client.action("grade", { id, score: 72.5, exam: "期末考试" });
    const exported = await client.request("export?classId=" + group.id);
    const rows = exported.trim().split(/\r?\n/).slice(1);
    assert.equal(rows.length, records.length);
    assert(rows.every((row) => row.includes(`,"${teacher.course}",`)));
    for (const [studentIndex, score] of [[1, 100], [7, 0]]) {
      assert(rows.includes(`"${group.students[studentIndex].id}","${teacher.course}","${score}"`));
    }
  }
  console.log(teacher.course + ": 4 CSV imports and 8 exam records verified");
}

const full = await admin.snapshot();
assert.equal(full.users.length, 208);
assert.equal(full.students.length, 200);
let gradeCount = 0;
for (const [groupIndex, group] of groups.entries()) {
  const members = full.students.filter(({ classId }) => classId === group.id);
  assert.equal(members.length, group.students.length);
  for (const [index, student] of members.entries()) {
    assert.equal(student.id, group.students[index].id);
    assert.equal(student.teachers.length, 7);
    for (const [subject, course] of courses.entries()) {
      const expected = index === 0 ? 72.5 : scoreFor(groupIndex, subject, index);
      assert.equal(student.grades.find((grade) => grade.course === course)?.score, expected ?? undefined);
    }
    gradeCount += student.grades.length;
  }
  for (const [index, { id }] of group.students.entries()) {
    if (![0, 8].includes(index)) continue;
    const student = new Client();
    assert.equal((await student.login(id, id)).role, 2);
    const view = await student.snapshot();
    assert.deepEqual(view.students.map((item) => item.id), [id]);
    assert.deepEqual(view.classRanking.map((item) => item.id), group.students.map((item) => item.id));
    assert.equal(view.classRanking.find((item) => item.id === id).grades.some((grade) => grade.course === courses[0]), index === 0);
    if (!index) {
      const history = await student.trend("student", id, courses[0]);
      assert.deepEqual(history.filter((item) => item.exam).map(({ exam, score }) => [exam, score]),
        [["期中考试", 72.5], ["期末考试", 72.5]]);
      await student.trend("student", group.students[1].id, courses[0], 403);
      await student.request("action/grade", { params: { id, score: 99 }, revision: student.revision }, 409);
    }
  }
}
assert.equal(gradeCount, 1389);
const empty = new Client();
await empty.login("2604010", "2604010");
assert.deepEqual((await empty.snapshot()).students[0].grades, []);
await empty.request("export", undefined, 403);
await empty.request("audit", undefined, 403);
console.log("PASS: 208 accounts, 1389 current grades, 11 missing grades, 56 named exam records, CSV validation and student access checks");
