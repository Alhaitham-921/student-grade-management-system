import { icons } from "./navigation";
import type { Snapshot } from "./types";

export function scoreSummary(scores: number[]) {
  const count = scores.length;
  const average = count ? (scores.reduce((sum, value) => sum + value, 0) / count).toFixed(1) : "—";
  const rate = (threshold: number) => count
    ? (100 * scores.filter(value => value >= threshold).length / count).toFixed(1) + "%"
    : "—";
  return { average, pass: rate(60), excellent: rate(90) };
}

export function Metrics({ items, symbols = [] }: { symbols?: string[]; items: { label: string; value: string | number; detail?: string }[] }) {
  return <dl className="metrics">{items.map(({ label, value, detail }, index) =>
    <div key={label}><dt>{label}{symbols[index] && <span className="metric-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[symbols[index]]} /></svg></span>}</dt><dd>{value}</dd>{detail && <dd className="metric-detail">{detail}</dd>}</div>
  )}</dl>;
}

export function ScoreDistribution({ scores }: { scores: number[] }) {
  const bands = [
    { label: "0–59", min: 0, max: 60, tone: "warning" },
    { label: "60–69", min: 60, max: 70, tone: "standard" },
    { label: "70–79", min: 70, max: 80, tone: "standard" },
    { label: "80–89", min: 80, max: 90, tone: "standard" },
    { label: "90–100", min: 90, max: Infinity, tone: "excellent" },
  ].map(band => ({ ...band, count: scores.filter(score => score >= band.min && score < band.max).length }));
  const step = Math.max(1, Math.ceil(Math.max(...bands.map(band => band.count)) / 4));
  return <section className="analytics-card">
    <h2>成绩分布</h2>
    <p className="subtext">每条有效成绩计入对应分段，单位为条</p>
    {scores.length ? <>
      <div className="chart-grid">
        <div className="chart-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map(tick => <span key={tick}>{tick * step}</span>)}</div>
        <div className="chart-bars">{bands.map(band => <div className="chart-band" key={band.label}>
          <div className="chart-column"><div className={"chart-fill " + band.tone} style={{height: 100 * band.count / (4 * step) + "%"}}>
            <strong aria-label={band.count + " 条"}>{band.count}</strong>
          </div></div>
          <span>{band.label}</span>
        </div>)}</div>
      </div>
      <div className="chart-caption"><span>分数区间（分）</span><span className="chart-key warning">不及格</span><span className="chart-key standard">及格</span><span className="chart-key excellent">优秀</span></div>
    </> : <p className="empty">当前范围暂无有效成绩。</p>}
  </section>;
}

export function CourseAverages({ data, classId }: { data: Snapshot; classId?: number }) {
  const grades = data.students.filter(s => classId === undefined || s.classId === classId).flatMap(s => s.grades);
  const courses = [...new Set(grades.map(grade => grade.course))];
  const averages = courses.map(course => {
    const values = grades.filter(grade => grade.course === course).map(grade => grade.score);
    return { course, count: values.length, average: Number(scoreSummary(values).average) };
  }).sort((a, b) => b.average - a.average);
  return <section className="analytics-card">
    <h2>科目平均分</h2>
    <p className="subtext">按当前档案成绩计算，满分 100 分</p>
    {averages.length ? <dl className="course-averages">{averages.map(({ course, count, average }) => <div key={course}>
      <dt>{course} <small>{count} 条</small></dt>
      <dd><meter min={0} max={100} value={average} aria-label={course + "平均分"} /><strong>{average.toFixed(1)}</strong></dd>
    </div>)}</dl> : <p className="empty">暂无可比较的科目成绩。</p>}
  </section>;
}
