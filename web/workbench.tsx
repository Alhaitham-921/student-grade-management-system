import { icons } from "./navigation";
import { useEffect, useState } from "react";
import { Pagination } from "./components";
import { AssessmentWorkspace, ReviewForm, type Api } from "./assessment-workspace";
import { assessmentValue, type Assessment, type AssessmentDetail, type AssessmentIndex, type ScopedGrades } from "./assessment-types";
import { CourseAverages, Metrics, ScoreDistribution, scoreSummary } from "./dashboard";
import { GradeTrend } from "./grade-trend";
import type { ExamProfile, Snapshot, User } from "./types";

export interface Destination {
  exam?: string;
  classId?: number;
  module?: string;
  view?: "ranking" | "published";
}
type Navigate = (page: string, destination?: Destination) => void;
type ExamReport = { exam: Assessment; detail: AssessmentDetail; revision: number };

export function useExamReports(api: Api, revision: number, username: string, enabled: boolean, refreshCount: number) {
  const key = username + ":" + revision + ":" + refreshCount;
  const [result, setResult] = useState<{ key: string; reports?: ExamReport[]; error?: string }>();
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    async function load() {
      const { data } = await api<AssessmentIndex>("assessments");
      const reports: ExamReport[] = [];
      for (let first = 0; current && first < data.exams.length; first += 3) {
        reports.push(...await Promise.all(data.exams.slice(first, first + 3).map(async exam => {
          const response = await api<AssessmentDetail>("assessments/detail?" + new URLSearchParams({ id: exam.id }));
          return { exam, detail: response.data, revision: response.revision };
        })));
      }
      if (current) setResult({ key, reports });
    }
    void load().catch(error => { if (current) setResult({ key, error: String(error) }); });
    return () => { current = false; };
  }, [api, enabled, key]);
  return enabled && result?.key === key ? result : undefined;
}

