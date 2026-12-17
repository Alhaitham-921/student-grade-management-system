import React, { useEffect, useState } from "react";
import type { ExamProfile, Result, Student } from "./types";
export function BookIcon() {
  return (
    <svg
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 6c-3-3-7-3-10-2v16c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-1-10 2Z" />
      <path d="M12 6v16" />
    </svg>
  );
}
export function Status({ value, maximum = 100 }: { value: number | null; maximum?: number }) {
  const percent = value === null ? null : value / maximum * 100;
  return (
    <span
      className={
        "status " + (percent === null ? "missing" : percent < 60 ? "low" : percent >= 90 ? "excellent" : "pass")
      }
    >
      {percent === null ? "未录入" : percent < 60 ? "不及格" : percent >= 90 ? "优秀" : "及格"}
    </span>
  );
}
export function StudentDetail({
  student,
  className,
}: {
  student: {
    id: string;
    name: string;
    grades: { course: string; score: number }[];
  };
  className: string;
}) {
  return (
    <>
      <p>
        {student.id}　{student.name}
      </p>
      <p>{className}</p>
      {student.grades.map((g) => (
        <p key={g.course}>
          {g.course}：{Number(g.score.toFixed(2))}
        </p>
      ))}
      <p>
        平均分：
        {student.grades.length
          ? (
              student.grades.reduce((n, g) => n + g.score, 0) /
              student.grades.length
            ).toFixed(2)
          : "--"}
      </p>
      <small>未录入成绩不计入平均分。</small>
    </>
  );
}
export function MyScores({
  student,
  className,
  revision,
  api,
}: {
  student: Student;
  className: string;
  revision: number;
  api: <T>(url: string) => Promise<Result<T>>;
}) {
  const [selected, setSelected] = useState("");
  const [result, setResult] = useState<{ revision: number; exams?: ExamProfile[]; error?: string }>();
  useEffect(() => {
    let cancelled = false;
    api<ExamProfile[]>("exam-radar?" + new URLSearchParams({ id: student.id }))
      .then(({ data }) => {
        if (!cancelled) setResult({ revision, exams: data.filter(exam => !exam.legacy &&
          (exam.category || Object.values(exam.scores).some(value => value !== null)))
          .sort((a, b) => b.date.localeCompare(a.date)) });
      })
      .catch(() => { if (!cancelled) setResult({ revision, error: "考试场次读取失败，请刷新后重试。" }); });
    return () => { cancelled = true; };
  }, [student.id, revision, api]);
  const loaded = result?.revision === revision ? result : undefined;
  const exams = loaded?.exams ?? [];
  const exam = selected === "current" || !loaded ? undefined
    : exams.find(item => String(item.id) === selected) ?? exams[0];
  const grades = exam ? Object.entries(exam.scores).map(([course, score]) => ({
    course, score, status: exam.statuses?.[course], maximum: exam.maximums?.[course], components: exam.components?.[course],
  })) : student.grades.map(grade => ({ ...grade, status: undefined, maximum: undefined, components: undefined }));
  const scores = grades.flatMap(grade => grade.score === null ? [] : [grade.score]);
  const n = scores.length;
  return (
    <>
      <p>
        {student.name}　{student.id}　{className}
      </p>
      {!loaded && selected !== "current" ? <p role="status">正在读取考试场次…</p> : <>
      {loaded?.error && <p role="alert">{loaded.error}</p>}
      <div className="filters">
        <label>考试场次
          <select value={exam ? String(exam.id) : "current"} onChange={event => setSelected(event.target.value)}>
            {exams.map(item => <option key={item.id} value={String(item.id)}>{item.type} · {item.date}</option>)}
            <option value="current">各科当前登记分</option>
          </select>
        </label>
      </div>
      <h2>{exam ? `${exam.type} · ${exam.date}` : "各科当前登记分"}</h2>
      {exam?.term && <p>{exam.term}{exam.category && ` · ${exam.category}`}</p>}
      <div className="summary">
        <div>
          <small>已录入科目</small>
          <strong>{n}</strong>
        </div>
        <div>
          <small>{exam ? "本场平均分" : "当前登记分平均值"}</small>
          <strong>
            {n
              ? (scores.reduce((sum, score) => sum + score, 0) / n).toFixed(2)
              : "--"}
          </strong>
        </div>
      </div>
      <section className="table">
        <table>
          <thead>
            <tr>
              <th>科目</th>
              <th>成绩</th>
              <th className="score-status">状态</th>
            </tr>
          </thead>
          <tbody>
            {grades.map((g) => (
              <tr key={g.course}>
                <td>{g.course}</td>
                <td>{g.score === null ? "—" : Number(g.score.toFixed(2))}{g.score !== null && g.maximum !== undefined && ` / ${g.maximum}`}
                  {g.components && <div><small>平时 {Number(g.components.usual.toFixed(2))} · 期末 {Number(g.components.final.toFixed(2))}</small></div>}</td>
                <td>
                  {g.status ? <span className="status missing">{g.status}</span> : <Status value={g.score} maximum={g.maximum} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!grades.length && <p className="empty">暂无成绩，请等待教师录入。</p>}
      </section>
      <p>{exam ? "平均分按本场有分数的科目计算。" : "每科显示当前登记的一笔分数，可能来自不同场次。下方各科分数可用于计算当前登记分的平均值。"}</p>
      </>}
      <section className="panel">
        <h2>我的班级</h2>
        <p>{className}</p>
        <small>班级由管理员统一分配。</small>
      </section>
    </>
  );
}

export function Pagination({ label, page, pageCount, onPageChange, summary }: {
  label: string;
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  summary?: string;
}) {
  return <div className="pagination" role="group" aria-label={label}>
    <span role="status">第 {page} / {pageCount} 页{summary ? " · " + summary : ""}</span>
    <span className="pagination-controls">
      <button type="button" className="secondary" disabled={page === 1}
        onClick={() => onPageChange(page - 1)}>上一页</button>
      <label>跳至
        <select aria-label="跳至页码" value={page} disabled={pageCount === 1}
          onChange={event => onPageChange(Number(event.target.value))}>
          {Array.from({ length: pageCount }, (_, index) => index + 1).map(number =>
            <option key={number} value={number}>第 {number} 页</option>)}
        </select>
      </label>
      <button type="button" className="secondary" disabled={page === pageCount}
        onClick={() => onPageChange(page + 1)}>下一页</button>
    </span>
  </div>;
}
