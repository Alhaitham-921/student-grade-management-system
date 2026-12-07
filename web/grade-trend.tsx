import { useEffect, useState } from "react";
import type { Result, Snapshot, User } from "./types";

interface Point {
  time: string;
  score: number;
  count: number;
  exam?: string;
}

const formatScore = (score: number) =>
  score.toLocaleString("zh-CN", { maximumFractionDigits: 2 });

export function GradeTrend({ data, user, revision }: { data: Snapshot; user: User; revision: number }) {
  const [scope, setScope] = useState("student");
  const [selection, setSelection] = useState("");
  const [subject, setSubject] = useState("");
  const [result, setResult] = useState<{
    url: string;
    points: Point[];
    error?: string;
  }>();
  const [active, setActive] = useState<number>();
  const classScope = scope === "class";
  const classOptions = new Map(data.classes.map(record => [record.id, record.name]));
  for (const record of data.publishedClasses ?? [])
    if (!classOptions.has(record.id)) classOptions.set(record.id, record.name);
  const options = !classScope
    ? data.students.map((student) => ({ id: student.id, label: student.name + " · " + student.id }))
    : [...classOptions].map(([id, label]) => ({ id: String(id), label }));
  const id = options.find((item) => item.id === selection)?.id ?? options[0]?.id;
  const students = data.students.filter((student) =>
    scope === "student" ? student.id === id : String(student.classId) === id,
  );
  const courses = user.role === 1 ? [user.course] : [
    ...new Set([
      ...(classScope ? data.publishedClasses?.find(record => String(record.id) === id)?.courses ?? [] : []),
      ...students.flatMap((student) => student.grades.map((grade) => grade.course)),
    ]),
  ];
  const course = courses.includes(subject) ? subject : courses[0];
  const url = id && course
    ? "/api/grade-trend?" + new URLSearchParams({ scope, id, course })
    : "";
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setActive(undefined);
    setResult(undefined);
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const result: Result<Point[]> = await response.json();
        if (!response.ok || result.error) throw Error(result.error ?? "无法读取成绩曲线");
        setResult({ url, points: result.data });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResult({ url, points: [], error: error.message });
      });
    return () => controller.abort();
  }, [url, revision]);
  const displayed = result?.url === url ? result : undefined;
  const points = displayed?.points ?? [];
  const point = points[active ?? points.length - 1];
  const showChart = !!point && (!classScope || points.length > 1);
  const x = (index: number) => points.length === 1 ? 322 : 44 + 556 * index / (points.length - 1);
  const y = (score: number) => 214 - score * 1.96;
  return (
    <section className="panel grade-trend">
      <div className="filters">
        {user.role !== 2 && (
          <>
            <label>范围<select value={scope} onChange={(event) => {
              setScope(event.target.value);
              setSelection("");
            }}>
              <option value="student">个人成绩</option>
              <option value="class">班级平均分</option>
            </select></label>
            <label>{scope === "student" ? "学生" : "班级"}
              <select value={id ?? ""} onChange={(event) => setSelection(event.target.value)}>
                {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          </>
        )}
        <label>科目<select value={course ?? ""} onChange={(event) => setSubject(event.target.value)}>
          {courses.map((item) => <option key={item}>{item}</option>)}
        </select></label>
      </div>
      {classScope && <p>按考试日期显示已发布考试的班级均分，每场考试使用当时的班级名单和实际参评分数。{user.role === 1 && "仅统计你有权查看的学生。"}</p>}
      {displayed?.error && <p role="alert">{displayed.error}</p>}
      {url && !displayed && <p role="status">正在加载成绩记录…</p>}
      {(!url || (displayed && !displayed.error && !points.length)) && <p>{classScope ? "暂无可统计的已发布考试。" : "暂无该科目的成绩记录。"}</p>}
      {classScope && point && points.length === 1 && <>
        <p><strong>{point.exam}</strong> · {point.time}</p>
        <p>平均分 <strong>{formatScore(point.score)} 分</strong> · {point.count} 人参评</p>
        <p>目前只有一场可统计的考试，至少两场才会显示趋势。</p>
      </>}
      {showChart && (
        <>
          <svg key={url} viewBox="0 0 640 245" role="img" aria-label={classScope ? `${course}班级平均分，按考试日期显示` : `${course}成绩曲线，按录入顺序显示`}>
            {[0, 25, 50, 75, 100].map((tick) => (
              <g key={tick}>
                <line x1="44" x2="600" y1={y(tick)} y2={y(tick)} className="trend-grid" />
                <text x="36" y={y(tick)} textAnchor="end" dominantBaseline="middle">{tick}</text>
              </g>
            ))}
            {points.length > 1 && <polyline pathLength="1" points={points.map((item, index) => `${x(index)},${y(item.score)}`).join(" ")} />}
            {points.map((item, index) => (
              <circle key={index} cx={x(index)} cy={y(item.score)} r={item === point ? 6 : 3}
                onPointerEnter={() => setActive(index)}>
                <title>{item.exam && item.exam + " · "}{item.time} · {formatScore(item.score)} 分</title>
              </circle>
            ))}
            <text x="600" y="240" textAnchor="end">{classScope ? "考试日期 →" : "成绩记录顺序 →"}</text>
          </svg>
          <label className="trend-record">
            {classScope ? "查看考试" : "查看记录"}
            <select value={active ?? points.length - 1} onChange={(event) => setActive(Number(event.target.value))}>
              {points.map((item, index) => <option key={index} value={index}>{index + 1}. {item.exam && `${item.exam} · `}{item.time}</option>)}
            </select>
          </label>
          <p aria-live="polite"><strong>{formatScore(point.score)} 分</strong>
            {classScope && ` · ${point.count} 人参评`}
          </p>
          {points.length === 1 && <p>目前只有一条记录。后续成绩变化会连成曲线。</p>}
        </>
      )}
    </section>
  );
}