export function DashboardHome({ data, user, api, revision, result, navigate }: {
  data: Snapshot; user: User; api: Api; revision: number; result: ReturnType<typeof useExamReports>; navigate: Navigate;
}) {
  const [progressPage, setProgressPage] = useState(1);
  const reports = result?.reports ?? [];
  const groups = reports.flatMap(report => report.detail.groups.map(group => ({ ...report, group })));
  const open = groups.filter(({ exam, group }) => !exam.published && !group.submitted);
  const remaining = open.filter(({ group }) => group.done < group.total);
  const ready = open.filter(({ group }) => group.done === group.total);
  const awaiting = groups.filter(({ exam, group }) => !exam.published && group.submitted);
  const reviews = reports.flatMap(({ detail }) => detail.rows.filter(row => row.review));
  const pending = reviews.filter(row => !row.review?.response).length;
  const completed = reports.filter(({ exam, detail }) => exam.published ||
    (detail.groups.length > 0 && detail.groups.every(group => group.submitted))).length;
  const display = (value: number) => result?.reports ? value : "—";
  const tasks = user.role === 0
    ? [
      { label: "待审核班级科目", count: awaiting.length, page: "考试管理", target: { exam: awaiting[0]?.exam.id, module: "approval" } },
      { label: "待处理复核", count: pending, page: "考试管理", target: { module: "reviews" } },
      { label: "未提交考试", count: new Set(open.map(({ exam }) => exam.id)).size, page: "考试管理", target: { exam: open[0]?.exam.id, module: "progress" } },
    ] : [
      { label: "待录入成绩", count: remaining.reduce((sum, { group }) => sum + group.total - group.done, 0), page: "成绩管理", target: { exam: remaining[0]?.exam.id, classId: remaining[0]?.group.classId } },
      { label: "待提交考试", count: new Set(ready.map(({ exam }) => exam.id)).size, page: "成绩管理", target: { exam: ready[0]?.exam.id, classId: ready[0]?.group.classId } },
      { label: "待处理复核", count: pending, page: "成绩复核", target: {} },
    ];
  if (user.role === 2) return <StudentHome api={api} data={data} user={user} revision={revision} result={result} navigate={navigate} />;
  const latest = reports.slice(0, 5).flatMap(report => report.detail.groups.map(group => ({ ...report, group })));
  const progressPageSize = 8;
  const progressPages = Math.max(1, Math.ceil(latest.length / progressPageSize));
  const currentPage = Math.min(progressPage, progressPages);
  const firstRow = (currentPage - 1) * progressPageSize;
  const visibleProgress = user.role === 0 ? latest.slice(firstRow, firstRow + progressPageSize) : latest;
  return <>
    <Metrics symbols={user.role === 0 ? ["学生管理", "教师管理", "班级管理", "考试"] : ["成绩", "考试", "待办", "系统首页"]} items={user.role === 0 ? [
      { label: "学生", value: data.students.length },
      { label: "教师", value: data.users.filter(person => person.role === 1).length },
      { label: "启用班级", value: data.classes.filter(record => !record.inactive).length },
      { label: "考试场次", value: result?.reports ? reports.length + (data.rounds?.length ?? 0) : "—" },
    ] : [
      { label: "待录入成绩", value: display(tasks[0].count) },
      { label: "待提交考试", value: display(tasks[1].count) },
      { label: "待处理复核", value: display(pending) },
      { label: "已完成考试", value: display(completed), detail: "已提交全部负责班级或已发布" },
    ]} />
    <section className="panel home-section">
      <h2>{user.role === 0 ? "待办事项" : "教学待办"}</h2>
      <ul className="task-list">{tasks.map(task => <li key={task.label}>
        <span className="task-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[task.page.startsWith("考试") ? "考试" : task.page === "成绩复核" ? "待办" : "成绩"]} /></svg>{task.label}</span><strong>{display(task.count)}</strong>
        <button className="link" onClick={() => navigate(task.page, task.target)}>查看任务</button>
      </li>)}</ul>
    </section>
    {result?.error ? <p className="error" role="alert">{result.error}</p> : !result ? <p className="load-state" role="status">正在读取考试进度…</p> : null}
    <section className="panel home-section">
      <h2>{user.role === 0 ? "近期考试登记进度" : "近期教学任务"}</h2>
      {latest.length ? <div className="table"><table>
        <thead><tr><th>考试</th><th>日期</th><th>班级</th><th>科目</th><th>已登记 / 应登记</th><th className="score-status">状态</th></tr></thead>
        <tbody>{visibleProgress.map(({ exam, group }) => <tr key={JSON.stringify([exam.id, group.classId, group.course])}>
          <td><button className="link" onClick={() => navigate(user.role === 0 ? "考试管理" : "成绩管理",
            { exam: exam.id, classId: group.classId, module: "progress" })}>{exam.title}</button></td><td>{exam.date}</td>
          <td>{exam.classes.find(record => record.id === group.classId)?.name}</td><td>{group.course}</td>
          <td><div className="exam-progress">{group.total > 0 && <progress aria-label="登记进度" value={group.done} max={group.total} />}<span>{group.done} / {group.total}</span></div></td>
          <td><span className={"status " + (exam.published || group.submitted ? "pass" : "missing")}>{exam.published ? "已发布" : group.submitted ? "已提交" : "录入中"}</span></td>
        </tr>)}</tbody>
      </table></div> : result?.reports && <p className="empty">暂无考试登记任务。</p>}
      {user.role === 0 && progressPages > 1 && <Pagination label="近期考试登记进度分页"
        page={currentPage} pageCount={progressPages} onPageChange={setProgressPage}
        summary={`显示 ${firstRow + 1}–${Math.min(firstRow + progressPageSize, latest.length)} 项，共 ${latest.length} 项`} />}
    </section>
    {user.role === 0 && <>
      <div className="home-charts">
        <CourseAverages data={data} />
        <ScoreDistribution scores={data.students.flatMap(student => student.grades.map(grade => grade.score))} />
      </div>
      <RecentAudit api={api} revision={revision} />
    </>}
  </>;
}

