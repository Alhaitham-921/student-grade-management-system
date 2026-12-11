import { useEffect, useState } from "react";
import { Status } from "./components";
import { ComponentInputs, readAssessmentScore, RuleForm } from "./grade-entry";
import { assessmentValue } from "./assessment-types";
import type { Assessment, AssessmentDetail, AssessmentIndex, AssessmentRow, AssessmentValue, GradeRule, ImportRow } from "./assessment-types";
import type { Result, Snapshot, User } from "./types";

type Api = <T>(url: string, body?: unknown) => Promise<Result<T>>;
type Change = (values: Record<string, unknown>) => Promise<boolean>;
const endpoint = (route: string, params: Record<string, string>) => "/api/assessments/" + route + "?" + new URLSearchParams(params);
const sortable = (v: AssessmentValue) => typeof v === "number" ? v : -1;
const scoreText = (value: number) => Number(value.toFixed(2));

function Setup({ data, user, categories, busy, change }: {
  data: Snapshot; user: User; categories: string[]; busy: boolean; change: Change;
}) {
  const month = new Date().getMonth() + 1, year = new Date().getFullYear();
  const yearStart = month >= 9 ? year : year - 1;
  return <div className="panel assessment-setup">
    <details><summary>{user.role === 0 ? "创建统一考核" : "新建考试"}</summary>
      <form onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget, fields = new FormData(form);
        if (await change({ kind: "create", title: fields.get("title"), category: fields.get("category"),
          term: fields.get("term"), date: fields.get("date"), classIds: fields.getAll("classIds").map(Number) })) form.reset();
      }}>
        <div className="assessment-fields">
          <label>考试名称<input name="title" required maxLength={30} placeholder="例如 函数专题小测" /></label>
          <label>考试分类<select name="category" required>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>学年学期<input name="term" required maxLength={25} defaultValue={yearStart + "—" + (yearStart + 1) + "学年 第" + (month >= 9 || month <= 2 ? "一" : "二") + "学期"} /></label>
          <label>考试日期<input name="date" type="date" required /></label>
        </div>
        {user.role === 1 && <p>考试科目：{user.course}。本场只纳入你在所选班级任教的学生。</p>}
        {user.role === 1 && <fieldset><legend>参加班级</legend><div className="assessment-checks">
          {data.classes.filter(c => !c.inactive).map(c => <label key={c.id}><input name="classIds" type="checkbox" value={c.id} />{c.name}</label>)}
        </div></fieldset>}
        {user.role === 0 && <p>覆盖所有启用班级。系统按当前授课关系保存本轮名单和参评科目。</p>}
        <button disabled={busy}>创建考试</button>
      </form>
    </details>
    <details><summary>添加考试分类</summary>
      <form className="filters" onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await change({ kind: "category", name: new FormData(form).get("name") })) form.reset();
      }}><label>分类名称<input name="name" maxLength={15} required placeholder="例如 单元检测" /></label>
        <button disabled={busy}>保存分类</button></form>
    </details>
  </div>;
}

function GradeFields({ row: { value: initial, rule, components }, allowUnchanged = false }: { row: AssessmentRow; allowUnchanged?: boolean }) {
  const [status, setStatus] = useState(allowUnchanged ? "keep" : typeof initial === "string" ? initial : "score");
  return <div className="assessment-inline">
    <label>成绩状态<select name="status" value={status} onChange={e => setStatus(e.target.value)}>
      {allowUnchanged && <option value="keep">保留原成绩</option>}
      <option value="score">已评分</option><option>缺考</option><option>缓考</option>
    </select></label>
    {status === "score" && (rule.weights ? <ComponentInputs rule={rule} components={components} />
      : <label>分数<input name="score" type="number" min="0" max={rule.maximum} step="0.01" required defaultValue={typeof initial === "number" ? Number(initial.toFixed(2)) : ""} /></label>)}
  </div>;
}

function valueFrom(form: FormData, rule: GradeRule) {
  const status = form.get("status");
  return status === "keep" ? undefined : status === "score" ? readAssessmentScore(form, rule) : status;
}

