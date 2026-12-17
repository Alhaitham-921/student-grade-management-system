import type { GradeComponents, GradingExam, QueryExam } from "./assessment-types";

export type Role = 0 | 1 | 2;
export interface User {
  username: string;
  name: string;
  role: Role;
  course: string;
  mustChangePassword: boolean;
}
export interface Grade {
  course: string;
  score: number;
}
export interface ExamProfile {
  id: string | number;
  date: string;
  type: string;
  scores: Record<string, number | null>;
  legacy?: boolean;
  published?: boolean;
  category?: string;
  term?: string;
  statuses?: Record<string, string>;
  maximums?: Record<string, number>;
  components?: Record<string, GradeComponents>;
}
export interface ExamRound { id: number; date: string; type: string; courses: string[] }
export interface Student {
  roundScores?: Record<number, number>;
  id: string;
  name: string;
  classId: number;
  teachers: string[];
  grades: Grade[];
}
export interface ClassRecord {
  id: number;
  name: string;
  inactive: boolean;
}
export interface Snapshot {
  gradingExams?: GradingExam[];
  queryExams?: QueryExam[];
  rankingRounds?: ExamRound[];
  publishedClasses?: { id: number; name: string; courses: string[] }[];
  rounds?: ExamRound[];
  students: Student[];
  classes: ClassRecord[];
  users: User[];
  classRanking?: Pick<Student, "id" | "name" | "grades">[];
}
export interface Result<T> {
  portableDemo?: boolean;
  data: T;
  revision: number;
  error?: string;
  csrf?: string;
}
