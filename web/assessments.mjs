import { randomUUID } from "node:crypto";
import { decimalScore, extraScoreDecimals, hasScorePrecision, scorePrecisionError } from "./score-input.mjs";

const defaults = ["周测", "月考", "期中考", "期末考", "专题小测", "平时成绩", "期末成绩"];
const special = ["缺考", "缓考"];
const key = (...parts) => JSON.stringify(parts);
const clean = (value, limit) => typeof value === "string" && /^[^\x00-\x1f\x7f]+$/.test(value.trim())
  && Buffer.byteLength(value.trim()) <= limit ? value.trim() : "";
const problem = (message, status = 422) => { throw Object.assign(Error(message), { status, assessment: true }); };

export function readAssessments(log) {
  const exams = new Map(), categories = new Map();
  for (const line of log.split("\n")) {
    const [time, actor, event, detail] = line.split("\t");
    if (event === "users-clear") { exams.clear(); categories.clear(); }
    if (event === "student-delete" || event === "student-create") {
      for (const exam of exams.values()) {
        const member = exam.members.get(detail?.trim());
        if (member) member.archived = true;
      }
    }
    if (!event?.startsWith("assessment-")) continue;
    const item = JSON.parse(detail);
    if (event === "assessment-category") {
      const list = categories.get(actor) ?? [];
      categories.set(actor, [...list, item.name]);
      continue;
    }
    if (event === "assessment-create" && item.title) {
      exams.set(item.id, { ...item, owner: actor, members: new Map(), grades: new Map(),
        submitted: new Set(), reviews: new Map(), corrections: new Map(), rules: new Map(), published: false });
      continue;
    }
    const exam = exams.get(item.id);
    if (!exam) continue;
    if (event === "assessment-create" && item.classes) exam.classes.push(...item.classes);
    if (event === "assessment-create" && item.members) {
      for (const [id, name, classId, teachers] of item.members)
        exam.members.set(id, { id, name, classId, teachers });
    }
    if (event === "assessment-rule") exam.rules.set(item.course, item.rule);
    if (event === "assessment-grades") {
      for (const [id, value] of item.rows) {
        const gradeKey = key(id, item.course);
        const before = exam.grades.get(gradeKey) ?? null;
        if (before !== null && JSON.stringify(before) !== JSON.stringify(value)) {
          const history = exam.corrections.get(gradeKey) ?? [];
          history.push({ time, actor, before: describeGrade(before), after: describeGrade(value), reason: item.reason });
          exam.corrections.set(gradeKey, history);
        }
        exam.grades.set(gradeKey, value);
      }
    }
    if (event === "assessment-submit") exam.submitted.add(key(item.classId, item.course));
    if (event === "assessment-return") exam.submitted.delete(key(item.classId, item.course));
    if (event === "assessment-publish") exam.published = true;
    if (event === "assessment-request") exam.reviews.set(key(item.student, item.course), { ...item, time });
    if (event === "assessment-resolve") {
      exam.reviews.set(key(item.student, item.course), { ...exam.reviews.get(key(item.student, item.course)), response: item.response, reviewer: actor });
      if (item.after !== undefined) {
        const gradeKey = key(item.student, item.course);
        const before = exam.grades.get(gradeKey) ?? null;
        if (JSON.stringify(before) !== JSON.stringify(item.after)) {
          const history = exam.corrections.get(gradeKey) ?? [];
          history.push({ time, actor, before: describeGrade(before), after: describeGrade(item.after), reason: item.response });
          exam.corrections.set(gradeKey, history);
        }
        exam.grades.set(gradeKey, item.after);
      }
    }
  }
  return { exams, categories };
}

const catalog = (state, user) => [...new Set([...defaults, ...(state.categories.get(user.username) ?? [])])];
const metadata = e => ({ id: e.id, title: e.title, date: e.date, category: e.category, term: e.term,
  courses: e.courses, classes: e.classes, published: e.published, owner: e.owner });