function RecentAudit({ api, revision }: { api: Api; revision: number }) {
  const [result, setResult] = useState<{ lines?: string[]; error?: string }>();
  useEffect(() => {
    let active = true;
    api<string>("audit").then(({ data }) => {
      const labels: Record<string, string> = {
        login: "账号登录", score: "更改成绩", "class-transfer": "学生转班",
        "web-student": "保存学生档案", "web-class": "保存班级档案", "web-teacher": "保存教师档案",
        "assessment-grades": "登记考试成绩", "assessment-rule": "设置评分规则",
        "assessment-submit": "提交班级成绩", "assessment-return": "退回成绩",
        "assessment-publish": "发布考试成绩", "assessment-request": "申请成绩复核",
        "assessment-resolve": "处理成绩复核", "assessment-category": "添加考试分类",
      };
      const lines = data.trim().split(/\r?\n/).flatMap(line => {
        const [time, actor, event, detail] = line.split("\t");
        if (!time || !actor || !event) return [];
        if (event === "assessment-create") {
          try {
            const { title } = JSON.parse(detail);
            return title ? [time + "　" + actor + "　创建考试 · " + title] : [];
          } catch { return []; }
        }
        return [time + "　" + actor + "　" + (labels[event] ?? event)];
      });
      if (active) setResult({ lines: lines.slice(-5).reverse() });
    }).catch(e => { if (active) setResult({ error: String(e) }); });
    return () => { active = false; };
  }, [api, revision]);
  return <section className="panel home-section">
    <h2>最近操作记录</h2>
    {result?.error ? <p role="alert">{result.error}</p> : result?.lines?.length ?
      <ul className="audit-list">{result.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      : <p>{result ? "暂无操作记录。" : "正在读取日志…"}</p>}
  </section>;
}

function StudentHome({ api, data, user, revision, result, navigate }: {
  api: Api; data: Snapshot; user: User; revision: number; result: ReturnType<typeof useExamReports>; navigate: Navigate;
}) {
  const reports = result?.reports ?? [];
  const latest = reports[0];
  const term = latest?.exam.term;
  const currentScores = reports.filter(report => report.exam.term === term).flatMap(({ detail }) =>
    detail.rows.flatMap(row => typeof row.value === "number" ? [row.value / row.rule.maximum * 100] : []));
  const course = latest?.detail.rows.find(row => typeof row.value === "number")?.course;
  const rankQuery = latest && course ? new URLSearchParams({ exam: latest.exam.id, course }).toString() : "";
  const [rank, setRank] = useState<{ key: string; value?: number }>();
  const rankKey = rankQuery + ":" + revision;
  useEffect(() => {
    if (!rankQuery) return;
    let active = true;
    api<ScopedGrades>("grade-scope?" + rankQuery)
      .then(({ data }) => { if (active) setRank({ key: rankKey, value: data.rows.find(row => row.id === user.username)?.rank ?? undefined }); })
      .catch(() => { if (active) setRank({ key: rankKey }); });
    return () => { active = false; };
  }, [api, rankQuery, rankKey, user.username]);
  const reviews = reports.flatMap(({ detail }) => detail.rows.filter(row => row.review));
  const profiles: ExamProfile[] = reports.map(({ exam, detail }) => ({
    id: exam.id, date: exam.date, type: exam.title, term: exam.term, category: exam.category,
    scores: Object.fromEntries(detail.rows.map(row => [row.course, typeof row.value === "number" ? row.value : null])),
    maximums: Object.fromEntries(detail.rows.map(row => [row.course, row.rule.maximum])),
  }));
  return <>
    <Metrics items={[
      { label: "学期平均分", value: currentScores.length ? (currentScores.reduce((sum, value) => sum + value, 0) / currentScores.length).toFixed(1) : "—", detail: term ? term + " · 折合百分制" : undefined },
      { label: "班级排名", value: rank?.key === rankKey ? rank?.value ?? "—" : "—", detail: course && latest ? latest.exam.title + " · " + course : undefined },
      { label: "已发布考试", value: result?.reports ? reports.length : "—" },
      { label: "待处理复核", value: result?.reports ? reviews.filter(row => !row.review?.response).length : "—" },
    ]} />
    {result?.error && <p className="error" role="alert">{result.error}</p>}
    <section className="panel home-section">
      <h2>最近考试成绩</h2>
      {latest ? <>
        <p>{latest.exam.title} · {latest.exam.date}</p>
        <div className="table"><table><thead><tr><th>科目</th><th>成绩</th></tr></thead>
          <tbody>{latest.detail.rows.map(row => <tr key={row.course}><td>{row.course}</td>
            <td>{typeof row.value === "number" ? row.value + " / " + row.rule.maximum : assessmentValue(row.value)}</td></tr>)}</tbody></table></div>
      </> : <p>{result?.reports ? "暂无已发布考试。" : "正在读取考试成绩…"}</p>}
    </section>
    {profiles.length > 0 && <GradeTrend data={data} user={user} revision={revision} profiles={profiles} />}
    <section className="panel home-section">
      <div className="section-heading"><h2>成绩复核状态</h2><button className="link" onClick={() => navigate("成绩复核")}>查看复核</button></div>
      <p>{result?.reports ? reviews.length ? `${reviews.filter(row => !row.review?.response).length} 项待处理，${reviews.filter(row => row.review?.response).length} 项已处理` : "暂无复核申请。" : "正在读取复核状态…"}</p>
    </section>
  </>;
}

export function ReviewQueue({ result, user, api, refresh }: {
  result: ReturnType<typeof useExamReports>; user: User; api: Api; refresh: () => Promise<void>;
}) {
  const [filter, setFilter] = useState("pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const entries = (result?.reports ?? []).flatMap(report => report.detail.rows.flatMap(row =>
    row.review && (filter === "all" || (filter === "done" ? !!row.review.response : !row.review.response)) ? [{ ...report, row }] : []));
  return <section className="panel home-section">
    <label>复核状态 <select value={filter} onChange={event => setFilter(event.target.value)}>
      <option value="pending">待处理</option><option value="done">已处理</option><option value="all">全部</option>
    </select></label>
    {error && <p role="alert" className="error">{error}</p>}
    {result?.error ? <p role="alert">{result.error}</p> : !result ? <p role="status">正在读取复核…</p> :
      entries.length === 0 ? <p>此状态下暂无复核申请。</p> :
      <div className="table"><table><thead><tr><th>考试</th>{user.role !== 2 && <th>学生</th>}<th>科目</th><th>成绩</th><th>状态与处理</th></tr></thead>
        <tbody>{entries.map(({ exam, row, revision }) => <tr key={JSON.stringify([exam.id, row.student, row.course])}>
          <td>{exam.title}<small>{exam.date}</small></td>{user.role !== 2 && <td>{row.name}<small>{row.student}</small></td>}
          <td>{row.course}</td><td>{assessmentValue(row.value)}</td>
          <td><ReviewForm exam={exam} row={row} user={user} busy={busy} change={async values => {
            setBusy(true); setError("");
            try { await api("assessments/change", { ...values, revision }); await refresh(); return true; }
            catch (e) { setError(String(e)); await refresh(); return false; }
            finally { setBusy(false); }
          }} /></td>
        </tr>)}</tbody>
      </table></div>}
  </section>;
}

