import { useEffect, useState } from "react";
import type { Student, ExamRound } from "./types";
import type { GradeComponents, GradeDetails, GradeRule, GradingExam } from "./assessment-types";

interface Correction {
  time: string; actor: string; before: number | string | null; after: number | string | null; reason?: string;
}
interface ExamRecord { corrections?: Correction[]; roundId?: number; record: number; time: string; exam?: string; score: number }
export type GradeInput =
  | { id: string; score: number; mode: string; roundId?: number; exam?: string; record?: number; reason?: string }
  | { id: string; score: number | GradeComponents; assessmentId: string; classId: number; reason?: string };

export function RuleForm({ rule, busy, save }: {
  rule: GradeRule; busy: boolean; save: (values: Record<string, unknown>) => Promise<unknown>;
}) {
  const [weighted, setWeighted] = useState(!!rule.weights);
  return <details><summary>评分规则 · 满分 {rule.maximum} 分{rule.weights && ` · 平时 ${rule.weights.usual}% / 期末 ${rule.weights.final}%`}</summary>
    <form className="filters" onSubmit={event => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const values = Object.fromEntries([...fields].map(([key, value]) => [key, Number(value)]));
      void save({ ...values, weighted });
    }}>
      <label>录入方式<select value={weighted ? "weighted" : "single"} onChange={e => setWeighted(e.target.value === "weighted")}>
        <option value="single">单项成绩</option><option value="weighted">平时 + 期末</option>
      </select></label>
      <label>科目满分<input name="maximum" type="number" required min="0.01" max="10000" step="0.01" defaultValue={rule.maximum} /></label>
      {weighted && <>
        <label>平时满分<input name="usualMax" type="number" required min="0.01" max="10000" step="0.01" defaultValue={rule.usualMax ?? 100} /></label>
        <label>期末满分<input name="finalMax" type="number" required min="0.01" max="10000" step="0.01" defaultValue={rule.finalMax ?? 100} /></label>
        <label>平时占比（%）<input name="usualWeight" type="number" required min="0" max="100" step="any" defaultValue={rule.weights?.usual ?? 40} /></label>
        <label>期末占比（%）<input name="finalWeight" type="number" required min="0" max="100" step="any" defaultValue={rule.weights?.final ?? 60} /></label>
      </>}
      <button disabled={busy}>保存评分规则</button>
    </form>
  </details>;
}

const scoreText = (score: number) => String(Number(score.toFixed(2)));

export function ComponentInputs({ rule, components }: Pick<GradeDetails, "rule" | "components">) {
  return <div className="assessment-inline">
    <label>平时成绩（0–{rule.usualMax}）<input name="usual" type="number" required min="0" max={rule.usualMax} step="0.01" defaultValue={components && scoreText(components.usual)} /></label>
    <label>期末成绩（0–{rule.finalMax}）<input name="final" type="number" required min="0" max={rule.finalMax} step="0.01" defaultValue={components && scoreText(components.final)} /></label>
  </div>;
}

export function readAssessmentScore(fields: FormData, rule: GradeRule) {
  return rule.weights ? { usual: Number(fields.get("usual")), final: Number(fields.get("final")) } : Number(fields.get("score"));
}

export interface GradeTarget {
  id: string;
  title: string;
  date?: string;
  round?: ExamRound;
  assessment?: GradingExam;
}

export const gradeTargetCategory = (target: GradeTarget) => target.assessment?.category ?? target.round?.type ?? "日常成绩";

export const gradeTargetLabel = ({ title, date }: GradeTarget) => date ? title + " · " + date : title;

async function readHistory<T>(url: string, revision: number, signal: AbortSignal): Promise<T[]> {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("历史记录接口暂不可用，请刷新页面后重试。");
  const result = await response.json().catch(() => null);
  if (!result) throw Error("历史记录读取失败，请稍后重试。");
  if (!response.ok || result.error) throw Error(result.error || "历史记录读取失败，请稍后重试。");
  if (result.revision !== revision) throw Error("成绩数据已更新，请关闭表单并刷新。");
  if (!Array.isArray(result.data)) throw Error("历史记录读取失败，请稍后重试。");
  return result.data;
}

function historyError(error: unknown) {
  if (error instanceof Error && error.name === "TimeoutError") return "读取历史记录超时，请稍后重试。";
  if (error instanceof Error && error.name === "Error") return error.message;
  return "暂时无法读取历史记录，请检查服务后重试。";
}

