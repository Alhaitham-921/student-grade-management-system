import { useEffect, useState } from "react";
import type { Snapshot, User } from "./types";

interface Profile {
  id: string | number;
  date: string;
  type: string;
  scores: Record<string, number | null>;
  legacy?: boolean;
}

function RadarPlot({ entries }: { entries: [string, number | null][] }) {
  const position = (i: number, value: number) => {
    const angle = i * 2 * Math.PI / entries.length - Math.PI / 2;
    return { x: 240 + 1.3 * value * Math.cos(angle), y: 168 + 1.3 * value * Math.sin(angle) };
  };
  const ring = (values: number[]) => values.map((value, i) => {
    const { x, y } = position(i, value);
    return x + "," + y;
  }).join(" ");
  const complete = entries.every(([, value]) => value !== null);
  return <svg viewBox="0 0 480 350" role="img" aria-label="本轮各科成绩雷达图，满分100分，逐科分数见右侧或下方明细">
    {[25, 50, 75, 100].map(value => <polygon key={value} className="radar-grid" points={ring(entries.map(() => value))} />)}
    {entries.map(([course], i) => {
      const edge = position(i, 100), label = position(i, 112);
      return <g key={course}><line className="radar-grid" x1="240" y1="168" x2={edge.x} y2={edge.y}/>
        <text x={label.x} y={label.y} dominantBaseline="middle"
          textAnchor={label.x > 250 ? "start" : label.x < 230 ? "end" : "middle"}>
          {Array.from(course).length > 8 ? Array.from(course).slice(0, 7).join("") + "…" : course}
        </text></g>;
    })}
    <g className="radar-shape">
      {complete && <polygon points={ring(entries.map(([, value]) => value!))} />}
      {entries.map(([course, value], i) => {
        if (value === null) return null;
        const p = position(i, value), next = (i + 1) % entries.length, adjacent = entries[next][1];
        const end = adjacent === null ? null : position(next, adjacent);
        return <g key={course}>
          {!complete && end && <line x1={p.x} y1={p.y} x2={end.x} y2={end.y}/>}
          <circle cx={p.x} cy={p.y} r="4"><title>{course} · {value} 分</title></circle></g>;
      })}
    </g>
  </svg>;
}

export function ExamRadar({ data, user, revision, busy, createRound }: {
  data: Snapshot; user: User; revision: number; busy: boolean;
  createRound: (params: { date: string; type: string }) => Promise<void>;
}) {
  const [student, setStudent] = useState("");
  const [selection, setSelection] = useState("");
  const [type, setType] = useState("月考");
  const [date, setDate] = useState("");
  const [result, setResult] = useState<{ key: string; rounds: Profile[]; error?: string }>();
  const current = data.students.find(s => s.id === student) ?? data.students[0];
  const id = current?.id;
  const key = id + ":" + revision;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    fetch("/api/exam-radar?" + new URLSearchParams({ id }), { signal: controller.signal })
      .then(async response => {
        const json = await response.json();
        if (!response.ok || json.error) throw Error(json.error || "读取考核失败");
        setResult({ key, rounds: json.data });
      }).catch(e => { if (!controller.signal.aborted) setResult({ key, rounds: [], error: String(e) }); });
    return () => controller.abort();
  }, [id, key]);
  const loaded = result?.key === key ? result : undefined;
  const rounds = loaded?.rounds ?? [];
  const round = rounds.find(r => String(r.id) === selection) ?? rounds[0];
  const entries = Object.entries(round?.scores ?? {});
  return <section className="panel exam-radar">
    {user.role === 0 && <details><summary>安排统一考核</summary>
      <form className="filters" onSubmit={e => { e.preventDefault(); void createRound({ date, type }); }}>
        <label>考试类型<select value={type} onChange={e => setType(e.target.value)}>
          {["周测", "月考", "期中考", "期末考"].map(t => <option key={t}>{t}</option>)}
        </select></label>
        <label>考试日期<input type="date" required value={date} onChange={e => setDate(e.target.value)}/></label>
        <button disabled={busy}>创建轮次</button>
      </form><p>本轮面向全部班级，包含创建时所有任课教师的科目。</p>
    </details>}
    <div className="filters">
      {user.role !== 2 && <label>学生<select aria-label="查看学生" value={id ?? ""} onChange={e => setStudent(e.target.value)}>
        {data.students.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}
      </select></label>}
      {round && <label>考核轮次<select aria-label="查看考核轮次" value={String(round.id)} onChange={e => setSelection(e.target.value)}>
        {rounds.map(r => <option key={r.id} value={String(r.id)}>{r.date} · {r.type}{r.legacy ? "（历史记录）" : ""}</option>)}
      </select></label>}
    </div>
    {loaded?.error ? <p role="alert">{loaded.error}</p> : !id ? <p>暂无可查看的学生。</p> :
      !loaded ? <p role="status">正在读取考核…</p> : !round ? <p>暂无统一考核或具名考试记录。</p> :
      <div key={key + ":" + round.id}>
        <h2>{current.name} · {round.type}</h2>
        <p>{round.date} · 已录入 {entries.filter(([,v]) => v !== null).length} / {entries.length} 科</p>
        {round.legacy && <p>历史视图按录入日期和考试名称归集，仅列有具名记录的科目。同科出现多条时标为待核对。</p>}
        <div className="radar-layout">
          {entries.length >= 3 && <RadarPlot entries={entries} />}
          <dl className="radar-values">{entries.map(([course, score]) => <div key={course}>
            <dt>{course}</dt><dd>{score === null ? round.legacy ? "待核对" : "未录入" : Number(score.toFixed(2)) + " 分"}</dd>
            <span className="score-track">{score !== null && <i style={{ width: score + "%" }} />}</span>
          </div>)}</dl>
        </div>
        <small>{entries.length < 3 ? "少于三科，按科目显示分数条。" : "每圈 25 分，外圈 100 分。缺少分数的轴留空。"}</small>
      </div>}
  </section>;
}
