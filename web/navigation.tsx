const icons: Record<string, string> = {
  "系统首页": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "学生管理": "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M20 21v-2a4 4 0 0 0-2-3.46 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  "教师管理": "M2 4h20v13H2z M8 21h8 M12 17v4 M6 8h5 M6 12h9",
  "班级管理": "M3 6h18v15H3z M8 6V3h8v3 M8 11h2 M14 11h2 M8 16h2 M14 16h2",
  "成绩": "M4 3h16v18H4z M8 16v-3 M12 16V8 M16 16v-5",
  "考试": "M5 5h14v16H5z M9 3h6v4H9z M9 12h6 M9 16h6",
  "考生成绩分析": "M4 4v16h16 M7 15l4-5 4 3 5-7",
  "授权学生": "M12 2 4 5v6c0 5 4 8 8 11 4-3 8-6 8-11V5Z M8 12l3 3 5-6",
  "系统管理": "M3 5h18 M3 12h18 M3 19h18 M8 3v4 M16 10v4 M10 17v4",
  "账号设置": "M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
};
const groups = [
  { label: "概览", pages: ["系统首页"] },
  { label: "教学业务", pages: ["成绩查询", "成绩管理", "我的成绩", "考生成绩分析", "考试管理", "考试成绩", "授权学生"] },
  { label: "基础档案", pages: ["学生管理", "教师管理", "班级管理"] },
  { label: "设置", pages: ["系统管理", "账号设置"] },
];

export function Navigation({ pages, active, locked, navigate }: {
  pages: string[]; active: string; locked: boolean; navigate: (page: string) => void;
}) {
  return <nav aria-label="主导航">{groups.map(group => {
    const links = group.pages.filter(page => pages.includes(page));
    return links.length ? <div className="nav-group" key={group.label}>
      <span>{group.label}</span>
      {links.map(page => <button key={page} className={active === page ? "active" : undefined}
        aria-current={active === page ? "page" : undefined} disabled={locked && page !== "账号设置"} onClick={() => navigate(page)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[page] ?? icons[page.startsWith("考试") ? "考试" : "成绩"]} /></svg>{page}
      </button>)}
    </div> : null;
  })}</nav>;
}