const sortExams = list => list.sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);
const memberCourses = member => Object.keys(member.teachers);
const ruleAt = (exam, course) => exam.rules.get(course) ?? { maximum: 100 };
const storedGrade = (exam, id, course) => exam.grades.get(key(id, course)) ?? null;
const componentsOf = grade => grade && typeof grade === "object" ? grade : undefined;
const describeGrade = grade => componentsOf(grade) ? `平时 ${grade.usual} / 期末 ${grade.final}` : grade;
const inRange = (value, max) => Number.isFinite(value) && value >= 0 && value <= max;
const validValue = (value, rule) => special.includes(value) || (rule.weights
  ? !!componentsOf(value) && inRange(value.usual, rule.usualMax) && inRange(value.final, rule.finalMax)
  : inRange(value, rule.maximum));
const preciseValue = value => special.includes(value) || (componentsOf(value)
  ? hasScorePrecision(value.usual) && hasScorePrecision(value.final)
  : hasScorePrecision(value));
const valueAt = (exam, id, course) => {
  const grade = storedGrade(exam, id, course);
  if (!componentsOf(grade)) return grade;
  const rule = ruleAt(exam, course);
  const fraction = (grade.usual / rule.usualMax * rule.weights.usual + grade.final / rule.finalMax * rule.weights.final) / 100;
  return Math.min(rule.maximum, Number((fraction * rule.maximum).toFixed(2)));
};
const gradeDetails = (exam, id, course) => ({
  value: valueAt(exam, id, course), components: componentsOf(storedGrade(exam, id, course)), rule: ruleAt(exam, course),
});
const cohort = (exam, classId, course) => [...exam.members.values()].filter(m =>
  !m.archived && m.classId === classId && Object.hasOwn(m.teachers, course));

function canSeeMember(member, user, visible) {
  return user.role === 0 || (!member.archived && (visible.has(member.id) ||
    (user.role === 1 && Object.values(member.teachers).some(ids => ids.includes(user.username)))));
}
function canWriteMember(member, user, visible) {
  return user.role === 1 && canSeeMember(member, user, visible) &&
    Object.hasOwn(member.teachers, user.course) && member.teachers[user.course].includes(user.username);
}
function gradeOf(className) {
  return className?.normalize("NFKC").trim().match(
    /^(?:[一二三四五六七八九十\d]+年级|[初高大][一二三四1234]|(?:20)?\d{2}级)/u,
  )?.[0];
}
function visibleExam(exam, user, visible) {
  if (user.role === 0) return true;
  if (user.role === 2 && !exam.published) return false;
  return [...exam.members.values()].some(m => canSeeMember(m, user, visible));
}
function progress(exam) {
  return exam.classes.flatMap(c => exam.courses.map(course => {
    const members = cohort(exam, c.id, course);
    return { classId: c.id, course, total: members.length,
      done: members.filter(m => valueAt(exam, m.id, course) !== null).length,
      submitted: exam.submitted.has(key(c.id, course)) };
  }).filter(row => row.total));
}
const ruleLocked = (exam, course) => exam.published
  || exam.classes.some(c => exam.submitted.has(key(c.id, course)));

function assessmentAverage(exam, classId, course, user, visible) {
  const scores = cohort(exam, classId, course)
    .filter(member => canSeeMember(member, user, visible))
    .map(member => valueAt(exam, member.id, course))
    .filter(value => typeof value === "number");
  if (scores.length) return {
    count: scores.length,
    average: scores.reduce((sum, value) => sum + value, 0) / scores.length,
    maximum: ruleAt(exam, course).maximum,
  };
}

export function publishedClassTrend(state, classId, course, user, visible, includeCategory = false) {
  return sortExams([...state.exams.values()].filter(exam => exam.published)).reverse().flatMap(exam => {
    const summary = assessmentAverage(exam, classId, course, user, visible);
    return summary ? [{
      time: exam.date, exam: exam.title, count: summary.count, score: summary.average, maximum: summary.maximum,
      ...(includeCategory ? { category: exam.category } : {}),
    }] : [];
  });
}

