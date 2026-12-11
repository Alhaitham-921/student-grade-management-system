import assert from "node:assert/strict";

const base = "http://127.0.0.1:" + (process.env.PORT || 3201) + "/api/";
const password = process.env.SGMS_JUNIOR_DEMO_PASSWORD;
assert(password && password !== "admin" && Buffer.byteLength(password) >= 6 && Buffer.byteLength(password) <= 19,
  "请设置 6 至 19 字节的独立演示密码");

class Client {
  cookie = "";
  csrf = "";
  revision = 0;

  async request(path, body, status = 200) {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { cookie: this.cookie, "x-csrf-token": this.csrf, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    this.cookie = response.headers.get("set-cookie")?.split(";")[0] ?? this.cookie;
    const data = response.headers.get("content-type")?.includes("application/json")
      ? await response.json() : await response.text();
    assert.equal(response.status, status, path + "：" + (data.error ?? response.status));
    this.csrf = data.csrf ?? this.csrf;
    this.revision = data.revision ?? this.revision;
    return data.data ?? data;
  }

  async login(username, credential = password) {
    assert((await this.request("session")).testMode, "需要独立演示服务");
    return this.request("login", { username, password: credential });
  }

  action(op, params) {
    return this.request("action/" + op, { params, revision: this.revision });
  }

  async change(kind, values, status = 200) {
    await this.request("assessments");
    return this.request("assessments/change", { ...values, kind, revision: this.revision }, status);
  }
}

const subjects = [
  { id: "T3401", name: "张晓东", course: "软件工程", maximum: 100, usualMax: 100, finalMax: 100, usualWeight: 40 },
  { id: "T3402", name: "李佳宁", course: "数据库原理", maximum: 120, usualMax: 50, finalMax: 120, usualWeight: 35 },
  { id: "T3403", name: "周明宇", course: "计算机网络", maximum: 150, usualMax: 100, finalMax: 150, usualWeight: 30 },
  { id: "T3404", name: "陈书瑶", course: "软件质量保证与测试", maximum: 100, usualMax: 60, finalMax: 100, usualWeight: 50 },
];
const surnames = [..."赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦许何吕施张孔曹严金陶姜戚谢邹喻柏余潘葛奚范彭"];
const names = ["子涵", "思远", "雨桐", "知夏", "沐阳", "明轩", "清禾", "一诺", "云舒", "星宇"];
const classes = Array.from({ length: 3 }, (_, group) => ({
  name: "大三软件工程" + (group + 1) + "班",
  students: Array.from({ length: 40 }, (_, index) => ({
    id: "24030" + (group + 1) + String(index + 1).padStart(2, "0"),
    name: surnames[(index + group * 13) % surnames.length] + names[(index + group * 3) % names.length],
  })),
}));
const term = "2026—2027学年 第一学期";
const exams = [
  { title: "大三平时成绩 · 九月", date: "2026-09-25", category: "平时成绩" },
  { title: "大三平时成绩 · 十一月", date: "2026-11-20", category: "平时成绩" },
  { title: "大三期末总评", date: "2026-12-08", category: "期末成绩", weighted: true },
  { title: "大三结课项目验收", date: "2026-12-18", category: "专题小测" },
];
const admin = new Client();
assert((await admin.login("admin", "admin")).mustChangePassword, "需要全新演示库");
await admin.action("password", { oldPassword: "admin", password });
const initial = await admin.request("snapshot");
assert.equal(initial.users.length, 1);
assert.equal(initial.students.length, 0);
assert.equal(initial.classes.length, 0);

for (const { id, name, course } of subjects) await admin.action("teacher", { id, name, course, password });
for (const group of classes) await admin.action("class", { id: -1, name: group.name });
const registered = await admin.request("snapshot");
for (const group of classes) {
  group.id = registered.classes.find(item => item.name === group.name).id;
  for (const student of group.students)
    await admin.action("student", { ...student, classId: group.id, teachers: subjects.map(subject => subject.id) });
  console.log(group.name + "：40 名学生，4 位任课教师");
}

const teachers = await Promise.all(subjects.map(async ({ id }) => {
  const client = new Client();
  await client.login(id);
  return client;
}));
for (const exam of exams) {
  await admin.change("create", { title: exam.title, date: exam.date, category: exam.category, term });
  exam.id = (await admin.request("assessments")).exams.find(item => item.title === exam.title).id;
}

const [firstClass] = classes;
const [software] = teachers;
const [softwareSubject] = subjects;
const detail = (client, id) => client.request("assessments/detail?id=" + id);

function scoreAt(group, pupil, subject, round) {
  if (group === 0 && subject === 0 && round === 2 && pupil < 8)
    return [93, 93, 60, 59.5, 0, 100, "缺考", "缓考"][pupil];
  const ability = (pupil * 19 + group * 7) % 37;
  const subjectVariation = (pupil * 13 + subject * 11 + group) % 19 - 9;
  return Math.max(36, Math.min(100, 51 + ability + subjectVariation + round * 3));
}

function gradeFor(score, subject, weighted) {
  if (!weighted) return [score];
  if (typeof score === "string") return [score, ""];
  const usual = Math.min(100, score + (score > 0 && score < 90 ? 5 : 0));
  return [Number((subject.usualMax * usual / 100).toFixed(2)), Number((subject.finalMax * score / 100).toFixed(2))];
}

async function importGrades(client, group, subject, records, exam) {
  const route = exam ? "assessments/" : "csv/";
  const header = exam?.weighted ? "学号,姓名,科目,平时成绩,期末成绩" : "学号,姓名,科目,成绩";
  const text = [header, ...records.map(({ id, name, grades }) => [id, name, subject.course, ...grades].join(","))].join("\r\n");
  const preview = await client.request(route + "preview", { classId: group.id, text, ...(exam && { id: exam.id }) });
  assert.equal(preview.rows.length, records.length);
  assert(!preview.errors?.length && !preview.rows.some(row => row.error), JSON.stringify(preview.errors ?? preview.rows.filter(row => row.error)));
  await client.request(route + "commit", { token: preview.token });
}

for (const [round, exam] of exams.slice(0, 3).entries()) {
  for (const [subjectIndex, subject] of subjects.entries()) {
    const teacher = teachers[subjectIndex];
    if (exam.weighted)
      await teacher.change("rule", {
        id: exam.id, maximum: subject.maximum, weighted: true, usualMax: subject.usualMax, finalMax: subject.finalMax,
        usualWeight: subject.usualWeight, finalWeight: 100 - subject.usualWeight,
      });
    for (const [groupIndex, group] of classes.entries()) {
      const records = group.students.map((student, index) => ({
        ...student, grades: gradeFor(scoreAt(groupIndex, index, subjectIndex, round), subject, exam.weighted),
      }));
      await importGrades(teacher, group, subject, records, exam);
      await teacher.change("submit", { id: exam.id, classId: group.id });
      if (round === 1) await importGrades(teacher, group, subject, records);
    }
  }
  await admin.change("publish", { id: exam.id });
  const { rows, groups } = await detail(admin, exam.id);
  assert.equal(rows.length, 480);
  assert.equal(groups.length, 12);
  assert(groups.every(group => group.total === 40 && group.done === 40 && group.submitted));
  console.log(exam.title + "：480 条记录，12 个班级科目全部提交并发布");
}

const [, , final, draft] = exams;
const [reviewed, pending, , , zero, full, absent, deferred] = firstClass.students;
const draftRecords = firstClass.students.map((student, index) => ({ ...student, grades: [scoreAt(0, index, 0, 1)] }));
await importGrades(software, firstClass, softwareSubject, draftRecords, draft);
await software.change("submit", { id: draft.id, classId: firstClass.id });
await admin.change("return", { id: draft.id, classId: firstClass.id, course: softwareSubject.course });
await teachers[1].change("grades", { id: draft.id, classId: firstClass.id, student: reviewed.id, value: 88 });
assert.equal((await detail(admin, draft.id)).rows.filter(row => row.value !== null).length, 41);

const testTeacher = teachers[3];
await testTeacher.change("category", { name: "实践考核" });
await testTeacher.change("create", {
  title: "缺陷分析实践考核", date: "2026-12-10", term, category: "实践考核", classIds: [firstClass.id],
});
const topic = (await testTeacher.request("assessments")).exams.find(exam => exam.title === "缺陷分析实践考核");
await importGrades(testTeacher, firstClass, subjects[3],
  firstClass.students.map((student, index) => ({ ...student, grades: [scoreAt(0, index, 3, 2)] })), topic);
await testTeacher.change("submit", { id: topic.id, classId: firstClass.id });
await admin.change("publish", { id: topic.id });

for (const student of [reviewed, pending]) {
  const client = new Client();
  await client.login(student.id, student.id);
  await client.change("request", { id: final.id, student: student.id, course: softwareSubject.course, reason: "请核对期末卷面最后一题的评分。" });
}
await software.change("resolve", {
  id: final.id, student: reviewed.id, course: softwareSubject.course,
  reason: "复核后补计过程分，期末由 93 分调整为 96 分。", value: { usual: 93, final: 96 },
});
const history = await software.request("assessments/corrections?" + new URLSearchParams({ id: final.id, student: reviewed.id }));
assert.equal(history.length, 1);
const finalRows = (await detail(admin, final.id)).rows;
const softwareRow = id => finalRows.find(row => row.student === id && row.course === softwareSubject.course);
assert.equal(softwareRow(reviewed.id).value, 94.8);
assert(softwareRow(reviewed.id).review.response && !softwareRow(pending.id).review.response);
assert.deepEqual([zero, full, absent, deferred].map(student => softwareRow(student.id).value), [0, 100, "缺考", "缓考"]);

const learner = new Client();
await learner.login(reviewed.id, reviewed.id);
const studentExams = (await learner.request("assessments")).exams;
assert.equal(studentExams.length, 4);
assert(!studentExams.some(exam => exam.id === draft.id));
const radar = await learner.request("exam-radar?id=" + reviewed.id);
assert.equal(Object.keys(radar.find(item => item.id === final.id).scores).length, 4);
const termExport = await learner.request("assessments/export?" + new URLSearchParams({ term }));
assert.equal(termExport.trim().split(/\r?\n/).length, 14);
const scoped = await learner.request("grade-scope?" + new URLSearchParams({ exam: final.id, course: softwareSubject.course }));
assert.equal(scoped.rows.length, 40);
assert(scoped.rows.some(row => row.id === reviewed.id && row.rank > 0));
const trend = await learner.request("grade-trend?" + new URLSearchParams({
  scope: "student", id: reviewed.id, course: softwareSubject.course, series: "exams",
}));
assert(trend.some(point => point.score === 94.8));
const snapshot = await admin.request("snapshot");
assert.equal(snapshot.students.length, 120);
assert.equal(snapshot.classes.length, 3);
assert.equal(snapshot.users.length, 125);
assert(snapshot.students.every(student => student.grades.length === 4 && student.teachers.length === 4));
assert((await admin.request("audit")).length > 0);
console.log("验证完成：120 名学生、4 位教师、3 个班，3 场四科成绩、专题考核和待提交草稿。");
