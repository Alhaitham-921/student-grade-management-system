export type AssessmentValue = number | "缺考" | "缓考" | null;
export interface GradeComponents { usual: number; final: number }
export interface GradeRule { maximum: number; usualMax?: number; finalMax?: number; weights?: GradeComponents }
export interface GradeDetails { value: AssessmentValue; components?: GradeComponents; rule: GradeRule }
export interface Assessment {
  id: string; title: string; date: string; category: string; term: string;
  courses: string[]; classes: { id: number; name: string }[]; published: boolean; owner: string;
}
export interface Review { reason: string; time: string; response?: string; reviewer?: string }
export interface AssessmentRow extends GradeDetails {
  student: string; name: string; classId: number; course: string;
  writable: boolean; review?: Review;
}
export interface AssessmentGroup { classId: number; course: string; total: number; done: number; submitted: boolean }
export interface AssessmentSummary { id: string; title: string; date: string; classId: number; course: string; count: number; average: number; maximum: number }
export interface AssessmentDetail { rows: AssessmentRow[]; groups: AssessmentGroup[]; summaries: AssessmentSummary[]; canSetRule: boolean }
export interface AssessmentIndex { exams: Assessment[]; categories: string[] }
export type QueryExam = Pick<Assessment, "id" | "title" | "date" | "courses" | "classes" | "published">;
export interface ScopedGrades {
  className?: string;
  rankedCount?: number;
  rows: (GradeDetails & { id: string; name: string; classId: number; rank?: number | null })[];
}
export interface GradingExam extends Pick<Assessment, "id" | "title" | "date" | "category" | "classes" | "published"> {
  rule: GradeRule;
  canSetRule: boolean;
  rows: Record<string, GradeDetails & { classId: number; locked: boolean }>;
}
export interface ImportRow { id: string; name: string; raw: string; line: number; original: AssessmentValue; error: string }
export const assessmentValue = (value: AssessmentValue) =>
  typeof value === "number" ? Number(value.toFixed(2)) + " 分" : value ?? "未录入";