export function GradeEntry({ target, targets, student, choices, onSelect, course, revision, initialExam, busy, onSave }: {
  target: GradeTarget; targets: GradeTarget[]; choices: Student[];
  onSelect: (student: Student, targetId: string, exam: string) => void;
  student: Student; course: string; revision: number; initialExam: string; busy: boolean;
  onSave: (input: GradeInput, next: boolean) => Promise<void>;
}) {
  const { round, assessment } = target;
  const row = assessment?.rows[student.id];
  const hasAssessmentGrade = !!row && row.value !== null;
  const existing = round ? student.roundScores?.[round.id] !== undefined : student.grades.some(grade => grade.course === course);
  const [mode, setMode] = useState(existing ? "correct" : "new");
  const [exam, setExam] = useState(initialExam);
  const [score, setScore] = useState(typeof row?.value === "number" ? scoreText(row.value) : "");
  const [history, setHistory] = useState<ExamRecord[]>([]);
  const [assessmentHistory, setAssessmentHistory] = useState<Correction[]>();
  const [record, setRecord] = useState<number>();
  const [historyFailure, setHistoryFailure] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (assessment || mode !== "correct") return;
    const controller = new AbortController();
    const query = new URLSearchParams({ scope: "student", id: student.id, course });
    setHistoryFailure("");
    readHistory<ExamRecord>("/api/grade-trend?" + query, revision, controller.signal).then(items => {
      if (controller.signal.aborted) return;
      const records = round ? items.filter(r => r.roundId === round.id) : items;
      const last = records.at(-1);
      if (!last) throw Error("没有可更正的考试");
      setHistory(records);
      setRecord(last.record);
      setScore(scoreText(last.score));
    }).catch(e => { if (!controller.signal.aborted) setHistoryFailure(historyError(e)); });
    return () => controller.abort();
  }, [student.id, course, revision, mode, round, assessment]);
  useEffect(() => {
    if (!assessment || !hasAssessmentGrade) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ id: assessment.id, student: student.id });
    readHistory<Correction>("/api/assessments/corrections?" + query, revision, controller.signal)
      .then(items => { if (!controller.signal.aborted) setAssessmentHistory(items); })
      .catch(e => { if (!controller.signal.aborted) setHistoryFailure(historyError(e)); });
    return () => controller.abort();
  }, [assessment, hasAssessmentGrade, student.id, revision]);
  const corrections = assessment ? assessmentHistory
    : record === undefined ? undefined : history.find(item => item.record === record)?.corrections ?? [];
  const correcting = assessment ? row?.value != null || assessment.published : mode === "correct";
  const advance = assessment ? row?.value === null && !assessment.published : mode === "new";

  return <form onSubmit={event => {
    event.preventDefault();
    if (busy) return;
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get("reason") ?? "").trim();
    if (correcting && !reason) { setError("请填写更正原因"); return; }
    const input = assessment && row
      ? { id: student.id, score: readAssessmentScore(fields, assessment.rule), assessmentId: assessment.id, classId: row.classId,
          reason }
      : { id: student.id, score: Number(score), mode,
          ...(mode === "new" ? (round ? { roundId: round.id } : { exam: exam.trim() }) : { record, reason }) };
    void onSave(input, button?.value === "next");
  }}>
    <label>学生<select aria-label="学生" value={student.id} disabled={busy} onChange={e => {
      const next = choices.find(s => s.id === e.target.value);
      if (next) onSelect(next, target.id, exam);
    }}>{choices.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}</select></label>
    <p className="grade-entry-course">任教科目 · {course}</p>
    {targets.length > 1 ? <label>考试场次<select aria-label="考试场次" title={gradeTargetLabel(target)}
      value={target.id} disabled={busy}
      onChange={e => onSelect(student, e.target.value, exam)}>
      {targets.map(item => <option key={item.id} value={item.id}>
        {gradeTargetLabel(item)}
        {item.assessment?.published ? "（已发布）" : ""}
      </option>)}
    </select></label> : <p className="grade-entry-scope">考试场次 <strong>{gradeTargetLabel(target)}</strong></p>}
    {!assessment && !round && <label>录入方式<select value={mode} onChange={event => {
      setMode(event.target.value); setScore(""); setRecord(undefined); setError("");
    }}>
      <option value="new">录入新考试</option>
      {existing && <option value="correct">更正已有成绩</option>}
    </select></label>}
    {!assessment && (mode === "new" ? !round && <label>考试名称<input required value={exam} onChange={e => setExam(e.target.value)} /></label> :
      <label>选择考试<select value={record ?? ""} onChange={event => {
        const selected = history.find(item => item.record === Number(event.target.value));
        if (selected) { setRecord(selected.record); setScore(scoreText(selected.score)); }
      }}>
        {history.map((item, i) => <option key={item.record} value={item.record}>
          {i + 1}. {item.exam || "未命名考试"} · {item.time} · {scoreText(item.score)} 分
        </option>)}
      </select></label>)}
    {(assessment ? hasAssessmentGrade : mode === "correct") && <section aria-label="历史修改记录">
      <h3>历史修改记录</h3>
      {historyFailure ? <p role="alert">{historyFailure}</p> : corrections?.length ? <ul>{[...corrections].reverse().map((item, index) => (
        <li key={index}>{item.time} · {item.actor} · {item.before ?? "未录入"} → {item.after ?? "未录入"}<br />
          原因：{item.reason || "当时未记录原因"}</li>
      ))}</ul> : <p>{corrections ? "暂无修改记录" : "正在读取修改记录…"}</p>}
    </section>}
    {correcting && <label>更正原因<input name="reason" required maxLength={100} /></label>}
    {assessment?.rule.weights ? <ComponentInputs rule={assessment.rule} components={row?.components} /> :
      <label>成绩（0–{assessment?.rule.maximum ?? 100}，最多两位小数）<input name="score" required type="number" min="0" max={assessment?.rule.maximum ?? 100} step="0.01"
        value={score} onChange={event => setScore(event.target.value)} /></label>}
    {error && <p role="alert">{error}</p>}
    <fieldset className="grade-buttons" disabled={busy || (assessment ? !row || row.locked :
      mode === "correct" ? record === undefined : !round && !exam.trim())}>
      <button>保存</button>
      {advance && <button value="next" className="secondary">保存并录入下一位</button>}
    </fieldset>
  </form>;
}