function GradeForm({ exam, rows, busy, change }: { exam: Assessment; rows: AssessmentRow[]; busy: boolean; change: Change }) {
  const [choice, setChoice] = useState("");
  const row = rows.find(r => r.student === choice) ?? rows.find(r => r.value === null) ?? rows[0];
  if (!row) return null;
  return <details><summary>录入或更正单个学生</summary>
    <form onSubmit={async e => {
      e.preventDefault();
      const form = e.currentTarget, fields = new FormData(form);
      await change({ kind: "grades", id: exam.id, classId: row.classId, student: row.student,
        value: valueFrom(fields, row.rule), reason: fields.get("reason") });
    }}>
      <label>录入学生<select aria-label="录入学生" value={row.student} onChange={e => setChoice(e.target.value)}>
        {rows.map(r => <option key={r.student} value={r.student}>{r.name} · {r.student}</option>)}
      </select></label>
      <GradeFields key={JSON.stringify([row.student, row.value, row.components, row.rule])} row={row} />
      {exam.published && <label>更正原因<input name="reason" required maxLength={100} /></label>}
      <button disabled={busy}>保存成绩</button>
    </form>
  </details>;
}

function BatchForm({ exam, classId, api, saved }: { exam: Assessment; classId: number; api: Api; saved: () => Promise<void> }) {
  const [file, setFile] = useState<File>();
  const [overwrite, setOverwrite] = useState(false);
  const [preview, setPreview] = useState<{ token: string; rows: ImportRow[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errors = preview?.rows.filter(row => row.error).length ?? 0;
  return <div className="exam-import">
    <p>使用本场 CSV 模板。成绩最多两位小数。</p>
    <form onSubmit={async e => {
      e.preventDefault();
      if (!file) return;
      setBusy(true); setError(""); setPreview(undefined);
      try {
        setPreview((await api<{ token: string; rows: ImportRow[] }>("assessments/preview",
          { id: exam.id, classId, text: await file.text(), overwrite })).data);
      } catch (e) { setError(String(e)); } finally { setBusy(false); }
    }}>
      <label>成绩文件<input type="file" accept=".csv,text/csv" required onChange={e => { setFile(e.target.files?.[0]); setPreview(undefined); }} /></label>
      <label className="assessment-check"><input type="checkbox" checked={overwrite} onChange={e => { setOverwrite(e.target.checked); setPreview(undefined); }} />允许更正已有成绩</label>
      <button disabled={busy}>预览导入</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {preview && <>
      <p role="status">共 {preview.rows.length} 行，{errors ? `${errors} 行需要修正` : "全部通过校验"}</p>
      <div className="table import-preview" tabIndex={0} aria-label="导入预览"><table><thead><tr>{["文件行","学号","姓名","原成绩","导入值","核对结果"].map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{[...preview.rows].sort((a, b) => Number(!!b.error) - Number(!!a.error)).map(r => <tr key={r.line} className={r.error ? "import-error" : undefined}><td>{r.line}</td><td>{r.id}</td><td>{r.name}</td>
          <td>{assessmentValue(r.original)}</td><td>{r.raw}</td><td>{r.error || (r.original === null ? "新增" : "更正")}</td></tr>)}</tbody>
      </table></div>
      {preview.rows.some(r => r.error) ? <p role="status">请修正错误后重新预览。</p> : <form onSubmit={async e => {
        e.preventDefault();
        const reason = new FormData(e.currentTarget).get("reason");
        setBusy(true); setError("");
        try { await api("assessments/commit", { token: preview.token, reason }); setPreview(undefined); await saved(); }
        catch (e) { setError(String(e)); } finally { setBusy(false); }
      }}>
        {exam.published && <label>更正原因<input name="reason" maxLength={100} required /></label>}
        <button disabled={busy}>确认整批导入</button>
      </form>}
    </>}
  </div>;
}

function ReviewForm({ exam, row, user, busy, change }: { exam: Assessment; row: AssessmentRow; user: User; busy: boolean; change: Change }) {
  const canRequest = user.role === 2 && !row.review && row.value !== null;
  const canResolve = row.writable && row.review && !row.review.response;
  return <>
    {row.review && <div className="assessment-review"><p>复核申请 · {row.review.reason}</p>
      <p>{row.review.response ? "处理结果 · " + row.review.response : "等待任课教师处理"}</p></div>}
    {(canRequest || canResolve) && <details><summary>{canRequest ? "申请复核" : "处理复核"}</summary>
      <form onSubmit={async e => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        await change({ kind: canRequest ? "request" : "resolve", id: exam.id, student: row.student, course: row.course,
          reason: fields.get("reason"), value: canResolve ? valueFrom(fields, row.rule) : undefined });
      }}>
        {canResolve && <GradeFields row={row} allowUnchanged />}
        <label>{canRequest ? "复核说明" : "处理说明"}<input name="reason" required maxLength={100} /></label>
        <button disabled={busy}>{canRequest ? "提交复核" : "保存处理结果"}</button>
      </form>
    </details>}
  </>;
}

function Distribution({ rows }: { rows: AssessmentRow[] }) {
  const values = rows.flatMap(r => typeof r.value === "number" ? [r.value / r.rule.maximum * 100] : []);
  const bands = [[0,59,"0–59"],[60,69,"60–69"],[70,79,"70–79"],[80,89,"80–89"],[90,100,"90–100"]] as const;
  const pass = values.filter(v => v >= 60).length;
  return <div className="assessment-distribution">
    <p>实际参评 {values.length} 人{values.length ? " · 及格率 " + (100 * pass / values.length).toFixed(1) + "%" : ""}</p>
    <dl className="radar-values">{bands.map(([low, high, label]) => {
      const count = values.filter(v => v >= low && (high === 100 || v < high + 1)).length;
      return <div key={label}><dt>{label} 分</dt><dd>{count} 人</dd>
        <span className="score-track"><i style={{width: (values.length ? 100 * count / values.length : 0) + "%"}} /></span></div>;
    })}</dl>
  </div>;
}

export function AssessmentWorkspace({ data, user, revision, api, refresh, showRadar, chart }: {
  data: Snapshot; user: User; revision: number; api: Api; refresh: () => Promise<void>;
  showRadar?: () => void; chart?: "distribution" | "averages";
}) {
  const [module, setModule] = useState("schedule");
  const [index, setIndex] = useState<AssessmentIndex>({ exams: [], categories: [] });
  const [report, setReport] = useState<{ id: string; data: AssessmentDetail; revision: number }>();
  const [selection, setSelection] = useState("");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("");
  const [classSelection, setClass] = useState<number>();
  const [courseSelection, setCourse] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const course = user.role === 1 ? user.course : courseSelection;
  const courses = [...new Set(index.exams.flatMap(exam => exam.courses))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const subjectExams = index.exams.filter(e => !course || e.courses.includes(course));
  const terms = [...new Set(subjectExams.map(e => e.term))];
  const exams = chart && !course ? [] :
    subjectExams.filter(e => (!term || e.term === term) && (!category || e.category === category));
  const exam = exams.find(e => e.id === selection) ?? exams[0];
  const id = exam?.id;
  useEffect(() => {
    let stale = false;
    api<AssessmentIndex>("assessments").then(r => { if (!stale) setIndex(r.data); })
      .catch(e => { if (!stale) setError(String(e)); });
    return () => { stale = true; };
  }, [api, revision, reload]);
  useEffect(() => {
    if (!id) return;
    let stale = false;
    api<AssessmentDetail>("assessments/detail?" + new URLSearchParams({ id })).then(r => {
      if (!stale) setReport({ id, data: r.data, revision: r.revision });
    }).catch(e => { if (!stale) setError(String(e)); });
    return () => { stale = true; };
  }, [api, id, revision, reload]);
  const reportData = report?.id === id ? report?.data : undefined;
  const groups = reportData?.groups ?? [];
  const teacherClasses = exam?.classes.filter(c => groups.some(g => g.classId === c.id)) ?? [];
  const classes = user.role === 1 ? teacherClasses : exam?.classes ?? [];
  const classId = classes.some(c => c.id === classSelection) ? classSelection : classes[0]?.id;
  const rows = reportData?.rows.filter(r => user.role === 2 || (r.classId === classId && r.course === course)) ?? [];
  const ranked = rows.map(r => sortable(r.value)).filter(v => v >= 0).sort((a, b) => b - a);
  const writable = rows.filter(r => r.writable);
  const group = groups.find(g => g.classId === classId && g.course === course);
  const canEdit = !!exam && writable.length > 0 && (exam.published || !group?.submitted);
  const modules = user.role === 0 ? [["schedule", "考试安排"], ["approval", "审核发布"], ["details", "成绩明细"]]
    : [["schedule", "考试安排"], ["entry", "成绩录入"], ["import", "成绩导入"], ["details", "成绩明细"]];
  const showDetails = user.role === 2 || module === "details";
  async function saved() { setReload(value => value + 1); await refresh(); }
  async function change(values: Record<string, unknown>) {
    setBusy(true); setError(""); setNotice("");
    try {
      const expected = values.id && report?.id === values.id ? report.revision : revision;
      await api("assessments/change", { ...values, revision: expected });
      setNotice("已保存"); await saved(); return true;
    } catch (e) { setError(String(e)); return false; } finally { setBusy(false); }
  }
  const exportParams = { id: id ?? "", classId: String(classId ?? ""), ...(course ? { course } : {}) };
  const examFilters = <div className="filters">
        {user.role === 0 && <label>科目<select aria-label="科目" value={course} onChange={e => {
          setCourse(e.target.value);
          setSelection("");
          setTerm("");
          setCategory("");
          setClass(undefined);
        }}>
          <option value="">{chart ? "请选择科目" : "全部科目"}</option>
          {courses.map(name => <option key={name}>{name}</option>)}
        </select></label>}
        {user.role === 1 && <label>科目<input disabled value={course} /></label>}
        <label>学期<select aria-label="学期筛选" value={term} onChange={e => setTerm(e.target.value)}>
          <option value="">全部学期</option>{terms.map(t => <option key={t}>{t}</option>)}</select></label>
        <label>分类<select aria-label="分类筛选" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">全部分类</option>{[...new Set(subjectExams.map(e => e.category))].map(c => <option key={c}>{c}</option>)}</select></label>
        <label className="exam-select">考试<select aria-label="选择考试" value={id ?? ""} disabled={!exams.length} onChange={e => setSelection(e.target.value)}>
          {exams.length ? exams.map(e => <option key={e.id} value={e.id}>{e.title} · {e.date}</option>)
            : <option value="">{chart && !course ? "请先选择科目" : "暂无考试"}</option>}
        </select></label>
      </div>;
  const classCourseFilters = <>
    <label>考试时班级<select aria-label="考试时班级" value={classId ?? ""} onChange={e => setClass(Number(e.target.value))}>
      {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  </>;
  if (chart) {
    const averages = reportData?.summaries.filter(r => r.classId === classId && r.course === course) ?? [];
    return <>
      {error && <p className="error" role="alert">{error}</p>}
      {examFilters}
      {!course && <p>请选择科目后查看考试统计。</p>}
      {reportData && <div className="filters">{classCourseFilters}</div>}
      {exam && !reportData && !error && <p role="status">正在读取考试成绩…</p>}
      {reportData && (chart === "distribution" ? (
        rows.length ? <>
          <Distribution key={id + ":" + classId + ":" + course} rows={rows} />
          <p>按科目满分折算为百分制分段。缺考、缓考和未录入不计入参评人数与及格率。</p>
        </> : <p>当前班级与科目暂无成绩记录。</p>
      ) : (
        averages.length ? <>
          <dl className="radar-values">
            {averages.map(r => <div key={r.id}>
              <dt>{r.date} · {r.title}</dt><dd>{r.average.toFixed(1)} / {r.maximum} 分 · {r.count} 人</dd>
              <span className="score-track"><i style={{ width: (r.average / r.maximum * 100) + "%" }} /></span>
            </div>)}
          </dl>
          <p>按所选学期、科目与考试时班级比较已发布成绩。</p>
        </> : <p>当前班级与科目暂无可比较的已发布考试。</p>
      ))}
    </>;
  }
  return <div className="exam-workspace">
    {user.role !== 2 && <div className="exam-modules" role="group" aria-label="考试管理模块">
      {modules.map(([value, label]) => <button type="button" key={value} aria-pressed={module === value}
        onClick={() => { setModule(value); setError(""); setNotice(""); }}>{label}</button>)}
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="success" role="status">{notice}</p>}
    <section className="panel exam-context">
      <h2>考试范围</h2>
      {examFilters}
      {user.role === 2 && exam && <div className="actions">
        <a href={endpoint("export", { term: term || exam.term })}>下载本学期成绩单</a>
        <button className="secondary" onClick={showRadar}>查看考生成绩分析</button>
      </div>}
      {exam && <div className="exam-context-meta">
        <strong>{exam.title}</strong><span>{exam.date} · {exam.term} · {exam.category}</span>
        <span className={"status " + (exam.published ? "pass" : "missing")}>{exam.published ? "已发布" : "待发布"}</span>
      </div>}
      {!exam && !error && <p className="empty">{user.role === 2 ? "暂无可查看的已发布考试。" : "当前筛选范围暂无考试。"}</p>}
      {exam && !reportData && <p role="status">正在读取考试成绩…</p>}
    </section>
    {user.role !== 2 && module === "schedule" && <>
      <Setup data={data} user={user} categories={index.categories} busy={busy} change={change} />
      {exams.length > 0 && <div className="table"><table>
        <thead><tr><th>日期</th><th>考试名称</th><th>分类</th><th>班级</th><th>状态</th></tr></thead>
        <tbody>{exams.map(item => <tr key={item.id}>
          <td><time dateTime={item.date}>{item.date}</time></td>
          <td><button className="link" onClick={() => setSelection(item.id)}>{item.title}</button></td>
          <td>{item.category}</td><td>{item.classes.length} 个班</td>
          <td><span className={"status " + (item.published ? "pass" : "missing")}>{item.published ? "已发布" : "待发布"}</span></td>
        </tr>)}</tbody>
      </table></div>}
    </>}
    {exam && reportData && <>
      {user.role === 0 && module === "approval" && <section className="panel">
        <h2>提交与发布</h2>
        <div className="table"><table><thead><tr><th>考试时班级</th><th>科目</th><th>已登记 / 应考</th><th>状态</th></tr></thead><tbody>
          {groups.map(g => <tr key={g.classId + ":" + g.course}><td>{exam.classes.find(c => c.id === g.classId)?.name}</td>
            <td>{g.course}</td><td>{g.done} / {g.total}</td><td>{g.submitted ? "已提交" : "录入中"}
              {g.submitted && !exam.published && <button className="link" disabled={busy} onClick={() => void change({ kind: "return", id, classId: g.classId, course: g.course })}>退回更正</button>}</td></tr>)}
        </tbody></table></div>
        {!exam.published && <button className="assessment-publish" disabled={busy || !groups.length || groups.some(g => !g.submitted || g.done !== g.total)}
          onClick={() => { if (window.confirm("发布后学生即可查询本轮成绩。确认发布？")) void change({ kind: "publish", id }); }}>发布成绩</button>}
      </section>}
      {user.role !== 2 && ["entry", "import", "details"].includes(module) && course && <section className="panel assessment-tools">
        <div className="filters">{classCourseFilters}</div>
        <div className="actions">
          {classId !== undefined && <a href={endpoint("export", exportParams)}>导出本轮班级成绩</a>}
          {module === "import" && classId !== undefined && <a href={endpoint("export", { ...exportParams, template: "1" })}>下载 CSV 模板</a>}
        </div>
        {group && <p>{group.done} / {group.total} 人已登记 · {exam.published ? "已发布" : group.submitted ? "已提交" : "录入中"}</p>}
        {module === "entry" && reportData.canSetRule && writable[0] && <RuleForm key={exam.id + JSON.stringify(writable[0].rule)}
          rule={writable[0].rule} busy={busy} save={values => change({ ...values, kind: "rule", id })} />}
        {canEdit && classId !== undefined && <>
          {module === "entry" && <GradeForm key={exam.id + ":" + classId} exam={exam} rows={writable} busy={busy} change={change} />}
          {module === "import" && <BatchForm key={exam.id + ":" + classId} exam={exam} classId={classId} api={api} saved={saved} />}
        </>}
        {!canEdit && (module === "entry" || module === "import") &&
          <p>{group?.submitted ? "本班本科目已提交。管理员退回后可继续修改。" : "当前班级暂无可录入的学生。"}</p>}
        {module === "entry" && group && !exam.published && !group.submitted &&
          <button disabled={busy || group.done !== group.total} onClick={() => void change({ kind: "submit", id, classId })}>提交本班本科成绩</button>}
      </section>}
      {showDetails && ((user.role === 2 || course) ? <section className="panel">
        <h2>{user.role === 2 ? "各科成绩与复核" : "成绩明细"}</h2>
        <div className="table"><table><thead><tr>{user.role !== 2 && <><th>学号</th><th>姓名</th></>}<th>科目</th><th>成绩</th><th className="score-status">状态</th>{user.role !== 2 && <th>名次</th>}<th>复核</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.student + ":" + r.course}>{user.role !== 2 && <><td>{r.student}</td><td>{r.name}</td></>}
            <td>{r.course}</td><td className="score-value">{typeof r.value === "number" ? `${scoreText(r.value)} / ${r.rule.maximum} 分` : assessmentValue(r.value)}
              {r.components && <div><small>平时 {scoreText(r.components.usual)} / {r.rule.usualMax} · 期末 {scoreText(r.components.final)} / {r.rule.finalMax}</small></div>}</td>
            <td>{typeof r.value === "string" ? <span className="status missing">{r.value}</span> : <Status value={r.value} maximum={r.rule.maximum} />}</td>
            {user.role !== 2 && <td>{sortable(r.value) >= 0 ? ranked.indexOf(sortable(r.value)) + 1 : "—"}</td>}<td>
              {exam.published && <ReviewForm exam={exam} row={r} user={user} busy={busy} change={change} />}
            </td></tr>)}</tbody></table>{!rows.length && <p className="empty">当前范围暂无成绩记录。</p>}</div>
      </section> : <p>请选择科目后查看本场成绩明细。</p>)}
    </>}
  </div>;
}
