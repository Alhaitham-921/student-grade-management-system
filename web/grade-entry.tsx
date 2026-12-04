import { useEffect, useState } from "react";
import type { Student, ExamRound } from "./types";

interface ExamRecord { roundId?: number; record: number; time: string; exam?: string; score: number }
export interface GradeInput { roundId?: number; id: string; score: number; mode: string; exam?: string; record?: number }

export function GradeEntry({ round, student, choices, onSelect, course, revision, initialExam, busy, onSave }: {
  round?: ExamRound; choices: Student[]; onSelect: (student: Student, exam?: string) => void;
  student: Student; course: string; revision: number; initialExam: string; busy: boolean;
  onSave: (input: GradeInput, next: boolean) => Promise<void>;
}) {
  const existing = round ? student.roundScores?.[round.id] !== undefined : student.grades.some(grade => grade.course === course);
  const [mode, setMode] = useState(existing ? "correct" : "new");
  const [exam, setExam] = useState(initialExam);
  const [score, setScore] = useState("");
  const [history, setHistory] = useState<ExamRecord[]>([]);
  const [record, setRecord] = useState<number>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (mode !== "correct") return;
    const controller = new AbortController();
    const query = new URLSearchParams({ scope: "student", id: student.id, course });
    fetch("/api/grade-trend?" + query, { signal: controller.signal }).then(async response => {
      const result = await response.json();
      if (result.error || result.revision !== revision) throw Error(result.error || "数据已更新，请关闭表单并刷新");
      const records: ExamRecord[] = round ? result.data.filter((r: ExamRecord) => r.roundId === round.id) : result.data;
      const last = records.at(-1);
      if (!last) throw Error("没有可更正的考试");
      setHistory(records);
      setRecord(last.record);
      setScore(String(last.score));
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => controller.abort();
  }, [student.id, course, revision, mode, round]);
  return <form onSubmit={event => {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
    const input = { id: student.id, score: Number(score), mode,
      ...(mode === "new" ? (round ? { roundId: round.id } : { exam: exam.trim() }) : { record }) };
    void onSave(input, button?.value === "next");
  }}>
    <label>学生<select aria-label="学生" value={student.id} onChange={e => {
      const next = choices.find(s => s.id === e.target.value);
      if (next) onSelect(next, exam);
    }}>{choices.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}</select></label>
    <p>任教科目 · {course}</p>
    <label>录入方式<select value={mode} onChange={event => {
      setMode(event.target.value); setScore(""); setRecord(undefined); setError("");
    }}>
      {(!round || !existing) && <option value="new">录入新考试</option>}
      {existing && <option value="correct">更正已有成绩</option>}
    </select></label>
    {round && <p>{round.date} · {round.type}</p>}
    {mode === "new" ? !round && <label>考试名称<input required value={exam} onChange={e => setExam(e.target.value)} /></label> :
      <label>选择考试<select value={record ?? ""} onChange={event => {
        const selected = history.find(item => item.record === Number(event.target.value));
        if (selected) { setRecord(selected.record); setScore(String(selected.score)); }
      }}>
        {history.map((item, i) => <option key={item.record} value={item.record}>
          {i + 1}. {item.exam || "未命名考试"} · {item.time} · {item.score} 分
        </option>)}
      </select></label>}
    <label>成绩（0–100）<input required type="number" min="0" max="100" step="any"
      value={score} onChange={event => setScore(event.target.value)} /></label>
    {error && <p role="alert">{error}</p>}
    <fieldset className="grade-buttons" disabled={busy || (mode === "correct" ? record === undefined : !round && !exam.trim())}>
      <button>保存</button>
      {mode === "new" && <button value="next" className="secondary">保存并录入下一位</button>}
    </fieldset>
  </form>;
}
