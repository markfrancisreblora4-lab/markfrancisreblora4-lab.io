export type LetterGrade =
  | 'A+'
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'C-'
  | 'D+'
  | 'D'
  | 'D-'
  | 'F'
  | 'P'
  | 'W';

export interface GradeDefinition {
  grade: LetterGrade;
  points: number | null;
  label: string;
  countsTowardGpa: boolean;
  earnsCredit: boolean;
}

export const US_PLUS_MINUS_SCALE: GradeDefinition[] = [
  { grade: 'A+', points: 4.0, label: 'Exceptional Distinction', countsTowardGpa: true, earnsCredit: true },
  { grade: 'A', points: 4.0, label: 'Excellent', countsTowardGpa: true, earnsCredit: true },
  { grade: 'A-', points: 3.7, label: 'Very Good', countsTowardGpa: true, earnsCredit: true },
  { grade: 'B+', points: 3.3, label: 'Above Average', countsTowardGpa: true, earnsCredit: true },
  { grade: 'B', points: 3.0, label: 'Good', countsTowardGpa: true, earnsCredit: true },
  { grade: 'B-', points: 2.7, label: 'Satisfactory Plus', countsTowardGpa: true, earnsCredit: true },
  { grade: 'C+', points: 2.3, label: 'Satisfactory', countsTowardGpa: true, earnsCredit: true },
  { grade: 'C', points: 2.0, label: 'Acceptable', countsTowardGpa: true, earnsCredit: true },
  { grade: 'C-', points: 1.7, label: 'Below Average', countsTowardGpa: true, earnsCredit: true },
  { grade: 'D+', points: 1.3, label: 'Marginal Pass', countsTowardGpa: true, earnsCredit: true },
  { grade: 'D', points: 1.0, label: 'Minimum Pass', countsTowardGpa: true, earnsCredit: true },
  { grade: 'D-', points: 0.7, label: 'Lowest Passing', countsTowardGpa: true, earnsCredit: true },
  { grade: 'F', points: 0.0, label: 'Failing', countsTowardGpa: true, earnsCredit: false },
  { grade: 'P', points: null, label: 'Pass (Unweighted)', countsTowardGpa: false, earnsCredit: true },
  { grade: 'W', points: null, label: 'Withdrawn', countsTowardGpa: false, earnsCredit: false },
];

export const GRADE_POINTS_MAP: Record<LetterGrade, GradeDefinition> = US_PLUS_MINUS_SCALE.reduce(
  (acc, item) => {
    acc[item.grade] = item;
    return acc;
  },
  {} as Record<LetterGrade, GradeDefinition>
);

export interface CourseEntry {
  id: string;
  code: string;
  title: string;
  credits: number;
  grade: LetterGrade;
  includeInGpa: boolean;
  isRepeated: boolean;
}

