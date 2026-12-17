import { useEffect, useState } from "react";
import { Pagination } from "./components";
import { gradeTargetLabel } from "./grade-entry";

interface RankingResult {
  grade: string;
  maximum: number;
  courses: string[];
  rows: { name: string; className: string; own: boolean; rank: number; total: number }[];
}

export function GradeRanking({ studentId, exams, revision }: {
  studentId: string;
  exams: { id: string; title: string; date: string }[];
  revision: number;
}) {
  const [selection, setSelection] = useState("");
  const [index, setIndex] = useState(1);
  const [result, setResult] = useState<{ key: string; data?: RankingResult; error?: string }>();
  const exam = exams.find(item => item.id === selection) ?? exams[0];
  const query = exam ? new URLSearchParams({ id: exam.id, student: studentId }).toString() : "";
  const key = query + ":" + revision;
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    fetch("/api/assessments/grade-ranking?" + query, { signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || result.error) throw Error(result.error ?? "无法读取年级排名。");
        setResult({ key, data: result.data });
      })
      .catch(error => { if (!controller.signal.aborted) setResult({ key, error: String(error.message ?? error) }); });
    return () => controller.abort();
  }, [key, query]);
  const current = result?.key === key ? result : undefined;
  const rows = current?.data?.rows ?? [];
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(index, pages);
  const ownRank = rows.find(row => row.own)?.rank;
  return <section className="panel">
    <h2>年级排名</h2>
    {exam ? <div className="filters">
      <label className="exam-select">考试场次
        <select aria-label="考试场次" value={exam.id} onChange={event => { setSelection(event.target.value); setIndex(1); }}>
          {exams.map(item => <option key={item.id} value={item.id}>{gradeTargetLabel(item)}</option>)}
        </select>
      </label>
    </div> : <p>暂无已发布的正式考试可查看年级排名。</p>}
    {exam && !current && <p role="status">正在读取年级排名…</p>}
    {current?.error && <p role="alert">{current.error}</p>}
    {current?.data && <>
      <p>{current.data.grade} · {ownRank ? `第 ${ownRank} 名` : "当前学生暂无名次"} · {rows.length} 人参评</p>
      <p className="subtext">按同轮、同科目组合的完整总分排序，同分并列。参评科目为 {current.data.courses.join("、")}。</p>
      {rows.length > 0 && <div className="table"><table>
        <thead><tr><th>名次</th><th>学生</th><th>考试时班级</th><th>总分 / 满分</th></tr></thead>
        <tbody>{rows.slice((page - 1) * pageSize, page * pageSize).map((row, offset) => (
          <tr key={(page - 1) * pageSize + offset} className={row.own ? "own-rank" : undefined}>
            <td>{row.rank}</td><td>{row.name}{row.own && "（当前考生）"}</td>
            <td>{row.className}</td><td>{row.total} / {current.data!.maximum}</td>
          </tr>
        ))}</tbody>
      </table>
      <Pagination label="年级排名分页" page={page} pageCount={pages} onPageChange={setIndex} />
      </div>}
    </>}
  </section>;
}
