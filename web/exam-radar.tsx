import { useEffect, useState } from "react";
import type { ExamProfile, Snapshot, User } from "./types";
import { GradeTrend } from "./grade-trend";
import { GradeRanking } from "./grade-ranking";

const formatScore = (score: number) => Number(score.toFixed(2));

const asPercent = (exam: ExamProfile, course: string, score: number | null) =>
  score === null ? null : score / (exam.maximums?.[course] ?? 100) * 100;

function RadarPlot({ entries, comparison }: { entries: [string, number | null][]; comparison?: (number | null)[] }) {
  const position = (i: number, value: number) => {
    const angle = i * 2 * Math.PI / entries.length - Math.PI / 2;
    return { x: 240 + 1.3 * value * Math.cos(angle), y: 168 + 1.3 * value * Math.sin(angle) };
  };
  const ring = (values: number[]) => values.map((value, i) => {
    const { x, y } = position(i, value);
    return x + "," + y;
  }).join(" ");
  const complete = entries.every(([, value]) => value !== null);
  return <svg viewBox="0 0 480 350" role="img" aria-label="本轮各科成绩雷达图，按科目满分折算为百分制">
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
      {comparison?.every((value): value is number => value !== null) && <polygon className="radar-comparison"
        points={ring(comparison)} />}
      {comparison?.map((v, i) => v === null ? null : <circle className="radar-comparison-dot" key={entries[i][0]}
        cx={position(i, v).x} cy={position(i, v).y} r="3" />)}
      {complete && <polygon points={ring(entries.map(([, value]) => value!))} />}
      {entries.map(([course, value], i) => {
        if (value === null) return null;
        const p = position(i, value), next = (i + 1) % entries.length, adjacent = entries[next][1];
        const end = adjacent === null ? null : position(next, adjacent);
        return <g key={course}>
          {!complete && end && <line x1={p.x} y1={p.y} x2={end.x} y2={end.y}/>}
          <circle cx={p.x} cy={p.y} r="4"><title>{course} · {Number(value.toFixed(2))}%</title></circle></g>;
      })}
    </g>
  </svg>;
}

