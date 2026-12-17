import { useEffect, useState } from "react";
import { assessmentValue, type ScopedGrades } from "./assessment-types";
import { Pagination } from "./components";
import { gradeTargetLabel } from "./grade-entry";
import type { Result, Snapshot } from "./types";

export function ClassRanking({ data, username, revision, api }: {
  data: Snapshot; username: string; revision: number; api: <T>(url: string) => Promise<Result<T>>;
}) {
  const [course, setCourse] = useState("");
  const [exam, setExam] = useState("");
  const [index, setIndex] = useState(1);
  const [report, setReport] = useState<{ key: string; data?: ScopedGrades; error?: string }>();
  const record = data.classes[0];
  const available = [
    ...(data.queryExams ?? []),
    ...(data.rankingRounds ?? []).map(round => ({ id: String(round.id), title: round.type, date: round.date, courses: round.courses })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const courses = [...new Set(available.flatMap(item => item.courses))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const exams = available.filter(item => item.courses.includes(course));
  const selected = exams.find(item => item.id === exam);
  const query = record && selected ? new URLSearchParams({ exam: selected.id, course }).toString() : "";
  const key = query + ":" + revision;
  useEffect(() => {
    if (!query) return;
    let stale = false;
    api<ScopedGrades>("grade-scope?" + query)
      .then(result => { if (!stale) setReport({ key, data: result.data }); })
      .catch(error => { if (!stale) setReport({ key, error: String(error) }); });
    return () => { stale = true; };
  }, [api, query, key]);
  if (!record) return <p>尚未分配班级。</p>;
  const current = query && report?.key === key ? report : undefined;
  const sorted = (current?.data?.rows ?? []).map(member => ({
    ...member, score: typeof member.value === "number" ? member.value : -1,
  })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  let rank = 0;
  const rows = sorted.map((member, index) => {
    if (member.score !== sorted[index - 1]?.score) rank = index + 1;
    return { ...member, rank: member.rank ?? (member.score < 0 ? null : rank) };
  });
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const page = Math.min(index, pages);
  const ownRank = rows.find((member) => member.id === username)?.rank;
  const ranked = current?.data?.rankedCount ?? rows.filter(member => member.rank !== null).length;

  return (
    <>
      <div className="filters">
        <label>科目
          <select aria-label="科目" value={course} onChange={event => {
            setCourse(event.target.value);
            setExam("");
            setIndex(1);
          }}>
            <option value="">请选择科目</option>
            {courses.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="exam-select">考试场次
          <select aria-label="考试场次" disabled={!course} value={selected?.id ?? ""} onChange={event => { setExam(event.target.value); setIndex(1); }}>
            <option value="">{course ? "请选择考试" : "请先选择科目"}</option>
            {exams.map(item => <option key={item.id} value={item.id}>{gradeTargetLabel(item)}</option>)}
          </select>
        </label>
      </div>
      {!courses.length && <p>暂无可查看排名的考试。</p>}
      {query && !current && <p role="status">正在读取考试排名…</p>}
      {current?.error && <p role="alert">{current.error}</p>}
      {current?.data && <>
        <h2>{current.data.className ?? record.name}</h2>
        <p>我的排名 <strong>{ownRank ? `第 ${ownRank} 名（${ranked} 人参评）` : "暂无名次"}</strong></p>
        <p>按本场考试的本科目成绩排名。同分并列，缺考、缓考和未录入不计入排名。</p>
        <section className="table">
          <table>
            <thead><tr><th>名次</th><th>姓名</th><th>成绩</th></tr></thead>
            <tbody>
              {rows.slice((page - 1) * 10, page * 10).map(member => (
                <tr key={member.id} className={member.id === username ? "own-rank" : undefined}>
                  <td>{member.rank ?? "—"}</td>
                  <td>{member.name}{member.id === username && "（我）"}</td>
                  <td>{assessmentValue(member.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination label="班级排名分页" page={page} pageCount={pages} onPageChange={setIndex} />
        </section>
      </>}
    </>
  );
}
