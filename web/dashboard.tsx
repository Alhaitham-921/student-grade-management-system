import type { Snapshot } from "./types";

export function scoreSummary(scores: number[]) {
  const count = scores.length;
  const average = count ? (scores.reduce((sum, value) => sum + value, 0) / count).toFixed(1) : "—";
  const rate = (threshold: number) => count
    ? (100 * scores.filter(value => value >= threshold).length / count).toFixed(1) + "%"
    : "—";
  return { average, pass: rate(60), excellent: rate(90) };
}

export function Metrics({ items }: { items: { label: string; value: string | number; detail?: string }[] }) {
  return <dl className="metrics">{items.map(({ label, value, detail }) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd>{detail && <dd className="metric-detail">{detail}</dd>}</div>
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

export function Dashboard({ data, courses, navigate }: { data: Snapshot; courses: string[]; navigate: (page: string) => void }) {
  const grades = data.students.flatMap(student => student.grades);
  const scores = grades.map(grade => grade.score);
  const summary = scoreSummary(scores);
  const exams = [
    ...(data.queryExams ?? []).map(exam => ({ key: exam.id, title: exam.title, date: exam.date, courses: exam.courses, status: exam.published ? "已发布" : "未发布" })),
    ...(data.rounds ?? []).map(exam => ({ key: "round-" + exam.id, title: exam.type, date: exam.date, courses: exam.courses, status: "统一考试" })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const averages = courses.flatMap(course => {
    const values = grades.filter(grade => grade.course === course).map(grade => grade.score);
    return values.length ? [{ course, count: values.length, average: Number(scoreSummary(values).average) }] : [];
  }).sort((a, b) => b.average - a.average);
  const below = scores.filter(score => score < 60).length;
  return <>
    <Metrics items={[
      { label: "学生总人数", value: data.students.length, detail: data.classes.length + " 个班级" },
      { label: "科目数", value: courses.length, detail: data.users.filter(user => user.role === 1).length + " 名教师" },
      { label: "考试场次", value: exams.length, detail: "统一考试与自定义考试" },
      { label: "档案平均分", value: summary.average, detail: scores.length + " 条档案成绩" },
    ]} />
    <div className="dashboard-grid">
      <div className="dashboard-main">
        <ScoreDistribution scores={scores} />
        <section className="analytics-card">
          <h2>科目平均分</h2>
          <p className="subtext">按学生档案成绩计算，满分 100 分</p>
          {averages.length ? <>
            <div className="average-axis" aria-hidden="true"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div>
            <dl className="course-averages">{averages.map(({ course, count, average }) => <div key={course}>
              <dt>{course} <small>{count} 条</small></dt>
              <dd><meter min={0} max={100} value={average} aria-label={course + "平均分"} /><strong>{average.toFixed(1)}</strong></dd>
            </div>)}</dl>
          </> : <p className="empty">暂无可比较的科目成绩。</p>}
        </section>
      </div>
      <div className="dashboard-side">
        <section className="analytics-card">
          <div className="section-heading"><h2>成绩概况</h2><button className="link" onClick={() => navigate("成绩查询")}>查询成绩</button></div>
          <dl className="health-list">
            <div><dt>及格率（≥ 60）</dt><dd>{summary.pass}</dd></div>
            <div><dt>优秀率（≥ 90）</dt><dd>{summary.excellent}</dd></div>
            <div><dt>最高 / 最低分</dt><dd>{scores.length ? Math.max(...scores) + " / " + Math.min(...scores) : "—"}</dd></div>
            <div><dt>不及格成绩</dt><dd className={below ? "fail" : undefined}>{below} 条</dd></div>
          </dl>
        </section>
        <section className="analytics-card">
          <div className="section-heading"><h2>近期考试</h2><button className="link" onClick={() => navigate("考试管理")}>管理考试</button></div>
          {exams.length ? <ul className="exam-list">{exams.slice(0, 5).map(exam => <li key={exam.key}>
            <div><strong>{exam.title}</strong><small>{exam.date} · {exam.courses.length} 科</small></div>
            <span className={"status " + (exam.status === "已发布" ? "pass" : "missing")}>{exam.status}</span>
          </li>)}</ul> : <p className="empty">暂无考试场次。</p>}
        </section>
      </div>
    </div>
  </>;
}