function TeacherExamAverages({ data, course, classId, onExamSelect }: {
  data: Snapshot; course: string; classId?: number;
  onExamSelect?: (id: string, classId?: number) => void;
}) {
  const managed = (data.gradingExams ?? []).flatMap(exam => {
    const rows = Object.values(exam.rows).filter(row => classId === undefined || row.classId === classId);
    if (!rows.length) return [];
    const scores = rows.flatMap(row => typeof row.value === "number" ? [row.value] : []);
    return [{ id: exam.id, title: exam.title, date: exam.date, maximum: exam.rule.maximum, scores }];
  });
  const shared = (data.rounds ?? []).filter(round => round.courses.includes(course)).map(round => ({
    id: String(round.id), title: round.type, date: round.date, maximum: 100,
    scores: data.students.flatMap(student => {
      const score = student.roundScores?.[round.id];
      return (classId === undefined || student.classId === classId) && score !== undefined ? [score] : [];
    }),
  }));
  const exams = [...managed, ...shared].sort((a, b) => b.date.localeCompare(a.date));
  return <section className="panel">
    <h2>{course}各场考试成绩</h2>
    <p className="subtext">按当前班级范围统计实际分数，含 0 分。缺考、缓考和未录入不计入均分。</p>
    {exams.length ? <div className="table"><table>
      <thead><tr><th>考试</th><th>日期</th><th>有分人数</th><th>平均分 / 满分</th><th>最低分</th><th>最高分</th></tr></thead>
      <tbody>{exams.map(({ id, title, date, maximum, scores }) => <tr key={id}>
        <td>{onExamSelect ? <button className="link" onClick={() => onExamSelect(id, classId)}>{title}</button> : title}</td>
        <td>{date}</td><td>{scores.length}</td>
        <td>{scores.length ? `${scoreSummary(scores).average} / ${maximum}` : "—"}</td>
        <td>{scores.length ? Math.min(...scores) : "—"}</td>
        <td>{scores.length ? Math.max(...scores) : "—"}</td>
      </tr>)}</tbody>
    </table></div> : <p className="empty">当前范围暂无考试记录。</p>}
  </section>;
}

