import { useState } from "react";
import type { Snapshot } from "./types";

export function ClassRanking({ data, username }: { data: Snapshot; username: string }) {
  const [subject, setSubject] = useState("");
  const record = data.classes[0];
  if (!record) return <section className="panel">尚未分配班级。</section>;

  const members = data.classRanking ?? [];
  const courses = [...new Set(members.flatMap((member) => member.grades.map((grade) => grade.course)))];
  const course = courses.includes(subject) ? subject : courses[0];
  const sorted = members.map((member) => ({
    ...member,
    score: member.grades.find((grade) => grade.course === course)?.score ?? -1,
  })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  let rank = 0;
  const rows = sorted.map((member, index) => {
    if (member.score !== sorted[index - 1]?.score) rank = index + 1;
    return { ...member, rank: member.score < 0 ? null : rank };
  });
  const ownRank = rows.find((member) => member.id === username)?.rank;
  const ranked = rows.filter((member) => member.rank !== null).length;

  return (
    <>
      <section className="panel">
        <h2>{record.name}</h2>
        <p>全班 {members.length} 人 · {record.inactive ? "已停用" : "启用"}</p>
        {course && (
          <div className="filters">
            <label>排名科目
              <select value={course} onChange={(event) => setSubject(event.target.value)}>
                {courses.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
        )}
        <p>我的排名 <strong>{ownRank ? `第 ${ownRank} 名（${ranked} 人参评）` : "未录入成绩"}</strong></p>
        <small>按所选科目的当前成绩排名，同分并列，未录入的同学不计入排名。</small>
      </section>
      <section className="table">
        <table>
          <thead><tr><th>名次</th><th>姓名</th><th>成绩</th></tr></thead>
          <tbody>
            {rows.map((member) => (
              <tr key={member.id} className={member.id === username ? "own-rank" : undefined}>
                <td>{member.rank ?? "—"}</td>
                <td>{member.name}{member.id === username && "（我）"}</td>
                <td>{member.score < 0 ? "未录入" : Number(member.score.toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
