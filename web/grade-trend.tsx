import { useEffect, useState } from "react";
import type { ExamProfile, Result, Snapshot, User } from "./types";

interface Point {
  time: string;
  score: number;
  maximum?: number;
  count: number;
  expected?: number;
  exam: string;
  category: string;
  id?: string;
}

const formatScore = (score: number) =>
  score.toLocaleString("zh-CN", { maximumFractionDigits: 2 });

export function GradeTrend({ data, user, revision, profiles, onExamSelect }: {
  data: Snapshot; user: User; revision: number; profiles?: ExamProfile[]; onExamSelect?: (id: string) => void;
}) {
  const scope = profiles ? "student" : "class";
  const [selection, setSelection] = useState("");
  const [subject, setSubject] = useState("");
  const [result, setResult] = useState<{
    url: string;
    points: Point[];
    error?: string;
  }>();
  const [category, setCategory] = useState("");
  const [active, setActive] = useState<number>();
  const [focusedExam, setFocusedExam] = useState("");
  const classScope = scope === "class";
  const classOptions = new Map(data.classes.map(record => [record.id, record.name]));
  for (const record of data.publishedClasses ?? [])
    if (!classOptions.has(record.id)) classOptions.set(record.id, record.name);
  const options = [...classOptions].map(([id, label]) => ({ id: String(id), label }));
  const id = options.find((item) => item.id === selection)?.id ?? options[0]?.id;
  const students = data.students.filter(student => String(student.classId) === id);
  const courses = profiles ? [...new Set(profiles.flatMap(exam => Object.keys(exam.scores)))]
    : user.role === 1 ? [user.course] : [
    ...new Set([
      ...(classScope ? data.publishedClasses?.find(record => String(record.id) === id)?.courses ?? [] : []),
      ...(data.queryExams ?? []).filter(exam => !classScope || exam.classes.some(record => String(record.id) === id))
        .flatMap(exam => exam.courses),
      ...(data.rankingRounds ?? data.rounds ?? []).flatMap(round => round.courses),
      ...students.flatMap((student) => student.grades.map((grade) => grade.course)),
    ]),
  ];
  const course = courses.includes(subject) ? subject : classScope ? courses[0] : "";
  const totalMode = !classScope && !course;
  const url = !profiles && id && course
    ? "/api/grade-trend?" + new URLSearchParams({ scope, id, course, series: "exams" })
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
  const exams: Point[] = profiles ? profiles.flatMap(exam => {
    const common = { id: String(exam.id), time: exam.date, exam: exam.type, category: exam.category ?? "" };
    if (!totalMode) {
      const score = exam.scores[course ?? ""];
      return typeof score === "number" ? [{ ...common, score, maximum: exam.maximums?.[course ?? ""], count: 1 }] : [];
    }
    if (exam.legacy) return [];
    const entries = Object.entries(exam.scores);
    const scores = entries.flatMap(([, score]) => typeof score === "number" ? [score] : []);
    if (!scores.length) return [];
    return [{
      ...common, score: scores.reduce((sum, score) => sum + score, 0),
      maximum: entries.reduce((sum, [name]) => sum + (exam.maximums?.[name] ?? 100), 0),
      count: scores.length, expected: entries.length,
    }];
  }).sort((a, b) => a.time.localeCompare(b.time)) : displayed?.points ?? [];
  const categories = [...new Set(exams.map(exam => exam.category))].filter(Boolean);
  const selectedCategory = categories.includes(category) ? category : "";
  const points = selectedCategory ? exams.filter(exam => exam.category === selectedCategory) : exams;
  const selectedExam = points.find(item => item.id === focusedExam);
  const point = (classScope ? points[active ?? points.length - 1] : selectedExam ?? points[active ?? points.length - 1]);
  const label = totalMode ? "考试总分" : course;
  const showChart = !!point;
  const start = Date.parse(points[0]?.time ?? ""), end = Date.parse(points.at(-1)?.time ?? "");
  const x = (index: number) => start === end ? 322 : 44 + 556 * (Date.parse(points[index].time) - start) / (end - start);
  const axisMaximum = totalMode ? Math.max(1, ...points.map(item => item.maximum ?? 100)) : 100;
  const y = (score: number) => 214 - (score / axisMaximum) * 196;
  const pointY = (item: Point) => y(totalMode ? item.score : item.score / (item.maximum ?? 100) * 100);
  return (
    <section className="panel grade-trend">
      <h2>{classScope ? "班级平均分趋势" : "个人成绩趋势"}</h2>
      <div className="filters">
        {classScope && (
            <label>班级
              <select value={id ?? ""} onChange={(event) => setSelection(event.target.value)}>
                {options.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
        )}
        <label>科目<select aria-label="科目" value={course ?? ""} onChange={(event) => { setSubject(event.target.value); setFocusedExam(""); setActive(undefined); }}>
          {!classScope && <option value="">考试总分</option>}
          {courses.map((item) => <option key={item}>{item}</option>)}
        </select></label>
        <label>考试类别<select value={selectedCategory} onChange={event => {
          setCategory(event.target.value);
          setFocusedExam("");
          setActive(undefined);
        }}>
          <option value="">{classScope ? "全部考试" : "全部类别"}</option>
          {categories.map(item => <option key={item}>{item}</option>)}
        </select></label>
        {!classScope && <label className="exam-select">考试场次
          <select aria-label="考试场次" value={selectedExam?.id ?? ""} onChange={event => {
            setFocusedExam(event.target.value);
            setActive(undefined);
          }}>
            <option value="">全部考试</option>
            {points.map(item => <option key={item.id} value={item.id}>{item.exam} · {item.time}</option>)}
          </select>
        </label>}
      </div>
      {classScope && <p>已发布考核按考试名单统计，独立考试按当前班级成员统计。{user.role === 1 && "仅统计你有权查看的学生。"}</p>}
      {totalMode && <p className="subtext">总分为同一场考试已出分科目的合计。未出齐的场次会标注出分科数。</p>}
      {displayed?.error && <p role="alert">{displayed.error}</p>}
      {url && !displayed && <p role="status">正在加载成绩记录…</p>}
      {!points.length && (profiles || !url || (displayed && !displayed.error)) && <p>{classScope ? "暂无可统计的考试成绩。" : totalMode ? "暂无可汇总的考试总分。" : "暂无该科目的考试成绩。"}</p>}
      {showChart && (
        <>
          <svg key={url} viewBox="0 0 640 245" role="img" aria-label={classScope ? `${course}班级平均分，按考试日期显示` : `${label}成绩曲线，按考试日期显示`}>
            {totalMode && <text x="44" y="11">总分（分）</text>}
            {[0, 0.25, 0.5, 0.75, 1].map(fraction => fraction * axisMaximum).map((tick) => (
              <g key={tick}>
                <line x1="44" x2="600" y1={y(tick)} y2={y(tick)} className="trend-grid" />
                <text x="36" y={y(tick)} textAnchor="end" dominantBaseline="middle">{formatScore(tick)}</text>
              </g>
            ))}
            {points.length > 1 && <polyline pathLength="1" points={points.map((item, index) => `${x(index)},${pointY(item)}`).join(" ")} />}
            {points.map((item, index) => (
              <circle key={index} cx={x(index)} cy={pointY(item)} r={item === point ? 6 : 3}
                onPointerEnter={() => setActive(index)}>
                <title>{item.exam && item.exam + " · "}{item.time} · {formatScore(item.score)} 分</title>
              </circle>
            ))}
            <text x="600" y="240" textAnchor="end">考试日期 →</text>
          </svg>
          {classScope && <label className="trend-record">
            查看考试
            <select value={active ?? points.length - 1} onChange={(event) => {
              const index = Number(event.target.value);
              setActive(index);
              const examId = points[index].id;
              if (examId) onExamSelect?.(examId);
            }}>
              {points.map((item, index) => <option key={index} value={index}>{index + 1}. {item.exam && `${item.exam} · `}{item.time}</option>)}
            </select>
          </label>}
          <p aria-live="polite"><strong>{formatScore(point.score)} / {point.maximum ?? 100} 分</strong>
            {classScope ? ` · ${point.count} 人参评` : ` · ${point.exam}`}
            {totalMode && ` · 已出分 ${point.count} / ${point.expected} 科`}
          </p>
          {!totalMode && points.some(item => item.maximum && item.maximum !== 100) && <small>曲线按各场满分折算为百分制。</small>}
          {!classScope && selectedExam?.id && onExamSelect && <button className="link"
            onClick={() => onExamSelect(selectedExam.id!)}>查看该场各科成绩</button>}
          {totalMode && <div className="table"><table>
            <thead><tr><th>考试</th><th>日期</th><th>实得总分 / 满分</th><th>已出分科数</th></tr></thead>
            <tbody>{(selectedExam ? [selectedExam] : [...points].reverse()).map(item => <tr key={item.id}>
              <td>{item.exam}</td><td>{item.time}</td>
              <td>{formatScore(item.score)} / {formatScore(item.maximum ?? 100)}</td>
              <td>{item.count} / {item.expected}</td>
            </tr>)}</tbody>
          </table></div>}
          {points.length === 1 && <p>当前仅有一场考试有分数。</p>}
        </>
      )}
    </section>
  );
}
