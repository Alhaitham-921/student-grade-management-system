import { mountAssessments, readAssessments, assessmentProfiles, publishedClassTrend, publishedClassOptions, gradingExams, queryExams, scopedAssessmentGrades } from "./assessments.mjs";
import { decimalScore, extraScoreDecimals, hasScorePrecision, scorePrecisionError } from "./score-input.mjs";
import { gradeHistory } from "./grade-history.mjs";
import express from "express";
import session from "express-session";
import createStore from "memorystore";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.SGMS_WORKER || !process.env.SGMS_DATA)
  throw Error("请使用项目根目录的启动网页端.ps1");
const host = process.env.HOST || "127.0.0.1";
const portableMode = process.env.SGMS_PORTABLE_MODE;
const portableDemo = portableMode === "demo";
if (portableMode && host !== "127.0.0.1")
  throw Error("便携版只能监听本机地址");
const child = spawn(process.env.SGMS_WORKER, portableDemo ? ["--portable-demo"] : [], {
  cwd: process.env.SGMS_DATA,
  windowsHide: true,
  shell: false,
  stdio: ["pipe", "pipe", "inherit"],
});
let latestRevision = 1;
let sequence = 0,
  alive = false;
const pending = new Map();
const ready = new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", () =>
    reject(Error("C数据进程未能启动，请检查目录锁和数据")),
  );
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    try {
      const r = JSON.parse(line);
      if (r.ready) {
        alive = true;
        resolve();
        return;
      }
      if (r.revision) latestRevision = r.revision;
      const item = pending.get(r.id);
      if (item) {
        pending.delete(r.id);
        clearTimeout(item.timer);
        item.resolve(r);
      }
    } catch {
      child.kill();
    }
  });
});
child.on("exit", () => {
  alive = false;
  for (const p of pending.values()) {
    clearTimeout(p.timer);
    p.reject(Error("数据进程已退出，请重启服务并刷新核对操作结果"));
  }
  pending.clear();
});
function rpc(op, actor = "", params = {}, revision = 0) {
  return new Promise((resolve, reject) => {
    if (!alive || pending.size >= 100)
      return reject(Error("数据服务不可用或请求过多"));
    const id = ++sequence;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error("操作结果未确认，请刷新核对"));
      child.kill();
    }, 30000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(
      JSON.stringify({ id, op, actor, params, revision }) + "\n",
    );
  });
}
await ready;
const app = express(),
  Store = createStore(session);
const sessionStore = new Store({ checkPeriod: 60000, max: 1000 });
async function revoke(username, except) {
  const sessions = await new Promise((resolve, reject) =>
    sessionStore.all((e, s) => (e ? reject(e) : resolve(s))),
  );
  for (const [id, s] of Object.entries(sessions))
    if (id !== except && (!username || s.user?.username === username))
      await new Promise((resolve) => sessionStore.destroy(id, resolve));
}
app.disable("x-powered-by");
app.use(express.json({ limit: "9mb" }));
app.use(
  session({
    ...(portableMode && { name: portableDemo ? "sgms.demo.sid" : "sgms.local.sid" }),
    secret: randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    store: sessionStore,
    rolling: true,
    cookie: { httpOnly: true, sameSite: "strict", maxAge: 1800000 },
  }),
);
function validText(v) {
  if (typeof v === "string") return !v.includes("\0");
  if (v && typeof v === "object") return Object.values(v).every(validText);
  return true;
}
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!validText(req.body))
    return res.status(422).json({ error: "文本不能包含空字符" });
  if (!alive) return res.status(503).json({ error: "数据服务不可用" });
  if (!req.session.csrf) req.session.csrf = randomBytes(24).toString("hex");
  if (req.method !== "GET" && req.get("x-csrf-token") !== req.session.csrf)
    return res.status(403).json({ error: "请求校验失败，请刷新页面" });
  next();
});
const failures = new Map();
app.get("/api/session", (req, res) =>
  res.json({
    user: req.session.user || null,
    csrf: req.session.csrf,
    revision: latestRevision,
    testMode: process.env.SGMS_DEMO === "1",
    portableDemo,
  }),
);
app.post("/api/login", async (req, res, next) => {
  try {
    const key = req.ip + "|" + String(req.body.username).slice(0, 20),
      f = failures.get(key);
    if (f && f.until > Date.now())
      return res.status(429).json({ error: "登录暂时锁定，请一分钟后重试" });
    const r = await rpc("login", "", req.body);
    if (r.error) {
      const count = (f?.count || 0) + 1;
      if (failures.size > 1000) failures.clear();
      failures.set(key, {
        count: count >= 3 ? 0 : count,
        until: count >= 3 ? Date.now() + 60000 : 0,
      });
      return res.status(401).json(r);
    }
    failures.delete(key);
    await new Promise((resolve, reject) =>
      req.session.regenerate((e) => (e ? reject(e) : resolve())),
    );
    req.session.user = r.data;
    req.session.csrf = randomBytes(24).toString("hex");
    res.json({ ...r, csrf: req.session.csrf });
  } catch (e) {
    next(e);
  }
});
app.post("/api/logout", (req, res) =>
  req.session.destroy(() => res.json({ data: true })),
);
app.use("/api", (req, res, next) =>
  req.session.user ? next() : res.status(401).json({ error: "请先登录" }),
);
function examRounds(log) {
  const rounds = [];
  for (const [index, line] of log.split("\n").entries()) {
    const [, , action, detail] = line.split("\t");
    if (action === "users-clear") rounds.length = 0;
    if (action === "exam-round") rounds.push({ ...JSON.parse(detail), id: index + 1 });
  }
  return rounds.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}