export function StudentAnalysis({ data, user, revision, rankingOnly = false }: {
  data: Snapshot; user: User; revision: number; rankingOnly?: boolean;
}) {
  const [selectedView, setView] = useState("history");
  const view = rankingOnly ? "ranking" : selectedView;
  const [student, setStudent] = useState("");
  const [selection, setSelection] = useState("");
  const [compare, setCompare] = useState(false);
  const [result, setResult] = useState<{ key: string; rounds: ExamProfile[]; error?: string }>();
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
        const rounds: ExamProfile[] = json.data;
        setResult({ key, rounds: [...rounds].sort((a, b) => b.date.localeCompare(a.date)) });
      }).catch(e => { if (!controller.signal.aborted) setResult({ key, rounds: [], error: String(e) }); });
    return () => controller.abort();
  }, [id, key]);
  const loaded = result?.key === key ? result : undefined;
  const rounds = loaded?.rounds ?? [];
  const round = rounds.find(r => String(r.id) === selection) ?? rounds[0];
  const entries = Object.entries(round?.scores ?? {});
  const earlier = round?.category && round.term ? rounds.slice(rounds.indexOf(round) + 1).find(r =>
    r.category === round.category && r.term === round.term && entries.some(([course]) => typeof r.scores[course] === "number")) : undefined;
  const comparison = compare && earlier ? earlier : undefined;
  return <div className="student-analysis">
    {!rankingOnly && <div className="grade-tabs analysis-tabs" role="group" aria-label="个人成绩分析视图">
      {[["history", "历史成绩"], ["trend", "个人成绩趋势"], ["radar", "考核雷达图"], ["ranking", "年级排名"]].map(([value, label]) =>
        <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}>{label}</button>)}
    </div>}
    {user.role !== 2 && <div className="filters analysis-student">
      <label>考生<select aria-label="查看学生" value={id ?? ""} onChange={e => { setStudent(e.target.value); setSelection(""); setCompare(false); }}>
        {data.students.map(s => <option key={s.id} value={s.id}>{s.name} · {s.id}</option>)}
      </select></label>
    </div>}
    {loaded?.error ? <p role="alert">{loaded.error}</p> : !id ? <p>暂无可查看的学生。</p> :
      !loaded ? <p role="status">正在读取考核…</p> : !round ? <p>暂无统一考核或具名考试记录。</p> : <>
    {view === "radar" && <section className="panel exam-radar">
      <h2>考核雷达图</h2>
      <div className="filters">
      {round && <label>考核轮次<select aria-label="查看考核轮次" value={String(round.id)} onChange={e => setSelection(e.target.value)}>
        {rounds.map(r => <option key={r.id} value={String(r.id)}>{r.date} · {r.type}{r.legacy ? "（历史记录）" : ""}</option>)}
      </select></label>}
      {earlier && <label><input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)} />对比上次同类考试</label>}
    </div>
      <div key={key + ":" + round.id + ":" + (comparison?.id ?? "")}>
        <h2>{current.name} · {round.type}</h2>
        <p>{round.date} · 已登记 {entries.filter(([course,v]) => v !== null || round.statuses?.[course]).length} / {entries.length} 科</p>
        {round.legacy && <p>历史视图按录入日期和考试名称归集，仅列有具名记录的科目。同科出现多条时标为待核对。</p>}
        {comparison && <p className="compare-caption">对比 · {comparison.date} {comparison.type}{entries.length >= 3 && "（蓝色）"}</p>}
        <div className="radar-layout">
          {entries.length >= 3 && <RadarPlot entries={entries.map(([c, v]) => [c, asPercent(round, c, v)])}
            comparison={comparison && entries.map(([c]) => asPercent(comparison, c, comparison.scores[c] ?? null))} />}
          <dl className="radar-values">{entries.map(([course, score]) => <div key={course}>
            <dt>{course}</dt><dd>{score === null ? round.legacy ? "待核对" : (round.statuses?.[course] ?? "未录入") : `${formatScore(score)} / ${round.maximums?.[course] ?? 100} 分`}</dd>
            {comparison && typeof comparison.scores[course] === "number" && <small>上次 {formatScore(comparison.scores[course])} 分
              {score !== null && (round.maximums?.[course] ?? 100) === (comparison.maximums?.[course] ?? 100) &&
                " · 变化 " + ((score - comparison.scores[course] > 0 ? "+" : "") + Number((score - comparison.scores[course]).toFixed(2)) + " 分")}</small>}
            <span className="score-track">{score !== null && <i style={{ width: asPercent(round, course, score) + "%" }} />}</span>
            {comparison && typeof comparison.scores[course] === "number" &&
              <span className="score-track comparison-track" aria-hidden="true"><i style={{ width: asPercent(comparison, course, comparison.scores[course]) + "%" }} /></span>}
          </div>)}</dl>
        </div>
        <small>{entries.length < 3 ? "分数条按科目满分折算。" : "每圈为满分的 25%，外圈为满分。缺少分数的轴留空。"}</small>
      </div>
      </section>}
    {view === "trend" && <GradeTrend key={id} data={data} user={user} revision={revision} profiles={rounds}
      onExamSelect={value => { setSelection(value); setView("radar"); }} />}
    {view === "ranking" && id && <GradeRanking key={id} studentId={id} revision={revision}
      exams={rounds.filter(item => item.published).map(item => ({ id: String(item.id), title: item.type, date: item.date }))} />}
    {view === "history" && <section className="panel analysis-history">
      <h2>历史考试成绩</h2>
      <ol>{rounds.map(exam => <li key={exam.id} className={exam.id === round.id ? "selected" : undefined}>
        <time dateTime={exam.date}>{exam.date}</time>
        <div>
          <button className="link" aria-pressed={exam.id === round.id} onClick={() => { setSelection(String(exam.id)); setView("radar"); }}>{exam.type}</button>
          <ul>{Object.entries(exam.scores).map(([course, score]) => <li key={course}>
            <span>{course}</span><strong>{score === null ? exam.statuses?.[course] ?? (exam.legacy ? "待核对" : "未录入")
              : `${formatScore(score)} / ${exam.maximums?.[course] ?? 100}`}</strong>
          </li>)}</ul>
        </div>
      </li>)}</ol>
    </section>}
    </>}
  </div>;
}
