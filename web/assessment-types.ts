export type AssessmentValue = number | "缺考" | "缓考" | null;
export interface Assessment {
  id: string; title: string; date: string; category: string; term: string;
  courses: string[]; classes: { id: number; name: string }[]; published: boolean; owner: string;
}
export interface Review { reason: string; time: string; response?: string; reviewer?: string }
export interface AssessmentRow {
  student: string; name: string; classId: number; course: string; value: AssessmentValue;
  writable: boolean; review?: Review;
}
export interface AssessmentGroup { classId: number; course: string; total: number; done: number; submitted: boolean }
export interface AssessmentSummary { id: string; title: string; date: string; classId: number; course: string; count: number; average: number }
export interface AssessmentDetail { rows: AssessmentRow[]; groups: AssessmentGroup[]; summaries: AssessmentSummary[] }
export interface AssessmentIndex { exams: Assessment[]; categories: string[] }
export type QueryExam = Pick<Assessment, "id" | "title" | "date" | "courses" | "classes" | "published">;
export interface ScopedGrades {
  className?: string;
  rankedCount?: number;
  rows: { id: string; name: string; classId: number; value: AssessmentValue; rank?: number | null }[];
}
export interface GradingExam extends Pick<Assessment, "id" | "title" | "date" | "category" | "classes" | "published"> {
  rows: Record<string, { classId: number; value: AssessmentValue; locked: boolean }>;
}
export interface ImportRow { id: string; name: string; raw: string; line: number; original: AssessmentValue; error: string }
export const assessmentValue = (value: AssessmentValue) =>
  typeof value === "number" ? Number(value.toFixed(2)) + " 分" : value ?? "未录入";