export interface AcademicTerm {
  id: string;
  userId: string;
  name: string;
  orderIndex: number;
  courses: CourseEntry[];
  termGpa: number;
  totalCredits: number;
  qualityPoints: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'student' | 'admin';
  status: 'active' | 'suspended';
  targetGpa: number;
  totalCredits: number;
  cumulativeGpa: number;
  termCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdvisorTermTarget {
  termLabel: string;
  plannedCredits: number;
  requiredTermGpa: number;
  projectedCumulativeGpa: number;
  suggestedGradeMix: string;
  rationale: string;
}

export interface AdvisorPlan {
  id: string;
  userId: string;
  targetGpa: number;
  remainingTerms: number;
  creditsPerTerm: number;
  focusNotes: string;
  feasibility: string;
  strategySummary: string;
  termTargets: AdvisorTermTarget[];
  createdAt?: unknown;
}

export interface DatabaseBackup {
  id: string;
  createdByUid: string;
  createdByEmail: string;
  note: string;
  userCount: number;
  termCount: number;
  checksum: string;
  snapshotUsers: Record<string, unknown>[];
  snapshotTerms: Record<string, unknown>[];
  createdAt?: unknown;
}

export function roundGpa(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function roundTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isValidLetterGrade(grade: string): grade is LetterGrade {
  return Object.prototype.hasOwnProperty.call(GRADE_POINTS_MAP, grade);
}

export function calculateCourseQualityPoints(course: CourseEntry): number {
  if (!course.includeInGpa || course.isRepeated) return 0;
  const def = GRADE_POINTS_MAP[course.grade];
  if (!def || !def.countsTowardGpa || def.points === null) return 0;
  const credits = Number.isFinite(course.credits) && course.credits > 0 ? course.credits : 0;
  return roundTwo(credits * def.points);
}

export function calculateTermMetrics(courses: CourseEntry[]): {
  termGpa: number;
  totalCredits: number;
  earnedCredits: number;
  qualityPoints: number;
} {
  let gpaCredits = 0;
  let earnedCredits = 0;
  let qualityPoints = 0;

  for (const course of courses) {
    const credits = Number.isFinite(course.credits) && course.credits > 0 ? Math.min(course.credits, 20) : 0;
    const def = GRADE_POINTS_MAP[course.grade];
    if (!def) continue;

    if (def.earnsCredit && !course.isRepeated) {
      earnedCredits += credits;
    }

    if (course.includeInGpa && !course.isRepeated && def.countsTowardGpa && def.points !== null) {
      gpaCredits += credits;
      qualityPoints += credits * def.points;
    }
  }

  const termGpa = gpaCredits > 0 ? roundGpa(qualityPoints / gpaCredits) : 0;
  return {
    termGpa,
    totalCredits: roundTwo(gpaCredits),
    earnedCredits: roundTwo(earnedCredits),
    qualityPoints: roundTwo(qualityPoints),
  };
}

export interface CumulativeSummary {
  cumulativeGpa: number;
  totalGpaCredits: number;
  totalEarnedCredits: number;
  totalQualityPoints: number;
  standing: string;
  standingTone: 'honors' | 'nominal' | 'warning' | 'neutral';
}

export function calculateCumulativeMetrics(terms: AcademicTerm[]): CumulativeSummary {
  let totalGpaCredits = 0;
  let totalEarnedCredits = 0;
  let totalQualityPoints = 0;

  for (const term of terms) {
    const m = calculateTermMetrics(term.courses || []);
    totalGpaCredits += m.totalCredits;
    totalEarnedCredits += m.earnedCredits;
    totalQualityPoints += m.qualityPoints;
  }

  const cumulativeGpa = totalGpaCredits > 0 ? roundGpa(totalQualityPoints / totalGpaCredits) : 0;

  let standing = 'Ready to Calculate';
  let standingTone: CumulativeSummary['standingTone'] = 'neutral';

  if (totalGpaCredits > 0) {
    if (cumulativeGpa >= 3.85 && totalEarnedCredits >= 12) {
      standing = 'Summa Cum Laude Track';
      standingTone = 'honors';
    } else if (cumulativeGpa >= 3.65) {
      standing = 'Magna Cum Laude Track';
      standingTone = 'honors';
    } else if (cumulativeGpa >= 3.5) {
      standing = "Dean's List Standing";
      standingTone = 'honors';
    } else if (cumulativeGpa >= 2.0) {
      standing = 'Good Academic Standing';
      standingTone = 'nominal';
    } else {
      standing = 'Academic Probation Risk';
      standingTone = 'warning';
    }
  }

  return {
    cumulativeGpa,
    totalGpaCredits: roundTwo(totalGpaCredits),
    totalEarnedCredits: roundTwo(totalEarnedCredits),
    totalQualityPoints: roundTwo(totalQualityPoints),
    standing,
    standingTone,
  };
}

export function calculateRequiredFutureGpa(
  currentGpa: number,
  currentCredits: number,
  targetGpa: number,
  futureCredits: number
): {
  requiredGpa: number;
  status: 'achieved' | 'achievable' | 'stretch' | 'impossible';
  label: string;
} {
  if (futureCredits <= 0) {
    return {
      requiredGpa: 0,
      status: currentGpa >= targetGpa ? 'achieved' : 'impossible',
      label: currentGpa >= targetGpa ? 'Target Already Met' : 'Add Future Credits',
    };
  }

  const currentPoints = currentGpa * currentCredits;
  const totalNeededPoints = targetGpa * (currentCredits + futureCredits);
  const required = roundGpa((totalNeededPoints - currentPoints) / futureCredits);

  if (required <= 0) {
    return { requiredGpa: 0, status: 'achieved', label: 'Target Secured' };
  }
  if (required > 4.0) {
    return { requiredGpa: required, status: 'impossible', label: 'Exceeds 4.00 Ceiling' };
  }
  if (required >= 3.7) {
    return { requiredGpa: required, status: 'stretch', label: 'High-Intensity Target' };
  }
  return { requiredGpa: required, status: 'achievable', label: 'Mathematically Achievable' };
}

export function sanitizeCourseInput(raw: Partial<CourseEntry> | null | undefined, fallbackIndex = 0): CourseEntry {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawId = typeof obj.id === 'string' ? obj.id.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const id = rawId.slice(0, 64) || `course_${Date.now()}_${fallbackIndex}`;
  const code = typeof obj.code === 'string' ? obj.code.trim().slice(0, 24) : '';
  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
  const creditsNum = typeof obj.credits === 'number' ? obj.credits : Number(obj.credits);
  const credits = Number.isFinite(creditsNum) ? Math.max(0, Math.min(20, roundTwo(creditsNum))) : 3;
  const gradeStr = typeof obj.grade === 'string' ? obj.grade.trim() : 'A';
  const grade: LetterGrade = isValidLetterGrade(gradeStr) ? gradeStr : 'A';
  const includeInGpa = typeof obj.includeInGpa === 'boolean' ? obj.includeInGpa : GRADE_POINTS_MAP[grade].countsTowardGpa;
  const isRepeated = typeof obj.isRepeated === 'boolean' ? obj.isRepeated : false;

  return {
    id,
    code,
    title,
    credits,
    grade,
    includeInGpa,
    isRepeated,
  };
}