export function publishedClassOptions(state, user, visible) {
  const classes = new Map();
  for (const exam of sortExams([...state.exams.values()].filter(exam => exam.published))) {
    for (const member of exam.members.values()) {
      if (member.archived || !canSeeMember(member, user, visible)) continue;
      const courses = memberCourses(member).filter(course => user.role === 0 || user.course === course);
      if (!courses.length) continue;
      const record = classes.get(member.classId) ?? {
        id: member.classId, name: exam.classes.find(c => c.id === member.classId)?.name, courses: new Set(),
      };
      for (const course of courses) record.courses.add(course);
      classes.set(member.classId, record);
    }
  }
  return [...classes.values()].map(record => ({ ...record, courses: [...record.courses].sort() }));
}

export function gradingExams(state, user, visible) {
  return sortExams([...state.exams.values()]).flatMap(exam => {
    const rows = Object.fromEntries([...exam.members.values()]
      .filter(member => !member.archived && visible.has(member.id) && canWriteMember(member, user, visible))
      .map(member => [member.id, {
        classId: member.classId,
        ...gradeDetails(exam, member.id, user.course),
        locked: !exam.published && exam.submitted.has(key(member.classId, user.course)),
      }]));
    if (!Object.keys(rows).length) return [];
    const { id, title, date, category, classes, published } = exam;
    return [{ id, title, date, category, classes, published, rule: ruleAt(exam, user.course),
      canSetRule: !ruleLocked(exam, user.course), rows }];
  });
}

export function queryExams(state, user) {
  return sortExams([...state.exams.values()]).flatMap(exam => {
    const member = exam.members.get(user.username);
    if (user.role === 2 && (!exam.published || !member || member.archived)) return [];
    const { id, title, date, classes, published } = exam;
    const courses = user.role === 2 ? memberCourses(member) : exam.courses;
    return [{ id, title, date, courses, classes, published }];
  });
}

export function scopedAssessmentGrades(state, user, snapshot, id, course) {
  const exam = state.exams.get(id);
  if (!exam || !exam.courses.includes(course)) return;
  const members = [...exam.members.values()].filter(member => memberCourses(member).includes(course));
  const rows = members.map(member => ({
    id: member.id, name: member.name, classId: member.classId, ...gradeDetails(exam, member.id, course),
  }));
  if (user.role === 2) {
    const own = exam.members.get(user.username);
    if (!exam.published || !own || own.archived || !memberCourses(own).includes(course)) return;
    const classmates = new Set((snapshot.classRanking ?? []).map(member => member.id));
    const cohort = rows.filter(row => row.classId === own.classId && !exam.members.get(row.id).archived);
    const scores = cohort.map(row => row.value).filter(value => typeof value === "number").sort((a, b) => b - a);
    return {
      className: exam.classes.find(item => item.id === own.classId)?.name,
      rankedCount: scores.length,
      rows: cohort.filter(row => classmates.has(row.id)).map(row => ({
        ...row, rank: typeof row.value === "number" ? scores.indexOf(row.value) + 1 : null,
      })),
    };
  }
  return { rows };
}

export function assessmentProfiles(state, student, user) {
  return sortExams([...state.exams.values()]).flatMap(e => {
    const member = e.members.get(student.id);
    if (!member || member.archived || (user.role === 2 && !e.published)) return [];
    const values = Object.fromEntries(memberCourses(member).map(course => [course, user.role === 1 && !e.published && !member.teachers[course].includes(user.username)
      ? null : valueAt(e, student.id, course)]));
    return [{ id: e.id, date: e.date, type: e.title, category: e.category, term: e.term, published: e.published,
      scores: Object.fromEntries(Object.entries(values).map(([c, v]) => [c, typeof v === "number" ? v : null])),
      maximums: Object.fromEntries(memberCourses(member).map(c => [c, ruleAt(e, c).maximum])),
      components: Object.fromEntries(memberCourses(member).flatMap(c => {
        const component = componentsOf(storedGrade(e, student.id, c));
        return component && typeof values[c] === "number" ? [[c, component]] : [];
      })),
      statuses: Object.fromEntries(Object.entries(values).filter(([,v]) => typeof v === "string")) }];
  });
}