function courseHistory(log, students, course) {
  const current = new Map();
  for (const student of students) {
    const grade = student.grades.find(g => g.course === course);
    if (grade) current.set(student.id, Math.fround(grade.score));
  }
  return gradeHistory(log, current, course);
}
function roundGrades(log, students, course, roundId) {
  return new Map([...courseHistory(log, students, course)].flatMap(([id, records]) => {
    const result = records.find(record => record.roundId === roundId);
    return result ? [[id, result.score]] : [];
  }));
}
app.get("/api/snapshot", async (req, res, next) => {
  try {
    const user = req.session.user;
    const result = await rpc("snapshot", user.username);
    if (result.data) {
      const log = await readCommittedAudit();
      result.data.rounds = examRounds(log);
      const assessments = readAssessments(log);
      if (user.role !== 1) result.data.queryExams = queryExams(assessments, user);
      if (user.role !== 2) {
        const visible = new Map(result.data.students.map(student => [student.id, student]));
        result.data.publishedClasses = publishedClassOptions(assessments, user, visible);
        if (user.role === 1) result.data.gradingExams = gradingExams(assessments, user, visible);
      }
      if (user.role === 1 && result.data.rounds.length) {
        const histories = courseHistory(log, result.data.students, user.course);
        for (const student of result.data.students)
          student.roundScores = Object.fromEntries((histories.get(student.id) ?? []).filter(r => r.roundId).map(r => [r.roundId, r.score]));
      }
      if (user.role === 2 && result.data.rounds.length) {
        const own = result.data.students[0];
        const byCourse = new Map((own?.grades ?? []).map(({ course }) => [
          course, new Set(courseHistory(log, [own], course).get(own.id).map(record => record.roundId)),
        ]));
        result.data.rankingRounds = result.data.rounds.flatMap(round => {
          const courses = round.courses.filter(course => byCourse.get(course)?.has(round.id));
          return courses.length ? [{ ...round, courses }] : [];
        });
      }
    }
    res.json(result);
  } catch (e) {
    next(e);
  }
});
app.get("/api/grade-scope", async (req, res, next) => {
  try {
    const { exam, course } = req.query;
    const user = req.session.user;
    if (user.role === 1) return res.status(403).json({ error: "请通过任教科目查看考试成绩" });
    if (typeof exam !== "string" || typeof course !== "string" || !course)
      return res.status(422).json({ error: "请选择科目和考试" });
    const snapshot = await rpc("snapshot", user.username);
    if (snapshot.error) return res.status(403).json(snapshot);
    const log = await readCommittedAudit();
    const round = examRounds(log).find(item => String(item.id) === exam && item.courses.includes(course));
    let data;
    if (round) {
      const classId = snapshot.data.students[0]?.classId;
      const members = user.role === 2 ? snapshot.data.classRanking ?? [] : snapshot.data.students;
      const scores = roundGrades(log, members, course, round.id);
      if (user.role === 0 || scores.has(user.username)) {
        data = {
          className: user.role === 2 ? snapshot.data.classes[0]?.name : undefined,
          rows: members.map(member => ({
            id: member.id, name: member.name, classId: member.classId ?? classId, value: scores.get(member.id) ?? null,
          })),
        };
      }
    } else {
      data = scopedAssessmentGrades(readAssessments(log), user, snapshot.data, exam, course);
    }
    if (!data) return res.status(403).json({ error: "无法查看所选科目和考试的成绩" });
    res.json({ data, revision: snapshot.revision });
  } catch (e) {
    next(e);
  }
});
app.post("/api/action/:op", async (req, res, next) => {
  try {
    if (
      !["student", "teacher", "class", "class-teachers", "grade", "password", "seed", "exam-round"].includes(
        req.params.op,
      )
    )
      return res.status(404).json({ error: "操作不存在" });
    let params = req.body.params;
    const user = req.session.user;
    if (req.params.op === "grade" && Number.isFinite(params?.score) && !hasScorePrecision(params.score))
      return res.status(422).json({ error: scorePrecisionError });
    if (req.params.op === "exam-round") {
      if (user.role !== 0) return res.status(403).json({ error: "仅管理员可创建统一考核" });
      const { date, type } = params ?? {};
      if (!["周测", "月考", "期中考", "期末考"].includes(type) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
        return res.status(422).json({ error: "请选择有效的考试日期和类型" });
      const snapshot = await rpc("snapshot", user.username);
      if (snapshot.error) return res.status(403).json(snapshot);
      const courses = [...new Set(snapshot.data.users.filter(u => u.role === 1).map(u => u.course))].sort();
      if (!courses.length) return res.status(422).json({ error: "请先设置任课教师及科目" });
      if (examRounds(await readCommittedAudit()).some(r => r.date === date && r.type === type))
        return res.status(409).json({ error: "该日期已有同类型考核" });
      params = { date, type, courses };
    }
    if (req.params.op === "grade" && params?.roundId !== undefined) {
      if (user.role !== 1 || params.mode !== "new") return res.status(403).json({ error: "录入方式无效" });
      const snapshot = await rpc("snapshot", user.username);
      const student = snapshot.data?.students.find(s => s.id === params.id);
      if (!student) return res.status(403).json({ error: "无权录入该学生成绩" });
      const log = await readCommittedAudit();
      const round = examRounds(log).find(r => r.id === params.roundId && r.courses.includes(user.course));
      if (!round) return res.status(422).json({ error: "考核轮次或科目无效" });
      const records = courseHistory(log, [student], user.course).get(student.id) ?? [];
      if (records.some(r => r.roundId === round.id)) return res.status(409).json({ error: "本轮已录入，请选择更正已有成绩" });
      params = { ...params, exam: round.date + " " + round.type };
    }
    if (req.params.op === "grade" && params?.mode === "correct") {
      const user = req.session.user;
      if (user.role !== 1) return res.status(403).json({ error: "仅任课教师可更正成绩" });
      const snapshot = await rpc("snapshot", user.username);
      if (snapshot.error || snapshot.revision !== req.body.revision)
        return res.status(409).json({ error: "数据已更新，请刷新后重新选择考试" });
      const student = snapshot.data.students.find(s => s.id === params.id);
      const grade = student?.grades.find(g => g.course === user.course);
      if (!grade) return res.status(409).json({ error: "没有可更正的考试" });
      const current = new Map([[student.id, Math.fround(grade.score)]]);
      const records = gradeHistory(await readCommittedAudit(), current, user.course).get(student.id);
      const selected = records.find(r => r.record === params.record);
      if (!selected) return res.status(409).json({ error: "请选择有效的考试记录" });
      params = { ...params, original: selected.score, current: selected === records.at(-1) };
    }
    const r = await rpc(
      req.params.op,
      req.session.user.username,
      params,
      req.body.revision,
    );
    if (!r.error && req.params.op === "password") {
      req.session.user.mustChangePassword = false;
      await revoke(req.session.user.username, req.sessionID);
    }
    if (!r.error && req.params.op === "teacher") {
      // A teacher must sign in again to refresh the course shown in their UI.
      await revoke(req.body.params.id);
    }
    res.status(r.error ? 409 : 200).json(r);
  } catch (e) {
    next(e);
  }
});
import { readFile } from "node:fs/promises";
function parseCSV(text) {
  if (Buffer.byteLength(text) > 8 * 1024 * 1024) throw Error("CSV 超过8 MiB");
  text = text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
  const rows = [];
  let row = [],
    value = "",
    quoted = false,
    closed = false,
    line = 1,
    start = 1;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (c === undefined) throw Error("CSV 引号未闭合");
      else {
        value += c;
        if (c === "\n") line++;
      }
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (c === "," || c === "\n" || c === undefined) {
      row.push(value.replace(/\r$/, ""));
      value = "";
      closed = false;
      if (c !== ",") {
        if (row.some((x) => x !== "")) rows.push({ line: start, fields: row });
        row = [];
        if (c === "\n") line++;
        start = line;
      }
    } else {
      if (closed) throw Error("CSV 闭合引号后有非法字符");
      value += c;
    }
    if (Buffer.byteLength(value) > 511)
      throw Error(`第${line}行字段超过511字节`);
  }
  return rows;
}
app.post("/api/csv/preview", async (req, res, next) => {
  try {
    if (req.session.user.role !== 1)
      return res.status(403).json({ error: "只有教师可以导入" });
    const overwrite = req.body.overwrite === true;
    const { text, classId } = req.body;
    const parsed = parseCSV(text);
    const snap = await rpc("snapshot", req.session.user.username);
    const course = req.session.user.course;
    const preview = [];
    const errors = [],
      rows = [],
      seen = new Set();
    let columns = 0;
    for (const r of parsed) {
      const f = r.fields;
      columns ||= f.length;
      if (
        rows.length === 0 &&
        errors.length === 0 &&
        ["学号", "stuNum"].includes(f[0]) &&
        ["成绩", "score"].includes(f.at(-1))
      )
        continue;
      const id = f[0],
        name = f.length === 4 ? f[1] : "",
        co = f.at(-2),
        raw = f.at(-1),
        s = snap.data.students.find((s) => s.id === id);
      const original = s?.grades.find(g => g.course === course)?.score ?? null;
      const reason =
        f.length !== columns || ![3, 4].includes(f.length)
          ? "列数错误"
          : !s
            ? "学生不存在或无授课权限"
            : s.classId !== classId
              ? "不属于所选班级"
              : snap.data.classes.find((c) => c.id === classId)?.inactive
                ? "班级停用"
                : name && name !== s.name
                  ? "姓名不匹配"
                  : co !== course
                    ? "不是任教科目"
                    : seen.has(id)
                      ? "重复学生"
                      : original !== null && !overwrite
                        ? "已有成绩，不能覆盖"
                        : extraScoreDecimals.test(raw.trim()) ? scorePrecisionError
                        : !decimalScore.test(raw.trim()) ||
                            !Number.isFinite(Number(raw)) ||
                            Number(raw) < 0 ||
                            Number(raw) > 100
                          ? "成绩无效"
                          : null;
      preview.push({ line: r.line, id, name: name || s?.name, course: co, original, raw, error: reason });
      seen.add(id);
      if (reason) errors.push({ line: r.line, error: reason });
      else rows.push({ id, name, course: co, score: Number(raw) });
    }
    if (!rows.length && !errors.length)
      errors.push({ line: 1, error: "没有成绩记录" });
    const token = randomBytes(24).toString("hex");
    req.session.preview = {
      token,
      rows,
      errors,
      classId,
      overwrite,
      revision: snap.revision,
      expires: Date.now() + 120000,
    };
    res.json({ data: { token, rows, errors, preview } });
  } catch (e) {
    next(e);
  }
});
app.post("/api/csv/commit", async (req, res, next) => {
  try {
    const p = req.session.preview;
    req.session.preview = null;
    if (
      !p ||
      p.errors.length ||
      p.token !== req.body.token ||
      p.expires < Date.now()
    )
      return res.status(409).json({ error: "预览已过期，请重新上传" });
    const r = await rpc(
      "batch",
      req.session.user.username,
      { rows: p.rows, classId: p.classId, overwrite: p.overwrite },
      p.revision,
    );
    res.status(r.error ? 409 : 200).json(r);
  } catch (e) {
    next(e);
  }
});
app.get("/api/export", async (req, res, next) => {
  try {
    if (req.session.user.role === 2)
      return res.status(403).json({ error: "无权导出" });
    const r = await rpc("snapshot", req.session.user.username);
    if (r.error) return res.status(403).json(r);
    const { roundId, course } = req.query;
    let scores;
    if (roundId !== undefined) {
      const log = await readCommittedAudit();
      const round = examRounds(log).find(item => String(item.id) === roundId && item.courses.includes(course));
      if (!round || (req.session.user.role === 1 && req.session.user.course !== course))
        return res.status(422).json({ error: "请选择有效的考试和科目" });
      scores = roundGrades(log, r.data.students, course, round.id);
    }
    const esc = (v) => '"' + String(v).replaceAll('"', '""') + '"';
    let csv = "\uFEFF学号,科目,成绩\r\n",
      count = 0;
    for (const s of r.data.students) {
      if (
        req.query.classId !== undefined &&
        s.classId !== Number(req.query.classId)
      )
        continue;
      const grades = scores ? (scores.has(s.id) ? [{ course, score: scores.get(s.id) }] : []) : s.grades;
      for (const g of grades) {
        if (course !== undefined && g.course !== course) continue;
        if (req.session.user.role === 1 && g.course !== req.session.user.course)
          continue;
        csv += [s.id, g.course, g.score].map(esc).join(",") + "\r\n";
        count++;
      }
    }
    if (!count) return res.status(422).json({ error: "没有可导出的成绩" });
    res.attachment("grades.csv").type("text/csv").send(csv);
  } catch (e) {
    next(e);
  }
});
app.post("/api/danger/preview", async (req, res, next) => {
  try {
    if (
      req.session.user.role !== 0 ||
      !["delete", "clear"].includes(req.body.op)
    )
      return res.status(403).json({ error: "无权操作" });
    const r = await rpc("snapshot", req.session.user.username);
    if (r.error) return res.status(403).json(r);
    const s = r.data.students.find((s) => s.id === req.body.id);
    if (req.body.op === "delete" && !s)
      return res.status(422).json({ error: "学生不存在" });
    const token = randomBytes(24).toString("hex");
    req.session.danger = {
      token,
      op: req.body.op,
      id: req.body.id,
      revision: r.revision,
      expires: Date.now() + 120000,
    };
    res.json({
      data: {
        token,
        message:
          req.body.op === "delete"
            ? `将删除 ${s.id} ${s.name} 的档案、成绩、账号和班级关联。`
            : `将清空 ${r.data.students.length} 名学生及所有教师，仅保留管理员和班级定义。`,
      },
    });
  } catch (e) {
    next(e);
  }
});
app.post("/api/danger/commit", async (req, res, next) => {
  try {
    const p = req.session.danger;
    req.session.danger = null;
    if (!p || p.token !== req.body.token || p.expires < Date.now())
      return res.status(409).json({ error: "确认已过期" });
    const result = await rpc(
      p.op,
      req.session.user.username,
      { id: p.id, password: req.body.password, confirm: req.body.confirm },
      p.revision,
    );
    if (!result.error)
      await revoke(p.op === "delete" ? p.id : null, req.sessionID);
    res.json(result);
  } catch (e) {
    next(e);
  }
});
async function readCommittedAudit() {
  const directory = path.join(process.env.SGMS_DATA, ".sgms");
  const marker = await readFile(path.join(directory, "current.dat"));
  const length = marker.readUInt32LE(12);
  const generation = marker.subarray(16, 16 + length).toString("utf8");
  if (!/^[a-f0-9]{32}$/.test(generation)) throw Error("数据标记无效");
  return readFile(path.join(directory, generation, "audit.dat"), "utf8");
}

