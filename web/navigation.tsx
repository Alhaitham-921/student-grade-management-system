export const icons: Record<string, string> = {
  "待办": "M9 11l2 2 4-4 M5 4h14v16H5z M9 17h6",
  "通知": "M18 8a6 6 0 0 0-12 0c0 6-3 6-3 8h18c0-2-3-2-3-8 M10 20a2 2 0 0 0 4 0",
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
export const homePages = ["工作台", "工作台", "个人首页"] as const;
export const roleNavigation = [
  [{ pages: ["工作台"] },
   { label: "教学业务", pages: ["考试管理", "成绩查询", "学生成绩档案"] },
   { label: "基础资料", pages: ["学生管理", "教师管理", "班级管理"] },
   { label: "系统设置", pages: ["系统管理", "账号设置"] }],
  [{ pages: ["工作台"] },
   { label: "教学任务", pages: ["成绩管理", "考试任务", "成绩复核"] },
   { label: "教学分析", pages: ["成绩分析", "授权学生"] },
   { label: "个人设置", pages: ["账号设置"] }],
  [{ pages: ["个人首页"] },
   { label: "学习成绩", pages: ["我的成绩", "成绩分析", "成绩复核"] },
   { label: "个人设置", pages: ["账号设置"] }],
];

export function Navigation({ role, active, locked, navigate }: {
  role: 0 | 1 | 2; active: string; locked: boolean; navigate: (page: string) => void;
}) {
  return <nav aria-label="主导航">{roleNavigation[role].map(group =>
    <div className="nav-group" key={group.label ?? group.pages[0]}>
      {group.label && <span>{group.label}</span>}
      {group.pages.map(page => <button key={page} className={active === page ? "active" : undefined}
        aria-current={active === page ? "page" : undefined} disabled={locked && page !== "账号设置"} onClick={() => navigate(page)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[page] ??
          (page === homePages[role] ? icons["系统首页"] : page.startsWith("考试") ? icons["考试"] : icons["成绩"])} /></svg>{page}
      </button>)}
    </div>
  )}</nav>;
}