// Keep each event within the C audit record size and commit all parts together.
function chunks(base, field, rows) {
  const output = [];
  let part = [];
  for (const row of rows) {
    if (part.length && Buffer.byteLength(JSON.stringify({ ...base, [field]: [...part, row] })) >= 1850) {
      output.push({ ...base, [field]: part });
      part = [];
    }
    part.push(row);
  }
  if (part.length) output.push({ ...base, [field]: part });
  return output;
}

export function mountAssessments(app, { rpc, readCommittedAudit, parseCSV }) {
  async function context(req) {
    const user = req.session.user;
    const snapshot = await rpc("snapshot", user.username);
    if (snapshot.error) problem(snapshot.error, 403);
    const state = readAssessments(await readCommittedAudit());
    return { user, snapshot, state, visible: new Map(snapshot.data.students.map(s => [s.id, s])) };
  }
  const endpoint = fn => async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (e.assessment) res.status(e.status).json({ error: e.message });
      else next(e);
    }
  };
  function examFor(ctx, id) {
    const exam = ctx.state.exams.get(id);
    if (!exam || !visibleExam(exam, ctx.user, ctx.visible)) problem("无权查看该考试", 403);
    return exam;
  }
  async function save(ctx, res, revision, kind, parts) {
    if (revision !== ctx.snapshot.revision) problem("数据已更新，请刷新后重试", 409);
    const result = await rpc("assessment", ctx.user.username,
      { kind, parts: parts.map(part => JSON.stringify(part)) }, revision);
    res.status(result.error ? 409 : 200).json(result);
  }
  function create(ctx, input) {
    const { user, snapshot, state } = ctx;
    if (user.role === 2) problem("无权创建考试", 403);
    const title = clean(input.title, 90), term = clean(input.term, 45), category = input.category;
    const date = input.date;
    if (!title || !term || !catalog(state, user).includes(category) || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
      problem("请填写考试名称、分类、学期和有效日期");
    if (user.role === 1 && (!Array.isArray(input.classIds) || !input.classIds.length ||
        input.classIds.some(id => !snapshot.data.classes.some(c => !c.inactive && c.id === id))))
      problem("请选择有授课学生的班级");
    const classes = snapshot.data.classes.filter(c => !c.inactive && (user.role === 0 || input.classIds.includes(c.id)));
    const teacherCourses = new Map(snapshot.data.users.filter(u => u.role === 1).map(u => [u.username, u.course]));
    const courses = new Set();
    const members = [];
    for (const student of snapshot.data.students) {
      if (!classes.some(c => c.id === student.classId)) continue;
      if (user.role === 1 && !student.teachers.includes(user.username)) continue;
      const teachers = Object.create(null);
      for (const username of student.teachers) {
        const course = teacherCourses.get(username);
        if (!course || (user.role === 1 && course !== user.course)) continue;
        courses.add(course);
        (teachers[course] ??= []).push(username);
      }
      if (Object.keys(teachers).length) members.push([student.id, student.name, student.classId, teachers]);
    }
    if (!members.length) problem("所选范围还没有已分配任课教师的学生");
    if ([...state.exams.values()].some(e => e.owner === user.username && e.title === title && e.date === date && e.term === term))
      problem("已有同名同日考试", 409);
    const id = randomUUID();
    const usedClasses = classes.filter(c => members.some(m => m[2] === c.id)).map(({ id, name }) => ({ id, name }));
    const sortedCourses = [...courses].sort();
    if (Buffer.byteLength(JSON.stringify(sortedCourses)) > 1200) problem("考核科目清单过长");
    return [{ id, title, date, category, term, courses: sortedCourses, classes: [],
      order: state.exams.size }, ...chunks({ id }, "classes", usedClasses), ...chunks({ id }, "members", members)];
  }
  function writeRows(ctx, exam, classId, rows, reason, overwrite) {
    if (!rows.length) problem("没有可保存的成绩");
    const course = ctx.user.course;
    const seen = new Set();
    const encoded = rows.map(({ id, value }) => {
      const m = exam.members.get(id);
      if (!m || m.classId !== classId || !canWriteMember(m, ctx.user, ctx.visible))
        problem("学生不在本场考试的任教名单中", 403);
      if (seen.has(id) || !validValue(value, ruleAt(exam, course))) problem("学号重复或成绩超出当前评分规则");
      if (!preciseValue(value)) problem(scorePrecisionError);
      seen.add(id);
      const before = valueAt(exam, id, course);
      if (before !== null && !overwrite) problem("已有成绩，请确认更正");
      return [id, componentsOf(value) ? { usual: value.usual, final: value.final } : value];
    });
    if (!exam.published && exam.submitted.has(key(classId, course))) problem("该班科目已提交，请联系管理员退回", 409);
    if (exam.published && !reason) problem("更正已发布成绩须填写原因");
    return chunks({ id: exam.id, course, ...(reason ? { reason } : {}) }, "rows", encoded);
  }
  app.get("/api/assessments", endpoint(async (req, res) => {
    const ctx = await context(req);
    const exams = sortExams([...ctx.state.exams.values()].filter(e => visibleExam(e, ctx.user, ctx.visible)));
    res.json({ revision: ctx.snapshot.revision, data: { exams: exams.map(metadata), categories: catalog(ctx.state, ctx.user) } });
  }));
  app.get("/api/assessments/corrections", endpoint(async (req, res) => {
    const ctx = await context(req), exam = examFor(ctx, req.query.id);
    const member = exam.members.get(req.query.student);
    if (!member || !ctx.visible.has(member.id) || !canWriteMember(member, ctx.user, ctx.visible))
      problem("无权查看该成绩的修改记录", 403);
    res.json({
      revision: ctx.snapshot.revision,
      data: exam.corrections.get(key(member.id, ctx.user.course)) ?? [],
    });
  }));
  app.get("/api/assessments/grade-ranking", endpoint(async (req, res) => {
    const ctx = await context(req);
    const exam = examFor(ctx, req.query.id);
    const student = exam.members.get(req.query.student);
    if (!exam.published || !student || student.archived || !ctx.visible.has(student.id))
      problem("仅可查看已发布考试中授权学生的年级排名", 403);
    const classNames = new Map(exam.classes.map(c => [c.id, c.name]));
    const grade = gradeOf(classNames.get(student.classId));
    if (!grade) problem("考试时的班级名称缺少年级标识，无法计算年级排名。");
    const courses = memberCourses(student).sort();
    const sameCourses = key(...courses);
    const maximum = courses.reduce((sum, course) => sum + ruleAt(exam, course).maximum, 0);
    const ranked = [...exam.members.values()].flatMap(member => {
      if (member.archived || gradeOf(classNames.get(member.classId)) !== grade ||
          key(...memberCourses(member).sort()) !== sameCourses) return [];
      const scores = courses.map(course => valueAt(exam, member.id, course));
      if (!scores.length || scores.some(score => typeof score !== "number")) return [];
      const total = scores.reduce((sum, score) => sum + Math.round(score * 100), 0);
      return [{ member, total }];
    }).sort((a, b) => b.total - a.total || a.member.id.localeCompare(b.member.id));
    let rank = 0;
    const rows = ranked.map(({ member, total }, index) => {
      if (total !== ranked[index - 1]?.total) rank = index + 1;
      const own = member.id === student.id;
      return {
        name: ctx.user.role === 0 || ctx.visible.has(member.id) ? member.name : "匿名学生",
        className: classNames.get(member.classId), own, rank, total: total / 100,
      };
    });
    res.json({ revision: ctx.snapshot.revision, data: { grade, courses, maximum, rows } });
  }));
  app.get("/api/assessments/detail", endpoint(async (req, res) => {
    const ctx = await context(req), exam = examFor(ctx, req.query.id);
    const members = [...exam.members.values()].filter(m => canSeeMember(m, ctx.user, ctx.visible));
    const rows = members.flatMap(m => memberCourses(m).map(course => ({
      student: m.id, name: m.name, classId: m.classId, course, ...gradeDetails(exam, m.id, course),
      writable: canWriteMember(m, ctx.user, ctx.visible) && course === ctx.user.course,
      review: ctx.user.role === 0 || ctx.user.role === 2 || (course === ctx.user.course && canWriteMember(m, ctx.user, ctx.visible))
        ? exam.reviews.get(key(m.id, course)) : undefined,
    })).filter(row => ctx.user.role !== 1 || row.writable || exam.published));
    const groups = ctx.user.role === 0 ? progress(exam) : progress(exam).filter(group =>
      group.course === ctx.user.course && cohort(exam, group.classId, group.course).some(m => canWriteMember(m, ctx.user, ctx.visible)));
    const summaries = ctx.user.role === 2 ? [] : sortExams([...ctx.state.exams.values()]
      .filter(e => e.published && e.term === exam.term && e.category === exam.category))
      .flatMap(e => e.classes.flatMap(c => e.courses.flatMap(course => {
        if (ctx.user.role === 1 && ctx.user.course !== course) return [];
        const summary = assessmentAverage(e, c.id, course, ctx.user, ctx.visible);
        return summary ? [{ id: e.id, title: e.title, date: e.date, classId: c.id, course, ...summary }] : [];
      })));
    const canSetRule = ctx.user.role === 1 && rows.some(row => row.writable) && !ruleLocked(exam, ctx.user.course);
    res.json({ revision: ctx.snapshot.revision, data: { rows, groups, summaries, canSetRule } });
  }));
  app.post("/api/assessments/change", endpoint(async (req, res) => {
    const ctx = await context(req);
    const { kind, id, classId, course, student, revision } = req.body;
    const { user, state, visible } = ctx;
    if (kind === "category") {
      const name = clean(req.body.name, 45);
      if (user.role === 2) problem("无权添加分类", 403);
      if (!name || catalog(state, user).includes(name)) problem("分类名称无效或已存在");
      return save(ctx, res, revision, kind, [{ name }]);
    }
    if (kind === "create") return save(ctx, res, revision, kind, create(ctx, req.body));
    const exam = examFor(ctx, id);
    if (kind === "rule") {
      if (user.role !== 1 || !exam.courses.includes(user.course) ||
          ![...exam.members.values()].some(m => !m.archived && visible.has(m.id) && canWriteMember(m, user, visible)))
        problem("无权设置该科目的评分规则", 403);
      if (ruleLocked(exam, user.course))
        problem("本科目已有提交或发布记录，无法调整评分规则", 409);
      const { maximum, weighted, usualMax, finalMax, usualWeight, finalWeight } = req.body;
      const validMaximum = value => inRange(value, 10000) && value >= 0.01 && hasScorePrecision(value);
      if (!validMaximum(maximum) || typeof weighted !== "boolean") problem("请填写有效的科目满分");
      if (weighted && (!validMaximum(usualMax) || !validMaximum(finalMax) || !inRange(usualWeight, 100)
          || !inRange(finalWeight, 100) || Math.abs(usualWeight + finalWeight - 100) > 1e-9))
        problem("请填写有效的分项满分，两项占比合计须为 100%");
      const rule = weighted ? { maximum, usualMax, finalMax, weights: { usual: usualWeight, final: finalWeight } } : { maximum };
      for (const m of exam.members.values()) {
        const grade = storedGrade(exam, m.id, user.course);
        if (grade !== null && !validValue(grade, rule)) problem("现有成绩与新规则不兼容，请核对录入方式和满分", 409);
      }
      return save(ctx, res, revision, kind, [{ id, course: user.course, rule }]);
    }
    const member = exam.members.get(student);
    const reason = clean(req.body.reason, 300);
    if (kind === "grades") return save(ctx, res, revision, kind, writeRows(ctx, exam, classId, [{ id: student, value: req.body.value }], reason, true));
    if (kind === "submit") {
      const members = cohort(exam, classId, user.course);
      if (exam.published || !members.some(m => canWriteMember(m, user, visible))) problem("无权提交该班成绩", 403);
      if (members.some(m => valueAt(exam, m.id, user.course) === null)) problem("请先补齐本班本科目的记录");
      if (exam.submitted.has(key(classId, user.course))) problem("该班科目已提交", 409);
      return save(ctx, res, revision, kind, [{ id, classId, course: user.course }]);
    }
    if (kind === "publish" || kind === "return") {
      if (user.role !== 0 || exam.published) problem("无权更改发布状态", 403);
      const groups = progress(exam);
      if (kind === "publish" && (!groups.length || groups.some(g => !g.submitted || g.done !== g.total)))
        problem("须等所有班级科目提交并确认后发布");
      if (kind === "return" && !groups.some(g => g.classId === classId && g.course === course && g.submitted))
        problem("请选择已提交的班级科目");
      return save(ctx, res, revision, kind, [{ id, classId, course }]);
    }
    if (kind === "request" || kind === "resolve") {
      const before = valueAt(exam, student, course), review = exam.reviews.get(key(student, course));
      if (!exam.published || !member || member.archived || before === null || !reason) problem("请选择已发布的成绩并填写说明");
      if (kind === "request" && user.role === 2 && user.username === student && !review)
        return save(ctx, res, revision, kind, [{ id, student, course, reason }]);
      if (kind === "resolve" && course === user.course && canWriteMember(member, user, visible) && review && !review.response) {
        const value = req.body.value;
        if (value !== undefined && !validValue(value, ruleAt(exam, course))) problem("更正成绩无效");
        if (value !== undefined && !preciseValue(value)) problem(scorePrecisionError);
        const after = componentsOf(value) ? { usual: value.usual, final: value.final } : value;
        return save(ctx, res, revision, kind, [{ id, student, course, response: reason, before, after }]);
      }
      problem("无权处理该复核或复核已存在", 403);
    }
    problem("操作无效", 404);
  }));

  const csv = (res, filename, rows) => {
    const escaped = value => '"' + String(value ?? "").replace(/^[=+\-@\t\r\n]/, "'$&").replaceAll('"', '""') + '"';
    res.attachment(filename).type("text/csv").send("\uFEFF" + rows.map(row => row.map(escaped).join(",")).join("\r\n") + "\r\n");
  };
  app.get("/api/assessments/export", endpoint(async (req, res) => {
    const ctx = await context(req), { user, visible } = ctx;
    if (req.query.term && user.role === 2) {
      const rows = [["学期","考试日期","考试名称","考试分类","考试时班级","科目","成绩","满分","平时成绩","期末成绩"]];
      for (const exam of sortExams([...ctx.state.exams.values()])) {
        const member = exam.members.get(user.username);
        if (!exam.published || exam.term !== req.query.term || !member || !canSeeMember(member, user, visible)) continue;
        for (const course of memberCourses(member)) {
          const { value, components, rule } = gradeDetails(exam, member.id, course);
          rows.push([exam.term, exam.date, exam.title, exam.category, exam.classes.find(c => c.id === member.classId)?.name,
            course, value ?? "未录入", rule.maximum, components?.usual, components?.final]);
        }
      }
      return csv(res, "term-transcript.csv", rows);
    }
    const exam = examFor(ctx, req.query.id), classId = Number(req.query.classId);
    const template = req.query.template === "1";
    if (template && user.role !== 1) problem("只有教师可以下载录入模板", 403);
    const weighted = ruleAt(exam, user.course).weights;
    const rows = template ? [weighted ? ["学号","姓名","科目","平时成绩","期末成绩"] : ["学号","姓名","科目","成绩"]]
      : [["学号","姓名","科目","成绩","考试名称","考试日期","学期","考试时班级","满分","平时成绩","期末成绩"]];
    for (const m of exam.members.values()) {
      if ((Number.isFinite(classId) && m.classId !== classId) || !canSeeMember(m, user, visible)) continue;
      for (const course of memberCourses(m)) {
        if (req.query.course !== undefined && course !== req.query.course) continue;
        if (user.role === 1 && (course !== user.course || (!exam.published && !canWriteMember(m, user, visible)))) continue;
        if (template && !canWriteMember(m, user, visible)) continue;
        const { value, components, rule } = gradeDetails(exam, m.id, course);
        const row = [m.id, m.name, course];
        rows.push(template ? [...row, "", ...(weighted ? [""] : [])]
          : [...row, value ?? "未录入", exam.title, exam.date, exam.term, exam.classes.find(c => c.id === m.classId)?.name,
            rule.maximum, components?.usual, components?.final]);
      }
    }
    return csv(res, template ? "assessment-template.csv" : "assessment-results.csv", rows);
  }));
  app.post("/api/assessments/preview", endpoint(async (req, res) => {
    const ctx = await context(req), exam = examFor(ctx, req.body.id);
    const { user, visible, snapshot } = ctx;
    const { classId, text, overwrite } = req.body;
    if (user.role !== 1) problem("只有教师可以导入", 403);
    if (typeof text !== "string") problem("请选择 CSV 文件");
    let parsed;
    try { parsed = parseCSV(text); } catch (e) { problem(e.message); }
    const rule = ruleAt(exam, user.course);
    const columns = rule.weights ? ["平时成绩", "期末成绩"] : ["成绩"];
    if (parsed[0]?.fields[0] === "学号" && parsed[0].fields[3] === columns[0]) parsed.shift();
    if (!parsed.length || parsed.length > 250) problem("请选择含 1 至 250 条记录的 CSV");
    const seen = new Set();
    const number = value => decimalScore.test(value) ? Number(value) : null;
    const rows = parsed.map(({ fields: [id, name, course, ...grades], line }) => {
      const member = exam.members.get(id);
      const [first, second] = grades.map(value => value.trim());
      const score = special.includes(first) && !second ? first : rule.weights
        ? { usual: number(first), final: number(second) } : number(first);
      const original = valueAt(exam, id, user.course);
      const error = grades.length !== columns.length ? "需要学号、姓名、科目、" + columns.join("、")
        : !member || member.classId !== classId || !canWriteMember(member, user, visible) ? "学号不在本班任教名单"
        : name && name !== member.name ? "姓名不匹配"
        : course !== user.course ? "科目与任教科目不符"
        : seen.has(id) ? "学号重复"
        : [first, second].some(value => extraScoreDecimals.test(value)) ? scorePrecisionError
        : !validValue(score, rule) ? "成绩须符合评分规则。缺考或缓考填在首个成绩列"
        : original !== null && overwrite !== true ? "已有记录，请确认更正" : "";
      seen.add(id);
      return { id, name, score, line, raw: grades.join(" / "), original, error };
    });
    const token = randomUUID();
    req.session.assessmentPreview = { token, id: exam.id, classId, overwrite: overwrite === true,
      rows, revision: snapshot.revision, expiry: Date.now() + 120000 };
    res.json({ data: { token, rows } });
  }));
  app.post("/api/assessments/commit", endpoint(async (req, res) => {
    const p = req.session.assessmentPreview;
    if (!p || p.token !== req.body.token || p.expiry < Date.now() || p.rows.some(r => r.error))
      problem("预览无效或已过期，请重新预览", 409);
    const ctx = await context(req), exam = examFor(ctx, p.id);
    const parts = writeRows(ctx, exam, p.classId, p.rows.map(row => ({ id: row.id, value: row.score })),
      clean(req.body.reason, 300), p.overwrite);
    req.session.assessmentPreview = null;
    return save(ctx, res, p.revision, "grades", parts);
  }));
}
