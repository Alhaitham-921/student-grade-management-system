import { Metrics, ScoreDistribution, scoreSummary } from "./dashboard";
import { icons, Navigation, homePages, roleNavigation } from "./navigation";
import { AssessmentWorkspace, BatchForm } from "./assessment-workspace";
import { StudentAnalysis } from "./exam-radar";
import { GradeEntry, RuleForm, gradeTargetCategory, gradeTargetLabel, type GradeInput, type GradeMode, type GradeTarget } from "./grade-entry";
import { BookIcon, Status, MyScores, Pagination } from "./components";
import { ClassRanking } from "./class-ranking";
import { GradeRanking } from "./grade-ranking";
import { ClassAnalysis, DashboardHome, ReviewQueue, useExamReports, type Destination } from "./workbench";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { User, Student, Snapshot, Result } from "./types";
import type { AssessmentDetail, GradingExam, ScopedGrades } from "./assessment-types";
import "./style.css";
let csrf = "";
async function api<T>(url: string, body?: unknown): Promise<Result<T>> {
  let r: Response;
  try {
    r = await fetch("/api/" + url, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json", "x-csrf-token": csrf },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Error("无法连接网页服务，请先启动网页端，再重试登录。");
  }
  const j = await r.json();
  if (j.csrf) csrf = j.csrf;
  if (j.error) throw Error(j.error);
  return j;
}
const pageDescriptions: Record<string, string> = {
  工作台: "查看近期考试和需要处理的教学任务。",
  个人首页: "查看本学期成绩、近期考试和复核进度。",
  学生成绩档案: "按学生查阅历史成绩、分科趋势和考核雷达图。",
  考试任务: "安排本科目考试，查看各班登记与提交进度。",
  成绩分析: "查看有权访问的成绩趋势与历史表现。",
  成绩复核: "按状态查看考试成绩复核申请。",
  学生管理: "按班级查找学生，维护档案、班级及授课教师。",
  教师管理: "查看教师账号、任教科目和授权范围。",
  班级管理: "维护班级名称、状态及授课教师。",
  成绩查询: "按科目、班级和考试查阅成绩与统计。",
  成绩管理: "核对任教科目的成绩进度，录入或更正成绩。",
  我的成绩: "查看个人成绩及班级排名。",
  考试管理: "安排考试，跟进成绩登记、提交与发布。",
  授权学生: "查阅已授权学生的档案与成绩。",
  系统管理: "查看账号、操作日志并维护系统数据。",
  账号设置: "管理当前账号的登录密码。",
};
const demoAccounts = [
  { label: "管理员", username: "admin", password: "admin" },
  ...["数学", "英语", "物理"].map((course, index) => ({
    label: course + "教师", username: "T270" + (index + 2), password: "Demo1234",
  })),
  ...["26090101", "26090201", "26090304"].map((username, index) => ({
    label: (index + 1) + "班学生", username, password: username,
  })),
];
const names = ["管理员", "教师", "学生"];
const gradeViews = {
  details: "成绩明细",
  statistics: "统计分析",
  ranking: "班级排名",
  gradeRanking: "年级排名",
  published: "已发布考试",
  analysis: "成绩分析",
};
type GradeView = keyof typeof gradeViews;
const independentGrades: GradeTarget = { id: "0", title: "日常成绩 / 独立考试" };

function UserAccounts({ users }: { users: User[] }) {
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 15;
  const accounts = users.filter(u => role === "" || String(u.role) === role)
    .sort((a, b) => a.role - b.role || a.username.localeCompare(b.username, "zh-CN", { numeric: true }));
  const pages = Math.max(1, Math.ceil(accounts.length / pageSize));
  const current = Math.min(page, pages);
  return (
    <section className="table accounts-card">
      <div className="table-heading accounts-heading">
        <div className="accounts-title">
          <h2>用户账号</h2>
          <small>共 {accounts.length} 个账号</small>
        </div>
        <label className="inline-filter">账号类别
          <select value={role} onChange={e => { setRole(e.target.value); setPage(1); }}>
            <option value="">全部用户</option>
            {names.map((name, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </label>
      </div>
      <table>
        <thead><tr><th>账号</th><th>姓名</th><th>类别</th></tr></thead>
        <tbody>
          {accounts.slice((current - 1) * pageSize, current * pageSize).map(u => (
            <tr key={u.username}><td>{u.username}</td><td>{u.name}</td><td>{names[u.role]}</td></tr>
          ))}
          {!accounts.length && <tr><td colSpan={3}>暂无此类账号</td></tr>}
        </tbody>
      </table>
      <Pagination label="用户账号分页" page={current} pageCount={pages} onPageChange={setPage} />
    </section>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null),
    [portableDemo, setPortableDemo] = useState(false),
    [ready, setReady] = useState(false),
    [data, setData] = useState<Snapshot>({
      students: [],
      classes: [],
      users: [],
    }),
    [rev, setRev] = useState(0),
    [page, setPage] = useState(""),
    [gradeView, setGradeView] = useState<GradeView>("details"),
    [error, setError] = useState(""),
    [note, setNote] = useState(""),
    [query, setQuery] = useState(""),
    [cls, setCls] = useState(""),
    [course, setCourse] = useState(""),
    [queryExamId, setQueryExamId] = useState(""),
    [examReport, setExamReport] = useState<{ key: string; data?: ScopedGrades; error?: string }>(),
    [gradeCategory, setGradeCategory] = useState(""),
    [gradeScope, setGradeScope] = useState("auto"),
    [missingOnly, setMissingOnly] = useState(false),
    [index, setIndex] = useState(1),
    [sort, setSort] = useState<{ key: "id" | "name" | "score"; descending: boolean }>(),
    [loading, setLoading] = useState(false),
    [drawer, setDrawer] = useState<{ op: string; value: any; transferFrom?: number } | null>(null),
    [busy, setBusy] = useState(false),
    [menu, setMenu] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const hasDrawer = !!drawer;
  useEffect(() => {
    if (hasDrawer) dialog.current?.showModal();
  }, [hasDrawer]);
  const gradePage = user?.role === 0 ? "成绩查询" : user?.role === 1 ? "成绩管理" : "我的成绩";
  const [authorizedExamId, setAuthorizedExamId] = useState("");
  const [destination, setDestination] = useState<Destination>({});
  const [analysisScope, setAnalysisScope] = useState<"class" | "student" | "ranking">("class");
  const [batchOpen, setBatchOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [gradeProgress, setGradeProgress] = useState<{ key: string; detail: AssessmentDetail; revision: number }>();
  const [progressError, setProgressError] = useState<{ key: string; message: string }>();
  const home = !!user && page === homePages[user.role];
  const reports = useExamReports(api, rev, user?.username ?? "", !!user && !user.mustChangePassword &&
    (home || page === "成绩复核" || page === "考试管理" || notificationsOpen), refreshCount);
  const pendingReviews = reports?.reports?.reduce((total, { detail }) =>
    total + detail.rows.filter(row => row.review && !row.review.response).length, 0);
  const pendingGroups = reports?.reports?.reduce((total, { exam, detail }) => total + (exam.published ? 0 :
    detail.groups.filter(group => user?.role === 0 ? group.submitted : !group.submitted).length), 0);
  async function refresh() {
    setLoading(true);
    try {
      const r = await api<Snapshot>("snapshot");
      setData(r.data);
      setRev(r.revision);
      setRefreshCount(count => count + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    api<any>("session")
      .then((r) => {
        setRev(r.revision);
        setUser((r as any).user);
        setPortableDemo(r.portableDemo === true);
        setReady(true);
      })
      .catch((e) => {
        setError(String(e));
        setReady(true);
      });
  }, []);
  useEffect(() => {
    if (user) {
      setPage(user.mustChangePassword ? "账号设置" : homePages[user.role]);
      setGradeView("details");
      if (!user.mustChangePassword) void refresh();
    }
  }, [user, gradePage]);
  async function action(op: string, params: any) {
    setBusy(true);
    setError("");
    try {
      await api("action/" + op, { params, revision: rev });
      setDrawer(null);
      setNote("操作已保存");
      if (op === "password") setUser({ ...user!, mustChangePassword: false });
      await refresh();
    } catch (e) {
      setError(String(e));
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  const className = (id: number) =>
    data.classes.find((c) => c.id === id)?.name || "未分班";
  const selectedCourse = user?.role === 1 ? user.course : course;
  const courses = [
    ...new Set([
      ...data.students.flatMap(s => s.grades.map(g => g.course)),
      ...data.users.filter(u => u.role === 1).map(u => u.course),
      ...(data.queryExams ?? []).flatMap(exam => exam.courses),
      ...(data.rounds ?? []).flatMap(round => round.courses),
    ]),
  ].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const adminQuery = user?.role === 0 && page === "成绩查询";
  const namedExams = (data.queryExams ?? []).filter(exam => exam.courses.includes(course));
  const courseRounds = (data.rounds ?? []).filter(round => round.courses.includes(course));
  const queryTargets = [
    ...namedExams,
    ...courseRounds.map(round => ({ id: String(round.id), title: round.type, date: round.date })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const queryTarget = adminQuery ? queryTargets.find(item => item.id === queryExamId) : undefined;
  const queryAssessment = queryTarget && namedExams.find(item => item.id === queryTarget.id);
  const queryRound = queryTarget && courseRounds.find(item => String(item.id) === queryTarget.id);
  const examQuery = queryTarget ? new URLSearchParams({ exam: queryTarget.id, course }).toString() : "";
  const reportKey = examQuery + ":" + rev;
  const scopedReport = examQuery && examReport?.key === reportKey ? examReport : undefined;
  useEffect(() => {
    if (!examQuery) return;
    let stale = false;
    api<ScopedGrades>("grade-scope?" + examQuery)
      .then(result => { if (!stale) setExamReport({ key: reportKey, data: result.data }); })
      .catch(error => { if (!stale) setExamReport({ key: reportKey, error: String(error) }); });
    return () => { stale = true; };
  }, [examQuery, reportKey]);
  const scopedRows = scopedReport?.data?.rows ?? [];
  const scopedValues = new Map(scopedRows.map(row => [row.id, row]));
  const waitingForExam = adminQuery && !!course && queryTargets.length > 0 && !queryTarget && queryExamId !== "0";
  const showScopedGrades = !waitingForExam && (!queryTarget || !!scopedReport?.data);
  const scheduledTargets: GradeTarget[] = [
    ...(data.gradingExams ?? []).map(assessment => ({ id: assessment.id, date: assessment.date, title: assessment.title, assessment })),
    ...(data.rounds ?? []).filter(round => round.courses.includes(selectedCourse ?? ""))
      .map(round => ({ id: String(round.id), date: round.date, title: round.type, round })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const gradeClassId = (s: Student, exam?: GradingExam) => exam ? exam.rows[s.id]?.classId : s.classId;
  const matchesFilter = (s: Student, exam?: GradingExam) =>
      (!exam || !!exam.rows[s.id]) &&
      (!cls || String(gradeClassId(s, exam)) === cls) &&
      (!query || s.id.includes(query) || s.name.includes(query));
  const canRecord = (student: Student, target: GradeTarget) => {
    const row = target.assessment?.rows[student.id];
    return !target.assessment || !!row && !row.locked;
  };
  const today = new Date().toLocaleDateString("sv-SE");
  const needsScore = (student: Student, target: GradeTarget) => target.assessment
    ? target.assessment.rows[student.id]?.value === null
    : target.round && student.roundScores?.[target.round.id] === undefined &&
      !data.classes.find(c => c.id === student.classId)?.inactive;
  const heldTargets = scheduledTargets.filter(target => target.date! <= today);
  const defaultTarget = page === "成绩管理" && gradeScope === "auto"
    ? heldTargets.find(target => !target.assessment?.published && data.students.some(s =>
      matchesFilter(s, target.assessment) && needsScore(s, target) && canRecord(s, target)))
      ?? heldTargets[0] ?? scheduledTargets.at(-1)
    : undefined;
  const defaultTargetId = defaultTarget?.id;
  useEffect(() => {
    if (defaultTargetId) setGradeScope(scope => scope === "auto" ? defaultTargetId : scope);
  }, [defaultTargetId]);

  const authorizedPage = page === "授权学生";
  const authorizedExam = scheduledTargets.find(target => target.id === authorizedExamId) ?? heldTargets[0] ?? scheduledTargets[0];
  const activeTarget = authorizedPage ? authorizedExam : page === "成绩管理"
    ? defaultTarget ?? scheduledTargets.find(target => target.id === gradeScope) : undefined;
  const round = activeTarget?.round;
  const gradingExam = activeTarget?.assessment;
  const progressExam = page === "成绩管理" ? gradingExam?.id : undefined;
  const progressKey = progressExam + ":" + rev + ":" + refreshCount;
  useEffect(() => {
    if (!progressExam) return;
    let active = true;
    api<AssessmentDetail>("assessments/detail?" + new URLSearchParams({ id: progressExam }))
      .then(result => { if (active) setGradeProgress({ key: progressKey, detail: result.data, revision: result.revision }); })
      .catch(error => { if (active) setProgressError({ key: progressKey, message: String(error) }); });
    return () => { active = false; };
  }, [progressExam, progressKey]);
  const currentProgress = gradeProgress?.key === progressKey ? gradeProgress : undefined;
  const selectedGroup = currentProgress?.detail.groups.find(group => String(group.classId) === cls && group.course === selectedCourse);
  const canImportAssessment = !!gradingExam && !!selectedGroup && (gradingExam.published || !selectedGroup.submitted);
  async function submitClassGrades() {
    if (!gradingExam || !currentProgress || !selectedGroup) return;
    setBusy(true); setError("");
    try {
      await api("assessments/change", { kind: "submit", id: gradingExam.id, classId: selectedGroup.classId, revision: currentProgress.revision });
      setNote("本班本科成绩已提交");
    } catch (error) { setError(String(error)); }
    finally { await refresh(); setBusy(false); }
  }
  const classOptions = queryAssessment ? queryAssessment.classes.map(c => ({ ...c, inactive: false }))
    : gradingExam && !authorizedPage ? gradingExam.classes
    .filter(c => Object.values(gradingExam.rows).some(row => row.classId === c.id))
    .map(c => ({ ...c, inactive: false })) : data.classes;
  const roster: Student[] = queryAssessment
    ? scopedRows.map(row => ({ id: row.id, name: row.name, classId: row.classId, grades: [], teachers: [] }))
    : data.students;
  const matched = roster.filter(s => matchesFilter(s, authorizedPage ? undefined : gradingExam));
  const gradeDetails = (s: Student) => queryTarget ? scopedValues.get(s.id) : gradingExam?.rows[s.id];
  const maximum = gradingExam?.rule.maximum ?? scopedRows[0]?.rule?.maximum ?? 100;
  const gradeValue = (s: Student) => queryTarget ? scopedValues.get(s.id)?.value ?? null :
    gradingExam ? gradingExam.rows[s.id]?.value ?? null :
    round ? s.roundScores?.[round.id] ?? null : authorizedPage ? null : s.grades.find(g => g.course === selectedCourse)?.score ?? null;
  const score = (s: Student) => {
    const value = gradeValue(s);
    return typeof value === "number" ? value : null;
  };
  const missing = matched.filter(s => gradeValue(s) === null);
  const rows = missingOnly && page === "成绩管理" ? missing : matched;
  const sortedRows = sort ? [...rows].sort((a, b) => {
    if (sort.key === "score") {
      const first = score(a), second = score(b);
      if (first === null || second === null) return Number(first === null) - Number(second === null);
      return (first - second) * (sort.descending ? -1 : 1);
    }
    return a[sort.key].localeCompare(b[sort.key], "zh-CN", { numeric: true }) * (sort.descending ? -1 : 1);
  }) : rows;
  const tablePages = Math.max(1, Math.ceil(rows.length / 10));
  const tablePage = Math.min(index, tablePages);
  const allTargets = [...scheduledTargets, independentGrades];
  const gradeCategories = [...new Set(allTargets.map(gradeTargetCategory))];
  const categoryTargets = allTargets.filter(target => !gradeCategory || gradeTargetCategory(target) === gradeCategory);

  function entryTargets(student: Student, mode: GradeMode) {
    const targets = scheduledTargets.filter(target => {
      if (!canRecord(student, target) || !matchesFilter(student, authorizedPage ? undefined : target.assessment)) return false;
      if (mode === "new") return !target.assessment?.published && needsScore(student, target);
      return target.assessment ? target.assessment.rows[student.id]?.value != null
        : student.roundScores?.[target.round!.id] !== undefined;
    });
    if (mode === "correct" && !targets.length && student.grades.some(grade => grade.course === selectedCourse) &&
        !scheduledTargets.some(target => target.assessment?.rows[student.id]?.value != null ||
          target.round && student.roundScores?.[target.round.id] !== undefined))
      return [independentGrades];
    return targets;
  }
  const gradeMode: GradeMode = drawer?.value.mode === "correct" ? "correct" : "new";
  const gradeStudent = drawer?.op === "grade" ? data.students.find(s => s.id === drawer.value.id) : undefined;
  const drawerTargets = gradeStudent ? entryTargets(gradeStudent, gradeMode) : [];
  const drawerTarget = drawerTargets.find(target => target.id === drawer?.value.targetId);
  const nextEntry = page === "成绩管理" ? rows.find(s => entryTargets(s, "new").some(target => target.id === activeTarget?.id))
    ?? rows.find(s => entryTargets(s, "new").length) : undefined;
  const nextCorrection = page === "成绩管理" ? rows.find(s => entryTargets(s, "correct").some(target => target.id === activeTarget?.id))
    ?? rows.find(s => entryTargets(s, "correct").length) : undefined;
  function openStudentDetail(student: Student) {
    const exam = queryTarget ?? activeTarget;
    const assessment = queryAssessment ?? gradingExam;
    const label = assessment?.classes.find(c => c.id === gradeClassId(student, gradingExam))?.name ?? className(student.classId);
    const scoped = exam ? { exam: gradeTargetLabel(exam), course: selectedCourse, score: gradeValue(student), className: label } : undefined;
    setDrawer({ op: "detail", value: { ...student, scoped } });
  }
  function openGrade(student: Student, mode: GradeMode, targetId = activeTarget?.id) {
    const targets = entryTargets(student, mode);
    const selected = targets.find(target => target.id === targetId) ?? targets[0];
    if (!selected) return;
    setError("");
    setDrawer({ op: "grade", value: { id: student.id, targetId: selected.id, mode } });
  }
  async function saveGrade(input: GradeInput, advance: boolean) {
    setBusy(true);
    setError("");
    try {
      if ("assessmentId" in input) {
        await api("assessments/change", { kind: "grades", id: input.assessmentId, classId: input.classId,
          student: input.id, value: input.score, reason: input.reason, revision: rev });
      } else {
        await api("action/grade", { params: input, revision: rev });
      }
      setDrawer(null);
      setNote("成绩已保存");
      const latest = await api<Snapshot>("snapshot");
      setData(latest.data);
      setRev(latest.revision);
      if (advance) {
        const exam = "assessmentId" in input ? latest.data.gradingExams?.find(item => item.id === input.assessmentId) : undefined;
        const pending = latest.data.students.filter(s => {
          if ("assessmentId" in input) {
            const row = exam?.rows[s.id];
            return row?.value === null && !row.locked && matchesFilter(s, exam);
          }
          return matchesFilter(s) && !latest.data.classes.find(c => c.id === s.classId)?.inactive &&
            (input.roundId ? s.roundScores?.[input.roundId] === undefined : !s.grades.some(g => g.course === selectedCourse));
        });
        const position = latest.data.students.findIndex(s => s.id === input.id);
        const next = latest.data.students.slice(position + 1).find(s => pending.includes(s)) ?? pending[0];
        if (next) setDrawer({ op: "grade", value: { id: next.id,
          targetId: "assessmentId" in input ? input.assessmentId : String(input.roundId ?? 0),
          mode: "new" } });
        else setNote("成绩已保存，当前范围已无待补录学生");
      }
    } catch (e) {
      setError(String(e));
      await refresh();
    } finally { setBusy(false); }
  }
  async function saveGradeRule(values: Record<string, unknown>) {
    if (!gradingExam) return;
    setBusy(true);
    setError("");
    try {
      await api("assessments/change", { ...values, kind: "rule", id: gradingExam.id, revision: rev });
      setNote("评分规则已保存");
      await refresh();
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function previewCsv(text: string, classId: number, overwrite: boolean) {
    setBusy(true);
    setError("");
    try {
      const result = await api<any>("csv/preview", { text, classId, overwrite });
      setDrawer({ op: "csv", value: { ...result.data, text, classId, overwrite } });
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  function changePage(n: string, target: Destination = {}) {
    if (!user || !roleNavigation[user.role].some(group => group.pages.includes(n)) || user.mustChangePassword && n !== "账号设置") return;
    setPage(n);
    setDestination(target);
    setAuthorizedExamId(n === "授权学生" ? target.exam ?? "" : "");
    setBatchOpen(false);
    setNotificationsOpen(false);
    setAnalysisScope("class");
    if (n === "成绩管理" && target.exam) {
      setGradeScope(target.exam);
      setGradeCategory("");
    }
    setSort(undefined);
    setGradeView(target.view ?? "details");
    setMissingOnly(false);
    setIndex(1);
    setQuery("");
    setCls(target.classId === undefined ? "" : String(target.classId));
    setMenu(false);
    setNote("");
  }
  async function signIn(credentials: Record<string, unknown>, demo = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // Refresh the session token and verify the workspace after a service restart.
      const session = await api("session");
      setPortableDemo(session.portableDemo === true);
      if (demo && session.portableDemo !== true) throw Error("请从演示工作区使用一键登录。");
      const result = await api<User>("login", credentials);
      setRev(result.revision);
      setUser(result.data);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  if (!ready) return <main>正在连接数据服务…</main>;
  if (!user)
    return (
      <div className="login">
        <div className="login-context">
          <span className="brand-symbol"><BookIcon /></span>
          <h2>学生成绩<br />管理系统</h2>
          <p>查阅学习表现，管理成绩与考试。</p>
          <ul><li>学生与班级档案</li><li>考试与成绩记录</li><li>成绩分析与班级排名</li></ul>
        </div>
        <form
          onSubmit={event => {
            event.preventDefault();
            void signIn(Object.fromEntries(new FormData(event.currentTarget)));
          }}
        >
          <div className="mark">
            <BookIcon />
          </div>
          <h1>登录工作台</h1>
          <p>{portableDemo ? "演示工作区 · 九年级样例数据" : "使用管理员账号、教师工号或学生学号登录"}</p>
          {portableDemo && <fieldset className="demo-login">
            <legend>演示账号一键登录</legend>
            <div>{demoAccounts.map(({ label, username, password }) => <button className="secondary"
              type="button" key={username} disabled={busy} onClick={() => void signIn({ username, password }, true)}>
              {label}
            </button>)}</div>
          </fieldset>}
          <label>
            账号
            <input
              name="username"
              required
              autoComplete="username"
              maxLength={19}
            />
          </label>
          <label>
            密码
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button disabled={busy}>登录</button>
          {!portableDemo && <small>学生初始密码与学号相同；管理员首次登录须修改默认密码。</small>}
        </form>
      </div>
    );
  const filter = (
    <div className="filters grade-filters">
      {user.role !== 2 && page !== "学生管理" && page !== "授权学生" && (
        <label>科目
          {user.role === 1 ? <input aria-label="科目" disabled value={user.course} /> : (
            <select aria-label="科目" value={course} onChange={(e) => {
              setSort(undefined);
              setCourse(e.target.value);
              setQueryExamId("");
              setCls("");
              setIndex(1);
            }}>
              <option value="">全部科目</option>
              {courses.map(c => <option key={c}>{c}</option>)}
            </select>
          )}
        </label>
      )}
      {adminQuery && (course && !queryTargets.length ? (
        <div className="grade-scope-text">考试场次 <strong>本科目暂无可选考试</strong></div>
      ) : (
        <label className="exam-select">考试场次
          <select aria-label="考试场次" value={queryTarget?.id ?? (queryExamId === "0" && course ? "0" : "")}
            disabled={!course} onChange={e => {
              setQueryExamId(e.target.value);
              setCls("");
              setIndex(1);
            }}>
            <option value="">{course ? "请选择考试" : "请先选择科目"}</option>
            {queryTargets.map(target =>
              <option key={target.id} value={target.id}>{gradeTargetLabel(target)}</option>)}
            <option value="0">当前成绩（跨场次）</option>
          </select>
        </label>
      ))}
      {page === "成绩管理" && scheduledTargets.length > 0 && (
        <label>考试类别
          <select value={gradeCategory} onChange={e => {
            const category = e.target.value;
            setGradeCategory(category);
            if (category && gradeTargetCategory(activeTarget ?? independentGrades) !== category) {
              setGradeScope(allTargets.find(target => gradeTargetCategory(target) === category)!.id);
              setCls("");
            }
            setIndex(1);
          }}>
            <option value="">全部类别</option>
            {gradeCategories.map(category => <option key={category}>{category}</option>)}
          </select>
        </label>
      )}
      {authorizedPage && <label className="exam-select">考试场次
        <select aria-label="考试场次" disabled={!authorizedExam} value={authorizedExam?.id ?? ""}
          onChange={event => { setAuthorizedExamId(event.target.value); setIndex(1); setSort(undefined); }}>
          {!authorizedExam && <option value="">暂无考试</option>}
          {scheduledTargets.map(target => <option key={target.id} value={target.id}>{gradeTargetLabel(target)}</option>)}
        </select>
      </label>}
      {page === "成绩管理" && (scheduledTargets.length ? (
        <label className="exam-select">考试场次
          <select aria-label="考试场次" title={gradeTargetLabel(activeTarget ?? independentGrades)}
            value={activeTarget?.id ?? independentGrades.id} onChange={e => {
            const next = scheduledTargets.find(target => target.id === e.target.value);
            if (next?.assessment && cls && !Object.values(next.assessment.rows).some(row => String(row.classId) === cls)) setCls("");
            setGradeScope(e.target.value);
            setIndex(1);
          }}>
            {categoryTargets.map(target =>
              <option key={target.id} value={target.id}>{gradeTargetLabel(target)}</option>)}
          </select>
        </label>
      ) : <div className="grade-scope-text">考试场次 <strong>{independentGrades.title}</strong></div>)}
      <label>
        班级
        <select aria-label="班级"
          value={cls}
          onChange={(e) => {
            setCls(e.target.value);
            setIndex(1);
          }}
        >
          <option value="">全部班级</option>
          {classOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.inactive ? "（停用）" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="search-field">搜索学生
      <input
        aria-label="搜索学号或姓名"
        placeholder="搜索学号或姓名"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(1);
        }}
      /></label>
      {page === "成绩管理" && gradeView === "details" && <button
        className={missingOnly ? undefined : "secondary"} aria-pressed={missingOnly}
        onClick={() => { setMissingOnly(!missingOnly); setIndex(1); }}>
        未录入 {missing.length}
      </button>}
      <button
        className="secondary"
        onClick={() => {
          setQuery("");
          setCls("");
          setCourse("");
          setQueryExamId("");
          setGradeCategory("");
          setAuthorizedExamId("");
          setMissingOnly(false);
          setSort(undefined);
          setIndex(1);
        }}
      >
        重置
      </button>
    </div>
  );
  const settings = page === "账号设置";
  const isGradePage = page === gradePage;
  const showGradeDetails = isGradePage && gradeView === "details";
  const stats = isGradePage && gradeView === "statistics";
  const viewOptions: GradeView[] = user.role === 2
    ? ["details", "published", "ranking", "gradeRanking"]
    : user.role === 0 ? ["details", "statistics", "analysis"] : ["details", "statistics"];
  const studentTable = [
    "学生管理",
    "授权学生",
  ].includes(page) || (showGradeDetails && user.role !== 2);
  return (
    <>
      {menu && <button className="nav-backdrop" aria-label="关闭导航" onClick={() => setMenu(false)} />}
      <aside id="workspace-nav" className={menu ? "open" : ""}>
        <div className="brand">
          <span className="brand-symbol"><BookIcon /></span>
          <div>学生成绩管理系统<small>{portableDemo ? "演示工作区" : names[user.role] + "工作台"}</small></div>
        </div>
        <Navigation role={user.role} active={page} locked={user.mustChangePassword} navigate={changePage} />
        <footer>
          <div className="footer-account">
            <span className="account-avatar" aria-hidden="true">{user.name.slice(0, 1)}</span>
            <div><strong>{user.name}</strong><small>{user.username} {user.course}</small></div>
          </div>
          <button
            className="secondary"
            onClick={async () => {
              await api("logout", {});
              await api("session");
              setError("");
              setMissingOnly(false);
              setCls("");
              setQuery("");
              setIndex(1);
              setGradeScope("auto");
              setQueryExamId("");
              setCourse("");
              setExamReport(undefined);
              setNotificationsOpen(false);
              setUser(null);
              setData({ students: [], classes: [], users: [] });
            }}
          >
            退出登录
          </button>
        </footer>
      </aside>
      <div className="workspace">
        <header>
          <button
            className="mobile secondary"
            aria-label="打开导航"
            aria-expanded={menu}
            aria-controls="workspace-nav"
            onClick={() => setMenu(!menu)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="breadcrumbs">
            <strong className="header-system">学生成绩管理系统</strong>
            <span aria-hidden="true">/</span>
            <span>{roleNavigation[user.role].find(group => group.pages.includes(page))?.label ?? names[user.role]}</span>
            <span aria-hidden="true">/</span><strong>{page}</strong>
          </div>
          {!user.mustChangePassword && <details className="header-notifications" open={notificationsOpen}
            onToggle={event => setNotificationsOpen(event.currentTarget.open)}>
            <summary aria-label="通知"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons["通知"]} /></svg>{(pendingGroups ?? 0) + (pendingReviews ?? 0) > 0 && <i aria-hidden="true" />}</summary>
            <div className="notification-panel">
              {reports?.error ? <p role="alert">通知读取失败，请刷新后重试。</p> : !reports?.reports
                ? <p role="status">正在读取任务…</p> : <>
                  {user.role !== 2 && <p>{user.role === 0 ? "待审核班级科目" : "未提交班级科目"} {pendingGroups} 项</p>}
                  <p>{user.role === 2 ? "等待教师复核" : "待处理成绩复核"} {pendingReviews} 项</p>
                </>}
              <button className="link" onClick={() => changePage(homePages[user.role])}>查看{user.role === 2 ? "个人首页" : "工作台"}</button>
            </div>
          </details>}
          <button className="profile secondary" onClick={() => changePage("账号设置")} aria-label={"账号设置，" + user.name}>
            <span aria-hidden="true">{user.name.slice(0, 1)}</span><strong>{user.name}</strong>
          </button>
        </header>
        <main>
          <div className={page === "班级管理" ? "title class-page-title" : "title"}>
            <div>
              <h1>{page}</h1>
              <p>{pageDescriptions[page]}</p>
            </div>
            <div className="actions">
              {page === "学生管理" && (
                <button
                  onClick={() =>
                    setDrawer({
                      op: "student",
                      value: {
                        id: "",
                        name: "",
                        classId:
                          data.classes.find((c) => !c.inactive)?.id ?? -1,
                        teachers: [],
                      },
                    })
                  }
                >
                  新增学生
                </button>
              )}
              {page === "教师管理" && (
                <button
                  onClick={() =>
                    setDrawer({
                      op: "teacher",
                      value: { id: "", name: "", course: "", password: "" },
                    })
                  }
                >
                  新增教师
                </button>
              )}
              {page === "班级管理" && (
                <button
                  onClick={() =>
                    setDrawer({
                      op: "class",
                      value: { id: -1, name: "", inactive: false },
                    })
                  }
                >
                  新增班级
                </button>
              )}
              <button
                className="secondary"
                disabled={busy || loading || user.mustChangePassword}
                onClick={() => void refresh()}
              >
                {loading ? "正在刷新…" : "刷新"}
              </button>
            </div>
          </div>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {note && (
            <div className="success" role="status">
              {note}
            </div>
          )}
          {(page === "考试管理" || page === "考试任务") && <AssessmentWorkspace key={page + JSON.stringify(destination)}
            data={data} user={user} revision={rev} api={api} refresh={refresh} initial={destination}
            navigateToGrades={user.role === 1 ? (exam, classId) => changePage("成绩管理", { exam, classId }) : undefined}
            reviews={page === "考试管理" ? <ReviewQueue result={reports} user={user} api={api} refresh={refresh} /> : undefined} />}
          {page === "学生成绩档案" && <StudentAnalysis data={data} user={user} revision={rev} />}
          {page === "成绩分析" && <>
            {user.role === 1 && <div className="grade-tabs analysis-tabs" role="group" aria-label="分析范围">
              <button type="button" aria-pressed={analysisScope === "class"} onClick={() => setAnalysisScope("class")}>班级</button>
              <button type="button" aria-pressed={analysisScope === "student"} onClick={() => setAnalysisScope("student")}>学生</button>
              <button type="button" aria-pressed={analysisScope === "ranking"} onClick={() => setAnalysisScope("ranking")}>年级排名</button>
            </div>}
            {user.role === 1 && analysisScope === "class" ? <ClassAnalysis data={data} user={user} revision={rev} api={api} refresh={refresh}
              onExamSelect={(exam, classId) => changePage("授权学生", { exam, classId })} />
              : <StudentAnalysis data={data} user={user} revision={rev} rankingOnly={user.role === 1 && analysisScope === "ranking"} />}
          </>}
          {page === "成绩复核" && <>
            {user.role === 2 && <p>在已发布考试的科目明细中提交申请。 <button className="link"
              onClick={() => changePage("我的成绩", { view: "published" })}>查看已发布考试</button></p>}
            <ReviewQueue result={reports} user={user} api={api} refresh={refresh} />
          </>}
          {loading && !data.students.length && <p className="load-state" role="status">正在读取工作区数据…</p>}
          {home && <DashboardHome data={data} user={user} api={api} revision={rev} result={reports} navigate={changePage} />}
          {page === "教师管理" && (
            <section className="table">
              <div className="table-heading"><h2>教师名册</h2><small>{data.users.filter(u => u.role === 1).length} 名教师</small></div>
              <table>
                <thead>
                  <tr>
                    <th>工号</th>
                    <th>姓名</th>
                    <th>科目</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users
                    .filter((u) => u.role === 1)
                    .map((u) => (
                      <tr key={u.username}>
                        <td>{u.username}</td>
                        <td>{u.name}</td>
                        <td>{u.course}</td>
                        <td>
                          <button
                            className="link"
                            onClick={() =>
                              setDrawer({
                                op: "teacher",
                                value: {
                                  id: u.username,
                                  name: u.name,
                                  course: u.course,
                                  password: "",
                                },
                              })
                            }
                          >
                            编辑档案
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          )}
          {page === "班级管理" && (
            <section className="table class-roster">
              <div className="table-heading"><h2>班级名册</h2><small>{data.classes.filter(c => !c.inactive).length} 个启用班级</small></div>
              <table>
                <thead>
                  <tr>
                    <th>班级</th>
                    <th>人数</th>
                    <th>状态</th>
                    <th>授课教师</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {data.classes.map((c) => {
                    const members = data.students.filter(s => s.classId === c.id);
                    const teachers = data.users.filter(u => u.role === 1).flatMap(u => {
                      const count = members.filter(s => s.teachers.includes(u.username)).length;
                      return count ? [{ ...u, count }] : [];
                    });
                    return (
                    <tr key={c.id}>
                      <td>{c.name}</td>
                      <td>
                        {members.length}
                      </td>
                      <td><span className={"status " + (c.inactive ? "missing" : "pass")}>{c.inactive ? "停用" : "启用"}</span></td>
                      <td>{teachers.length ? teachers.map(u => (
                        <div key={u.username}>{u.name} · {u.course}（{u.count}/{members.length} 人）</div>
                      )) : "未分配"}</td>
                      <td>
                        <div className="actions class-actions">
                          <button className="secondary"
                            onClick={() => setDrawer({ op: "class", value: { ...c } })}>
                            编辑班级
                          </button>
                          <button className="secondary" disabled={!members.length}
                            onClick={() => setDrawer({
                              op: "class-teachers",
                              value: { id: c.id, teacher: "", mode: "add" },
                            })}>
                            管理授课教师
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
          {(isGradePage || studentTable) && (
            <section className={isGradePage ? "grade-query" : undefined}
              aria-label={isGradePage ? "成绩查询面板" : undefined}>
              {isGradePage && (
                <div className="grade-view-bar">
                  <div className="grade-tabs" role="group" aria-label="成绩视图">
                    {viewOptions.map(view => <button key={view} type="button" aria-pressed={gradeView === view} onClick={() => setGradeView(view)}>
                      {view === "statistics" && user.role === 1 ? "班级统计与排名" : gradeViews[view]}
                    </button>)}
                  </div>
                <label className="grade-view-picker">
                  查看内容
                  <select value={gradeView} onChange={(e) => setGradeView(e.target.value as GradeView)}>
                    {viewOptions.map((view) => <option key={view} value={view}>
                      {view === "statistics" && user.role === 1 ? "班级统计与排名" : gradeViews[view]}
                    </option>)}
                  </select>
                </label>
                </div>
              )}
              {showGradeDetails && user.role === 2 &&
                rows.map((s) => (
                  <MyScores
                    key={s.id}
                    student={s}
                    className={className(s.classId)}
                    revision={rev}
                    api={api}
                  />
                ))}
              {isGradePage && gradeView === "ranking" && <ClassRanking data={data} username={user.username} revision={rev} api={api} />}
              {isGradePage && user.role === 2 && gradeView === "gradeRanking" &&
                <GradeRanking studentId={user.username} exams={data.queryExams ?? []} revision={rev} />}
              {isGradePage && gradeView === "analysis" && <ClassAnalysis data={data} user={user} revision={rev} api={api} refresh={refresh} />}
              {isGradePage && gradeView === "published" && <AssessmentWorkspace data={data} user={user} revision={rev}
                api={api} refresh={refresh} />}
              {(studentTable || stats) && filter}
              {page === "成绩管理" && showGradeDetails && !scheduledTargets.length &&
                <p>请先在 <button className="link" onClick={() => changePage("考试任务")}>考试任务</button> 安排考试，再录入成绩。</p>}
              {showGradeDetails && selectedCourse && user.role !== 2 && showScopedGrades && <Metrics items={[
                { label: user.role === 1 ? "应录入" : "当前筛选学生", value: selectedGroup?.total ?? matched.length },
                { label: "已登记", value: selectedGroup?.done ?? matched.length - missing.length, detail: "含缺考、缓考" },
                { label: "未录入", value: selectedGroup ? selectedGroup.total - selectedGroup.done : missing.length },
                user.role === 1 ? { label: "完成率", value: (selectedGroup?.total ?? matched.length)
                  ? Math.round((selectedGroup?.done ?? matched.length - missing.length) / (selectedGroup?.total ?? matched.length) * 100) + "%" : "—" }
                  : { label: "平均分", value: scoreSummary(matched.flatMap(s => { const value = score(s); return value === null ? [] : [value]; })).average },
              ]} />}
              {showGradeDetails && user.role !== 2 && <div className="actions grade-actions">
              {page === "成绩管理" && showGradeDetails && (
                <>
                  <button disabled={!nextEntry}
                    onClick={() => nextEntry && openGrade(nextEntry, "new")}>
                    录入成绩
                  </button>
                  <button className="secondary" disabled={!nextCorrection}
                    onClick={() => nextCorrection && openGrade(nextCorrection, "correct")}>修改成绩</button>
                  {canImportAssessment && <button className="secondary" aria-expanded={batchOpen}
                    onClick={() => setBatchOpen(open => !open)}>批量导入</button>}
                  {!gradingExam && <label className="fileButton">
                    导入 CSV
                    <input
                      type="file"
                      disabled={busy}
                      accept=".csv"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        try {
                          if (!cls) throw Error("请先选择班级");
                          const text = await f.text();
                          await previewCsv(text, Number(cls), false);
                        } catch (e) {
                          setError(String(e));
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>}
                  {gradingExam && selectedGroup && !gradingExam.published && !selectedGroup.submitted &&
                    <button className="secondary" disabled={busy || selectedGroup.done !== selectedGroup.total}
                      onClick={() => void submitClassGrades()}>提交本班本科成绩</button>}
                </>
              )}
              {showGradeDetails && showScopedGrades && (
                <button
                  className="secondary"
                  onClick={async () => {
                    try {
                      const params = new URLSearchParams(cls ? { classId: cls } : {});
                      const assessment = queryAssessment ?? gradingExam;
                      const selectedRound = queryRound ?? round;
                      if (selectedCourse) params.set("course", selectedCourse);
                      if (assessment) params.set("id", assessment.id);
                      if (selectedRound) params.set("roundId", String(selectedRound.id));
                      const route = assessment ? "/api/assessments/export" : "/api/export";
                      const r = await fetch(params.size ? route + "?" + params : route);
                      if (!r.ok) throw Error("导出失败");
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(await r.blob());
                      a.download = queryTarget || activeTarget ? "考试成绩.csv" : "当前成绩.csv";
                      a.click();
                      URL.revokeObjectURL(a.href);
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >
                  导出 CSV
                </button>
              )}
              </div>}
              {showGradeDetails && progressError?.key === progressKey && <p className="error" role="alert">{progressError.message}</p>}
              {showGradeDetails && gradingExam && selectedGroup && <p className="grade-progress">
                <span className={"status " + (gradingExam.published || selectedGroup.submitted ? "pass" : "missing")}>
                  {gradingExam.published ? "已发布" : selectedGroup.submitted ? "已提交" : selectedGroup.done === selectedGroup.total ? "待提交" : "录入中"}
                </span>
              </p>}
              {showGradeDetails && batchOpen && canImportAssessment && gradingExam && selectedGroup && <section className="panel">
                <h2>批量导入考试成绩</h2>
                <a href={"/api/assessments/export?" + new URLSearchParams({ id: gradingExam.id,
                  classId: String(selectedGroup.classId), course: user.course, template: "1" })}>下载 CSV 模板</a>
                <BatchForm key={gradingExam.id + ":" + selectedGroup.classId} exam={gradingExam} classId={selectedGroup.classId}
                  api={api} saved={async () => { setBatchOpen(false); setNote("成绩已导入"); await refresh(); }} />
              </section>}
              {page === "成绩管理" && showGradeDetails && gradingExam?.canSetRule &&
                <RuleForm key={gradingExam.id + JSON.stringify(gradingExam.rule)} rule={gradingExam.rule} busy={busy} save={saveGradeRule} />}
              {(studentTable || stats) && adminQuery && queryTarget && !scopedReport &&
                <p role="status">正在读取考试成绩…</p>}
              {(studentTable || stats) && adminQuery && scopedReport?.error &&
                <p className="error" role="alert">{scopedReport.error}</p>}
              {showGradeDetails && adminQuery && waitingForExam && <p>请选择本科目的考试，或切换到当前成绩。</p>}
              {showGradeDetails && adminQuery && !queryTarget && !waitingForExam &&
                <p className="grade-entry-course">当前成绩取自学生档案，同科分数也可能来自不同场次。</p>}
              {studentTable && showScopedGrades && (
                <>
                  <section className="table student-grid">
                    <div className="table-heading"><h2>{showGradeDetails ? "成绩明细" : "学生名单"}</h2><small>{authorizedPage && authorizedExam ? gradeTargetLabel(authorizedExam) + " · " : ""}共 {rows.length} 名学生</small></div>
                    <table>
                      <thead>
                        <tr>
                          {([["id", "学号"], ["name", "姓名"]] as const).map(([key, label]) =>
                            <th key={key} aria-sort={sort?.key === key ? sort.descending ? "descending" : "ascending" : "none"}>
                              <button className="sort-button" onClick={() => {
                                setSort({ key, descending: sort?.key === key && !sort.descending });
                                setIndex(1);
                              }}>{label}<span aria-hidden="true">{sort?.key === key ? sort.descending ? "↓" : "↑" : "↕"}</span></button>
                            </th>) }
                          <th>班级</th>
                          <th aria-sort={showGradeDetails && selectedCourse ? sort?.key === "score" ? sort.descending ? "descending" : "ascending" : "none" : undefined}>
                            {showGradeDetails && selectedCourse ? <button className="sort-button" onClick={() => {
                              setSort({ key: "score", descending: sort?.key !== "score" || !sort.descending });
                              setIndex(1);
                            }}>{selectedCourse}成绩<span aria-hidden="true">{sort?.key === "score" ? sort.descending ? "↓" : "↑" : "↕"}</span></button> :
                            page === "学生管理"
                              ? "授课教师"
                              : selectedCourse
                                ? selectedCourse + "成绩"
                                : "完整成绩"}
                          </th>
                          {(user.role === 1 || (showGradeDetails && selectedCourse)) && <th className="score-status">状态</th>}
                          {user.role !== 2 && <th>操作</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedRows.slice((tablePage - 1) * 10, tablePage * 10).map((s) => (
                          <tr key={s.id}>
                            <td>{s.id}</td>
                            <td>
                              <button
                                className="link"
                                onClick={() => openStudentDetail(s)}
                              >
                                {s.name}
                              </button>
                            </td>
                            <td>{(queryAssessment ?? gradingExam)
                              ? (queryAssessment ?? gradingExam)?.classes.find(c => c.id === gradeClassId(s, gradingExam))?.name ?? className(s.classId)
                              : className(s.classId)}</td>
                            <td>
                              {page === "学生管理" ? (
                                s.teachers
                                  .map(
                                    (t) =>
                                      data.users.find((u) => u.username === t)
                                        ?.name || t,
                                  )
                                  .join("、")
                              ) : selectedCourse ? (
                                <span
                                  className={
                                    score(s) !== null && score(s)! < maximum * 0.6
                                      ? "score-value fail"
                                      : "score-value"
                                  }
                                >
                                  {typeof gradeValue(s) === "number" ? Number(score(s)!.toFixed(2)) : gradeValue(s) ??
                                    (authorizedPage && gradingExam && !gradingExam.rows[s.id] ? "未参加" : authorizedPage && !authorizedExam ? "—" : "未录入")}
                                  {score(s) !== null && maximum !== 100 && ` / ${maximum}`}
                                  {gradeDetails(s)?.components && <small className="grade-entry-course">
                                    平时 {gradeDetails(s)?.components?.usual} · 期末 {gradeDetails(s)?.components?.final}
                                  </small>}
                                </span>
                              ) : s.grades.length ? (
                                s.grades
                                  .map((g) => `${g.course} ${g.score}`)
                                  .join(" / ")
                              ) : (
                                "未录入"
                              )}
                            </td>
                            {(user.role === 1 || (showGradeDetails && selectedCourse)) && (
                              <td>
                                {authorizedPage && (!authorizedExam || gradingExam && !gradingExam.rows[s.id]) ? "—" : typeof gradeValue(s) === "string"
                                  ? <span className="status missing">{gradeValue(s)}</span> : <Status value={score(s)} maximum={maximum} />}
                              </td>
                            )}
                            {user.role !== 2 && (
                              <td>
                                {user.role === 0 && page === "学生管理" ? (
                                  <div className="actions">
                                    <button className="link" onClick={() => setDrawer({ op: "student", value: { ...s } })}>编辑</button>
                                    <button className="link" onClick={() => setDrawer({
                                      op: "student", value: { ...s }, transferFrom: s.classId,
                                    })}>更换班级</button>
                                  </div>
                                ) : user.role === 1 ? (
                                  <div className="actions">
                                    <button className="link" disabled={!entryTargets(s, "new").length}
                                      onClick={() => openGrade(s, "new")}>录入</button>
                                    <button className="link" disabled={!entryTargets(s, "correct").length}
                                      onClick={() => openGrade(s, "correct")}>修改</button>
                                  </div>
                                ) : (
                                  <button
                                    className="link"
                                    onClick={() => openStudentDetail(s)}
                                  >
                                    查看
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!rows.length && (
                      <p className="empty">
                        {missingOnly ? "当前范围已无待补录学生。" : "没有符合条件的学生。"}
                      </p>
                    )}
                    <Pagination label={showGradeDetails ? "成绩明细分页" : "学生名单分页"}
                      page={tablePage} pageCount={tablePages} onPageChange={setIndex}
                      summary={rows.length ? `显示 ${(tablePage - 1) * 10 + 1}–${Math.min(tablePage * 10, rows.length)} 项` : "0 项"} />
                  </section>
                </>
              )}
              {stats && (
                <>
                  {!selectedCourse ? (
                    <p>请选择统计科目。</p>
                  ) : !(queryTarget || activeTarget) ? (
                    <p>请选择本科目的一场考试查看统计和排名。</p>
                  ) : showScopedGrades && (
                    (() => {
                      const valid = matched
                          .filter((s) => score(s) !== null)
                          .sort(
                            (a, b) =>
                              score(b)! - score(a)! || a.id.localeCompare(b.id),
                          ),
                        values = valid.map((s) => score(s)!);
                      return (
                        <>
                          <div className="summary">
                            {[
                              [
                                "平均分",
                                values.length
                                  ? (
                                      values.reduce((a, b) => a + b, 0) /
                                      values.length
                                    ).toFixed(2)
                                  : "--",
                              ],
                              [
                                "最高分",
                                values.length ? Math.max(...values) : "--",
                              ],
                              [
                                "最低分",
                                values.length ? Math.min(...values) : "--",
                              ],
                              [
                                "及格率",
                                values.length
                                  ? (
                                      (values.filter((v) => v >= maximum * 0.6).length /
                                        values.length) *
                                      100
                                    ).toFixed(2) + "%"
                                  : "--",
                              ],
                                ["未录入", missing.length],
                            ].map(([k, v]) => (
                              <div key={k}>
                                <small>{k}</small>
                                <strong>{v}</strong>
                              </div>
                            ))}
                          </div>
                          <ScoreDistribution scores={values} />
                          <section className="table">
                            <table>
                              <thead>
                                <tr>
                                  <th>排名</th>
                                  <th>学号</th>
                                  <th>姓名</th>
                                  <th>成绩</th>
                                </tr>
                              </thead>
                              <tbody>
                                {valid.map((s) => (
                                  <tr key={s.id}>
                                    <td>
                                      {valid.findIndex(
                                        (t) => score(t) === score(s),
                                      ) + 1}
                                    </td>
                                    <td>{s.id}</td>
                                    <td>{s.name}</td>
                                    <td>{score(s)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </section>
                        </>
                      );
                    })()
                  )}
                </>
              )}
            </section>
          )}
          {settings && (
            <form
              className="panel form"
              onSubmit={(e) => {
                e.preventDefault();
                const f = Object.fromEntries(new FormData(e.currentTarget));
                if (f.password !== f.again) {
                  setError("两次密码不一致");
                  return;
                }
                void action("password", f);
              }}
            >
              {user.mustChangePassword && (
                <p className="error">首次登录必须修改默认管理员密码。</p>
              )}
              <h2>修改登录密码</h2>
              <label>
                当前密码
                <input
                  name="oldPassword"
                  type="password"
                  required
                  autoComplete="current-password"
                />
              </label>
              <label>
                新密码（6–19字节）
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="new-password"
                />
              </label>
              <label>
                确认新密码
                <input
                  name="again"
                  type="password"
                  required
                  autoComplete="new-password"
                />
              </label>
              <button disabled={busy}>保存密码</button>
            </form>
          )}
          {page === "系统管理" && (
            <div className="system-grid">
              <UserAccounts users={data.users} />
              <div className="system-side">
                <section className="panel">
                  <h2>示例数据</h2>
                  <p>补充虚构教师、班级、学生及成绩，保留已有密码和成绩。</p>
                  <button onClick={() => setDrawer({ op: "seed", value: {} })}>
                    预览并补充示例数据
                  </button>
                </section>
                <section className="panel">
                  <h2>操作日志</h2>
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        const r = await api<string>("audit");
                        setDrawer({ op: "audit", value: r.data });
                      } catch (e) {
                        setError(String(e));
                      }
                    }}
                  >
                    查看日志
                  </button>
                </section>
                <section className="panel danger">
                  <h2>危险操作</h2>
                  <p>操作会影响学生档案及关联数据，请先核对影响范围。</p>
                  <button
                    className="secondary"
                    onClick={() =>
                      setDrawer({
                        op: "delete",
                        value: { id: "", password: "", confirm: "" },
                      })
                    }
                  >
                    删除单个学生
                  </button>{" "}
                  <button
                    className="secondary"
                    onClick={() =>
                      setDrawer({
                        op: "clear",
                        value: { password: "", confirm: "" },
                      })
                    }
                  >
                    清空学生和教师
                  </button>
                </section>
              </div>
            </div>
          )}
        </main>
      </div>
      {drawer && (
          <dialog
            ref={dialog}
            className="drawer"
            aria-labelledby="drawer-title"
            onCancel={event => {
              event.preventDefault();
              if (!busy) setDrawer(null);
            }}
          >
            <button
              className="close secondary"
              aria-label="关闭"
              disabled={busy}
              onClick={() => setDrawer(null)}
            >
              ×
            </button>
            <h2 id="drawer-title">
              {
                (
                  {
                    student: "学生档案",
                    teacher: "教师档案",
                    class: "班级设置",
                    "class-teachers": "管理授课教师",
                    grade: gradeMode === "correct" ? "修改成绩" : "录入成绩",
                    detail: "学生完整成绩",
                    seed: "补充示例数据",
                    csv: "CSV 导入预览",
                    delete: "删除学生",
                    clear: "清空用户",
                    audit: "操作日志",
                  } as any
                )[drawer.op]
              }
            </h2>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {drawer.op === "detail" ? (
              <>
                <p>
                  {drawer.value.id}　{drawer.value.name}
                </p>
                <p>{drawer.value.scoped?.className ?? className(drawer.value.classId)}</p>
                {drawer.value.scoped ? <>
                  <p>{drawer.value.scoped.exam}</p>
                  <p>{drawer.value.scoped.course}：{drawer.value.scoped.score ?? "未录入"}</p>
                </> : <>
                {drawer.value.grades.map((g: any) => (
                  <p key={g.course}>
                    {g.course}：{g.score}
                  </p>
                ))}
                <p>
                  平均分：
                  {drawer.value.grades.length
                    ? (
                        drawer.value.grades.reduce(
                          (n: number, g: any) => n + g.score,
                          0,
                        ) / drawer.value.grades.length
                      ).toFixed(2)
                    : "--"}
                </p>
                <small>未录入成绩不计入平均分。</small>
                </>}
              </>
            ) : drawer.op === "audit" ? (
              <pre>{drawer.value}</pre>
            ) : drawer.op === "csv" ? (
              <>
                <p>共 {drawer.value.preview.length} 行，{drawer.value.errors.length} 项问题</p>
                <label className="check"><input type="checkbox" checked={drawer.value.overwrite} disabled={busy}
                  onChange={e => void previewCsv(drawer.value.text, drawer.value.classId, e.target.checked)} />
                  允许更正已有的最近一次成绩
                </label>
                <div className="csv-table"><table><thead><tr>
                  {["文件行号", "学号", "姓名", "科目", "原成绩", "导入成绩", "核对结果"].map(label => <th key={label}>{label}</th>)}
                </tr></thead><tbody>
                  {drawer.value.preview.map((row: { line: number; id: string; name?: string; course?: string; original: number | null; raw?: string; error?: string }) =>
                    <tr key={row.line}><td>{row.line}</td><td>{row.id}</td><td>{row.name || "—"}</td><td>{row.course || "—"}</td>
                      <td>{row.original ?? "—"}</td><td>{row.raw}</td>
                      <td>{row.error || (row.original === null ? "新增" : "更正已有成绩")}</td></tr>)}
                </tbody></table></div>
                {!drawer.value.preview.length && <p>没有成绩记录</p>}
                {!drawer.value.errors?.length && (
                  <button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await api("csv/commit", { token: drawer.value.token });
                        setDrawer(null);
                        setNote("CSV 已整批导入");
                        await refresh();
                      } catch (e) {
                        setError(String(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    确认导入
                  </button>
                )}
              </>
            ) : drawer.op === "grade" ? (
              gradeStudent && drawerTarget
                ? <GradeEntry key={gradeStudent.id + ":" + drawerTarget.id + ":" + rev} student={gradeStudent}
                    target={drawerTarget} targets={drawerTargets}
                    choices={data.students.filter(s => s.id === gradeStudent.id ||
                      entryTargets(s, gradeMode).length > 0)}
                    onSelect={(student, targetId) => openGrade(student, gradeMode, targetId)} course={user.course} revision={rev}
                    mode={gradeMode} busy={busy} onSave={saveGrade} />
                : <p>录入范围已更新，请关闭后重新选择学生和考试。</p>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (["delete", "clear"].includes(drawer.op)) {
                    try {
                      const p = await api<any>("danger/preview", {
                        op: drawer.op,
                        id: drawer.value.id,
                      });
                      if (!window.confirm(p.data.message)) return;
                      setBusy(true);
                      await api("danger/commit", {
                        token: p.data.token,
                        password: drawer.value.password,
                        confirm: drawer.value.confirm,
                      });
                      setDrawer(null);
                      await refresh();
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setBusy(false);
                    }
                    return;
                  }
                  const message = drawer.transferFrom !== undefined
                    ? `确认将${drawer.value.name}从${className(drawer.transferFrom)}转至${className(drawer.value.classId)}？`
                    : drawer.op === "class-teachers"
                    ? `确认对${className(drawer.value.id)}全班${drawer.value.mode === "add" ? "添加" : "移除"}所选教师？`
                    : "确认保存以上信息？";
                  if (!window.confirm(message)) return;
                  void action(drawer.op, drawer.value);
                }}
              >
                {drawer.op === "class-teachers" ? (
                  <>
                    <p>{className(drawer.value.id)} · 全班学生</p>
                    <label>操作
                      <select value={drawer.value.mode} onChange={e => setDrawer({
                        ...drawer, value: { ...drawer.value, mode: e.target.value },
                      })}>
                        <option value="add">添加到全班</option>
                        <option value="remove">从全班移除</option>
                      </select>
                    </label>
                    <label>授课教师
                      <select required value={drawer.value.teacher} onChange={e => setDrawer({
                        ...drawer, value: { ...drawer.value, teacher: e.target.value },
                      })}>
                        <option value="">请选择教师</option>
                        {data.users.filter(u => u.role === 1).map(u => (
                          <option key={u.username} value={u.username}>{u.name} · {u.course}（{u.username}）</option>
                        ))}
                      </select>
                    </label>
                    <small>修改后将影响所选教师可查看和录入成绩的学生范围。每名学生须保留 1–10 位授课教师。</small>
                  </>
                ) : drawer.op === "seed" ? (
                  <p>
                    添加3位教师、3个班级、30名学生及87条成绩；如有冲突将整批拒绝。
                  </p>
                ) : (
                  Object.entries(drawer.value)
                    .filter(([k]) => drawer.transferFrom === undefined || k === "classId")
                    .filter(([k]) => !["grades", "teachers"].includes(k) && !(k === "id" && drawer.op === "class"))
                    .filter(([k]) => !(k === "password" && drawer.op === "teacher" && data.users.some(u => u.username === drawer.value.id)))
                    .map(([k, v]) => (
                      <label key={k}>
                        {(
                          {
                            id: "学号 / 工号",
                            name: drawer.op === "class" ? "班级名称" : "姓名",
                            course: "任教科目",
                            classId: "班级",
                            inactive: "班级状态",
                            score: "成绩（0–100）",
                            password: "密码",
                            confirm:
                              drawer.op === "clear"
                                ? "输入：清空全部用户"
                                : "输入要删除的完整学号",
                          } as any
                        )[k] || k}
                        {k === "classId" ? (
                          <select
                            value={String(v)}
                            onChange={(e) =>
                              setDrawer({
                                ...drawer,
                                value: {
                                  ...drawer.value,
                                  [k]: Number(e.target.value),
                                },
                              })
                            }
                          >
                            {data.classes
                              .filter((c) => !c.inactive || c.id === v)
                              .map((c) => (
                                <option key={c.id} value={c.id} disabled={c.inactive}>
                                  {c.name}
                                </option>
                              ))}
                          </select>
                        ) : k === "inactive" ? (
                          <>
                          <select value={v ? "inactive" : "active"} onChange={e => setDrawer({
                            ...drawer, value: { ...drawer.value, inactive: e.target.value === "inactive" },
                          })}>
                            <option value="active">启用</option>
                            <option value="inactive">停用</option>
                          </select>
                          <small>停用后仍可查询已有成绩，班级暂停接收新学生和新成绩。</small>
                          </>
                        ) : (
                          <input
                            required={
                              k !== "exam" && !(
                                k === "password" &&
                                drawer.op === "teacher" &&
                                data.users.some(
                                  (u) => u.username === drawer.value.id,
                                )
                              )
                            }
                            readOnly={k === "id" && drawer.op === "teacher" && data.users.some(u => u.username === drawer.value.id)}
                            type={
                              k === "password"
                                ? "password"
                                : k === "score"
                                  ? "number"
                                  : "text"
                            }
                            step={k === "score" ? "0.01" : "any"}
                            value={String(v)}
                            onChange={(e) =>
                              setDrawer({
                                ...drawer,
                                value: {
                                  ...drawer.value,
                                  [k]:
                                    k === "score"
                                      ? Number(e.target.value)
                                      : e.target.value,
                                },
                              })
                            }
                          />
                        )}
                      </label>
                    ))
                )}
                {drawer.transferFrom !== undefined && <p>当前班级 · {className(drawer.transferFrom)}。转班时保留已有成绩和授课教师。</p>}
                {drawer.op === "student" && drawer.transferFrom === undefined && (
                  <fieldset>
                    <legend>授课教师</legend>
                    {data.users
                      .filter((u) => u.role === 1)
                      .map((u) => (
                        <label key={u.username} className="check">
                          <input
                            type="checkbox"
                            checked={drawer.value.teachers.includes(u.username)}
                            onChange={(e) =>
                              setDrawer({
                                ...drawer,
                                value: {
                                  ...drawer.value,
                                  teachers: e.target.checked
                                    ? [...drawer.value.teachers, u.username]
                                    : drawer.value.teachers.filter(
                                        (t: string) => t !== u.username,
                                      ),
                                },
                              })
                            }
                          />
                          {u.name} · {u.course}
                        </label>
                      ))}
                    <small>学生初始密码与学号相同。</small>
                  </fieldset>
                )}
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setDrawer(null)}
                  >
                    取消
                  </button>
                  <button disabled={busy || drawer.transferFrom === drawer.value.classId && drawer.transferFrom !== undefined}>
                    {drawer.transferFrom === undefined ? "预览并确认" : "确认转班"}
                  </button>
                </div>
              </form>
            )}
          </dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
