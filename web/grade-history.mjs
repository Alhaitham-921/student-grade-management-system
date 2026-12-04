// Audit files are append-only across committed generations. A record's original
// line number stays stable when later entries correct it.
export function gradeHistory(log, current, course) {
  const histories = new Map([...current.keys()].map(id => [id, []]));
  const paired = new Map();
  const lines = log.split("\n");
  for (const [index, line] of lines.entries()) {
    const [time, , action, detail] = line.trimEnd().split("\t");
    if (action === "users-clear" || action === "student-create" || action === "student-delete") {
      for (const id of histories.keys()) {
        if (action === "users-clear" || id === detail) {
          histories.set(id, []);
          paired.delete(id);
        }
      }
      continue;
    }
    if (!["score", "exam-score", "score-correction"].includes(action)) continue;
    const match = /^student=(\d+) course=(.*?) before=(\S+) after=(\S+)(?: round=(\d+))?(?: exam=(.*)| target=(latest|\d+) current=([01]))?$/.exec(detail);
    if (!match) continue;
    const [, id, subject, before, after, roundId, exam, target, isCurrent] = match;
    const records = histories.get(id);
    if (!records || subject !== course || !Number.isFinite(Number(after))) continue;
    const score = Math.fround(Number(after));
    const signature = (before === "NA" ? "--" : before) + "/" + after;
    const previous = paired.get(id);
    paired.delete(id);
    if (action === "score" && signature === previous) continue;
    if (!records.length && Number.isFinite(Number(before))) {
      records.push({ record: 0, time: "首次记录前", score: Math.fround(Number(before)) });
    }
    if (action === "score-correction") {
      const original = target === "latest" ? records.at(-1) : records.find(r => r.record === Number(target));
      if (original) original.score = score;
    } else {
      records.push({ record: index + 1, time, score, exam, roundId: roundId ? Number(roundId) : undefined });
    }
    if ((action === "exam-score" || isCurrent === "1") && before !== after) paired.set(id, signature);
  }
  for (const [id, score] of current) {
    const records = histories.get(id);
    if (!records.length) records.push({ record: 0, time: "当前成绩", score });
  }
  return histories;
}

export function trendPoints(histories, scope) {
  if (scope === "student") return [...histories.values()][0]?.map(r => ({ ...r, count: 1 })) ?? [];
  const changes = new Map();
  for (const [id, records] of histories) {
    for (const record of records) {
      if (!changes.has(record.record)) changes.set(record.record, []);
      changes.get(record.record).push({ ...record, id });
    }
  }
  const scores = new Map();
  return [...changes].sort(([a], [b]) => a - b).map(([, group]) => {
    for (const item of group) scores.set(item.id, item.score);
    const sum = [...scores.values()].reduce((total, value) => total + value, 0);
    return { time: group[0].time, count: scores.size, score: sum / scores.size };
  });
}