app.get("/api/exam-radar", async (req, res, next) => {
  try {
    const snapshot = await rpc("snapshot", req.session.user.username);
    const student = snapshot.data?.students.find(s => s.id === req.query.id);
    if (!student) return res.status(403).json({ error: "无权查看该学生的考核" });
    const log = await readCommittedAudit();
    const rounds = examRounds(log).map(r => ({ ...r, scores: Object.fromEntries(r.courses.map(c => [c, null])) }));
    // Older named exams have no shared identifier. Show a separately labelled
    // historical view only when the name and recording day agree.
    const legacy = new Map();
    for (const { course } of student.grades) {
      const records = courseHistory(log, [student], course).get(student.id);
      for (const item of records) {
        if (item.roundId) {
          const round = rounds.find(r => r.id === item.roundId);
          if (round) round.scores[course] = item.score;
        } else if (item.exam) {
          const date = item.time.slice(0, 10);
          const key = JSON.stringify([date, item.exam]);
          if (!legacy.has(key)) legacy.set(key, { id: key, date, type: item.exam, scores: Object.create(null), legacy: true });
          const scores = legacy.get(key).scores;
          scores[course] = Object.hasOwn(scores, course) ? null : item.score;
        }
      }
    }
    const published = assessmentProfiles(readAssessments(log), student, req.session.user);
    res.json({ data: [...published, ...rounds, ...[...legacy.values()].reverse().sort((a,b) => b.date.localeCompare(a.date))], revision: snapshot.revision });
  } catch (error) { next(error); }
});
app.get("/api/grade-trend", async (req, res, next) => {
  try {
    const { scope, id, course } = req.query;
    const user = req.session.user;
    if (!["student", "class"].includes(scope) || typeof id !== "string" ||
        typeof course !== "string" || !course.trim())
      return res.status(400).json({ error: "请选择学生或班级及科目" });
    if ((scope === "class" && user.role === 2) ||
        (user.role === 1 && course !== user.course))
      return res.status(403).json({ error: "无权查看该成绩曲线" });
    const snapshot = await rpc("snapshot", user.username);
    if (snapshot.error) return res.status(403).json(snapshot);
    const visible = new Map(snapshot.data.students.map(student => [student.id, student]));
    const examMode = req.query.series === "exams";
    if (scope === "student" && !visible.has(id))
      return res.status(403).json({ error: "无权查看该成绩曲线" });

    const log = await readCommittedAudit();
    if (!examMode && scope === "student") {
      const records = courseHistory(log, [visible.get(id)], course).get(id) ?? [];
      return res.json({ data: records.map(record => ({ ...record, count: 1 })), revision: snapshot.revision });
    }

    const state = readAssessments(log);
    let points, students;
    if (scope === "class") {
      const current = snapshot.data.classes.some(record => String(record.id) === id);
      const archived = !current && publishedClassOptions(state, user, visible).some(record => String(record.id) === id);
      if (!current && !archived) return res.status(403).json({ error: "无权查看该成绩曲线" });
      points = publishedClassTrend(state, Number(id), course, user, visible, examMode);
      if (!examMode) return res.json({ data: points.slice(-100), revision: snapshot.revision });
      students = snapshot.data.students.filter(student => String(student.classId) === id);
    } else {
      students = [visible.get(id)];
      points = assessmentProfiles(state, students[0], user).reverse().flatMap(exam => {
        const score = exam.scores[course];
        return typeof score === "number"
          ? [{ time: exam.date, exam: exam.type, category: exam.category, score, count: 1, maximum: exam.maximums[course] }]
          : [];
      });
    }

    const histories = courseHistory(log, students, course);
    const scoresByRound = new Map();
    for (const records of histories.values()) {
      for (const { roundId, score } of records) {
        if (!roundId) continue;
        const summary = scoresByRound.get(roundId) ?? { sum: 0, count: 0 };
        summary.sum += score;
        summary.count++;
        scoresByRound.set(roundId, summary);
      }
    }
    for (const round of examRounds(log).reverse()) {
      const summary = scoresByRound.get(round.id);
      if (summary && round.courses.includes(course)) points.push({
        time: round.date, exam: round.type, category: round.type,
        count: summary.count, score: summary.sum / summary.count,
      });
    }
    points.sort((a, b) => a.time.localeCompare(b.time));
    res.json({ data: points, revision: snapshot.revision });
  } catch (e) {
    next(e);
  }
});
app.get("/api/audit", async (req, res, next) => {
  try {
    if (req.session.user.role !== 0 || req.session.user.mustChangePassword)
      return res.status(403).json({ error: "无权查看日志" });
    const log = await readCommittedAudit();
    res.json({ data: log.slice(-200000) });
  } catch (e) {
    next(e);
  }
});

mountAssessments(app, { rpc, readCommittedAudit, parseCSV });

app.use("/api", (req, res) => res.status(404).json({ error: "接口不存在，请刷新页面后重试。" }));

app.use(express.static(path.join(root, "dist")));
app.get("/", (req, res) => res.sendFile(path.join(root, "dist/index.html")));
app.use((e, req, res, next) => {
  console.error(e.message);
  res.status(e.status || 503).json({ error: "服务异常：" + e.message });
});
const server = app.listen(Number(process.env.PORT || 3000), host, () => {
    const { port } = server.address();
    console.log(
      `学生成绩管理系统：http://localhost:${port} （数据：${process.env.SGMS_DATA}）`,
    );
    if (portableMode) console.log("SGMS_READY " + port);
});
function stop() {
  if (portableMode) process.stdin.pause();
  server.close(() => child.stdin.end());
}
process.on("SIGINT", stop);
if (portableMode) {
  process.stdin.once("end", stop);
  process.stdin.resume();
  child.once("exit", () => stop());
}