export function ClassAnalysis({ api, data, user, revision, refresh, onExamSelect }: {
  api: Api; data: Snapshot; user: User; revision: number; refresh: () => Promise<void>;
  onExamSelect?: (id: string, classId?: number) => void;
}) {
  const [scope, setScope] = useState(user.role === 0 ? "school" : "class");
  const [chart, setChart] = useState("means");
  const [classId, setClass] = useState<number>();
  const students = data.students.filter(s => scope !== "class" || classId === undefined || s.classId === classId);
  const summary = { ...data, students: user.role === 1 ? students.map(s => ({ ...s, grades: s.grades.filter(g => g.course === user.course) })) : students };
  return <>
    {user.role === 0 && <div className="grade-tabs" role="group" aria-label="分析范围">
      <button type="button" aria-pressed={scope === "school"} onClick={() => { setScope("school"); setChart("means"); }}>全校</button>
      <button type="button" aria-pressed={scope === "class"} onClick={() => setScope("class")}>班级</button>
    </div>}
    <div className="grade-tabs analysis-tabs" role="group" aria-label="班级与全校分析">
      {(scope === "school" ? [["means", "科目平均分"], ["archive", "档案分数分布"]] :
        [["means", "科目平均分"], ["trend", "班级成绩趋势"], ["distribution", "考试分数分布"], ["averages", "同类考试均分"]])
        .map(([key, label]) => <button type="button" key={key} aria-pressed={chart === key} onClick={() => setChart(key)}>{label}</button>)}
    </div>
    {scope === "class" && chart === "means" && <div className="filters"><label>班级
      <select value={classId ?? ""} onChange={event => setClass(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">全部授权班级</option>{data.classes.map(record => <option key={record.id} value={record.id}>{record.name}</option>)}
      </select></label></div>}
    {chart === "means" && <>
      <CourseAverages data={summary} />
      {user.role === 1 && <TeacherExamAverages data={data} course={user.course} classId={classId} onExamSelect={onExamSelect} />}
    </>}
    {chart === "archive" && <ScoreDistribution scores={summary.students.flatMap(student => student.grades.map(grade => grade.score))} />}
    {chart === "trend" && <GradeTrend data={data} user={user} revision={revision} />}
    {(chart === "distribution" || chart === "averages") && <AssessmentWorkspace key={chart} data={data} user={user}
      revision={revision} api={api} refresh={refresh} chart={chart} />}
  </>;
}
