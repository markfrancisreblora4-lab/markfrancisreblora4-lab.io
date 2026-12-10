import React, { useMemo, useState } from 'react';
import { Plus, Trash2, BookOpen, RotateCcw, Check, ChevronDown, ChevronUp } from 'lucide-react';
import {
  US_PLUS_MINUS_SCALE,
  calculateCourseQualityPoints,
  calculateCumulativeMetrics,
  calculateRequiredFutureGpa,
  calculateTermMetrics,
  type AcademicTerm,
  type CourseEntry,
  type LetterGrade,
} from '../shared/gpa';

interface GpaLedgerViewProps {
  terms: AcademicTerm[];
  activeTermId: string;
  targetGpa: number;
  isSignedIn: boolean;
  isSyncing: boolean;
  onSelectTerm: (termId: string) => void;
  onAddTerm: (name: string) => void;
  onRenameTerm: (termId: string, name: string) => void;
  onDeleteTerm: (termId: string) => void;
  onUpdateTermCourses: (termId: string, courses: CourseEntry[]) => void;
  onUpdateTargetGpa: (target: number) => void;
  onSignInPrompt: () => void;
}

export const GpaLedgerView: React.FC<GpaLedgerViewProps> = ({
  terms,
  activeTermId,
  targetGpa,
  isSignedIn,
  isSyncing,
  onSelectTerm,
  onAddTerm,
  onRenameTerm,
  onDeleteTerm,
  onUpdateTermCourses,
  onUpdateTargetGpa,
  onSignInPrompt,
}) => {
  const [newTermName, setNewTermName] = useState('');
  const [isAddingTerm, setIsAddingTerm] = useState(false);
  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [editingTermName, setEditingTermName] = useState('');
  const [showScaleTable, setShowScaleTable] = useState(false);

  const activeTerm = useMemo(
    () => terms.find((t) => t.id === activeTermId) || terms[0],
    [terms, activeTermId]
  );

  const cumulative = useMemo(() => calculateCumulativeMetrics(terms), [terms]);
  const activeMetrics = useMemo(
    () => calculateTermMetrics(activeTerm?.courses || []),
    [activeTerm]
  );

  const nextTermProjection = useMemo(() => {
    return calculateRequiredFutureGpa(
      cumulative.cumulativeGpa,
      cumulative.totalGpaCredits,
      targetGpa,
      15
    );
  }, [cumulative, targetGpa]);

  const handleAddCourse = () => {
    if (!activeTerm) return;
    if (activeTerm.courses.length >= 20) return;
    const nextCourse: CourseEntry = {
      id: `crs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: '',
      title: '',
      credits: 3,
      grade: 'A',
      includeInGpa: true,
      isRepeated: false,
    };
    onUpdateTermCourses(activeTerm.id, [...activeTerm.courses, nextCourse]);
  };

  const handleCourseChange = (courseId: string, patch: Partial<CourseEntry>) => {
    if (!activeTerm) return;
    const updated = activeTerm.courses.map((c) => {
      if (c.id !== courseId) return c;
      const merged = { ...c, ...patch };
      if (patch.grade) {
        const isWeighted = patch.grade !== 'P' && patch.grade !== 'W';
        merged.includeInGpa = isWeighted;
      }
      return merged;
    });
    onUpdateTermCourses(activeTerm.id, updated);
  };

  const handleDeleteCourse = (courseId: string) => {
    if (!activeTerm) return;
    onUpdateTermCourses(
      activeTerm.id,
      activeTerm.courses.filter((c) => c.id !== courseId)
    );
  };

  const handleLoadSampleCourses = () => {
    if (!activeTerm) return;
    const samples: CourseEntry[] = [
      { id: `crs_${Date.now()}_1`, code: 'CS 201', title: 'Data Structures & Algorithms', credits: 4, grade: 'A', includeInGpa: true, isRepeated: false },
      { id: `crs_${Date.now()}_2`, code: 'MATH 240', title: 'Multivariable Calculus', credits: 4, grade: 'A-', includeInGpa: true, isRepeated: false },
      { id: `crs_${Date.now()}_3`, code: 'ECON 102', title: 'Macroeconomic Principles', credits: 3, grade: 'B+', includeInGpa: true, isRepeated: false },
      { id: `crs_${Date.now()}_4`, code: 'WRIT 150', title: 'Academic Rhetoric & Seminar', credits: 3, grade: 'A', includeInGpa: true, isRepeated: false },
    ];
    onUpdateTermCourses(activeTerm.id, samples);
  };

  const handleCreateTermSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTermName.trim();
    if (!trimmed) return;
    onAddTerm(trimmed);
    setNewTermName('');
    setIsAddingTerm(false);
  };

  const standingColorClass =
    cumulative.standingTone === 'honors'
      ? 'text-[#56D364]'
      : cumulative.standingTone === 'warning'
      ? 'text-[#F85149]'
      : 'text-[#58A6FF]';

  return (
    <div className="space-y-6">
      {/* Top Matrix Summary */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-white/10">
          <div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#8B949E] mb-2">
              <span>US 4.0 Plus/Minus Scale</span>
              <span aria-hidden="true">·</span>
              <span className={`font-bold ${standingColorClass}`}>{cumulative.standing}</span>
              <span aria-hidden="true">·</span>
              <span>{isSignedIn ? (isSyncing ? 'Syncing to Cloud' : 'Saved to Account') : 'Guest Ledger'}</span>
            </div>
            <h1 className="font-editorial text-3xl md:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              Academic GPA Ledger
            </h1>
          </div>

          {!isSignedIn && (
            <div className="flex items-center gap-4 text-sm">
              <span className="text-[#8B949E] hidden sm:inline">Sign in to save your multi-year academic history</span>
              <button
                type="button"
                onClick={onSignInPrompt}
                className="px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] shadow-[0_0_14px_rgba(46,160,67,0.15)] transition-colors whitespace-nowrap shrink-0"
              >
                Save History with Google
              </button>
            </div>
          )}
        </div>

        {/* 4-Column Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pt-6">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E] mb-1">Cumulative GPA</p>
            <p className="font-mono text-3xl md:text-4xl font-bold text-white tabular-nums">
              {cumulative.cumulativeGpa.toFixed(3)}
            </p>
            <p className="font-mono text-xs text-[#8B949E] mt-1 tabular-nums">Out of 4.000</p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E] mb-1">Active Term GPA</p>
            <p className="font-mono text-3xl md:text-4xl font-bold text-[#56D364] tabular-nums">
              {activeMetrics.termGpa.toFixed(3)}
            </p>
            <p className="font-mono text-xs text-[#8B949E] mt-1 truncate">{activeTerm?.name || 'No Term'}</p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E] mb-1">Credits Earned / GPA</p>
            <p className="font-mono text-3xl md:text-4xl font-bold text-white tabular-nums">
              {cumulative.totalEarnedCredits.toFixed(1)}
            </p>
            <p className="font-mono text-xs text-[#8B949E] mt-1 tabular-nums">
              {cumulative.totalGpaCredits.toFixed(1)} GPA-weighted credits
            </p>
          </div>
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E] mb-1">Total Quality Points</p>
            <p className="font-mono text-3xl md:text-4xl font-bold text-[#58A6FF] tabular-nums">
              {cumulative.totalQualityPoints.toFixed(2)}
            </p>
            <p className="font-mono text-xs text-[#8B949E] mt-1 tabular-nums">
              Across {terms.length} {terms.length === 1 ? 'semester' : 'semesters'}
            </p>
          </div>
        </div>
      </section>

      {/* Term Tabs & Course Editor */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg overflow-hidden">
        {/* Term Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 border-b border-white/10 bg-[#11151C]">
          <div className="flex flex-wrap items-center gap-1.5">
            {terms.map((term) => {
              const isActive = term.id === activeTerm?.id;
              return (
                <div key={term.id} className="flex items-center">
                  {editingTermId === term.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (editingTermName.trim()) {
                          onRenameTerm(term.id, editingTermName.trim());
                        }
                        setEditingTermId(null);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="text"
                        value={editingTermName}
                        onChange={(e) => setEditingTermName(e.target.value)}
                        maxLength={80}
                        autoFocus
                        onBlur={() => {
                          if (editingTermName.trim()) {
                            onRenameTerm(term.id, editingTermName.trim());
                          }
                          setEditingTermId(null);
                        }}
                        className="px-2.5 py-1 font-mono text-xs bg-[#0B0E14] text-white border border-white/20 rounded focus:outline-none focus:border-[#56D364] w-36"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectTerm(term.id)}
                      onDoubleClick={() => {
                        setEditingTermId(term.id);
                        setEditingTermName(term.name);
                      }}
                      title="Click to select, double-click to rename"
                      className={`font-mono px-3 py-1.5 text-xs rounded border transition-colors whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#21262D] text-white border-white/15 font-bold'
                          : 'text-[#8B949E] border-transparent hover:text-white hover:bg-[#21262D]/50'
                      }`}
                    >
                      {term.name}
                    </button>
                  )}
                </div>
              );
            })}

            {isAddingTerm ? (
              <form onSubmit={handleCreateTermSubmit} className="flex items-center gap-1.5 ml-1">
                <input
                  type="text"
                  value={newTermName}
                  onChange={(e) => setNewTermName(e.target.value)}
                  placeholder="e.g. Spring 2027"
                  maxLength={80}
                  autoFocus
                  className="px-2.5 py-1 font-mono text-xs bg-[#0B0E14] text-white border border-white/20 rounded focus:outline-none focus:border-[#56D364] w-36"
                />
                <button
                  type="submit"
                  className="p-1.5 bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] transition-colors"
                  aria-label="Confirm new term"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingTerm(true)}
                className="inline-flex items-center gap-1 font-mono px-2.5 py-1.5 text-xs text-[#56D364] hover:text-white hover:bg-[#21262D]/60 rounded transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                New Term
              </button>
            )}
          </div>

          <div className="flex items-center gap-4">
            {activeTerm && (
              <button
                type="button"
                onClick={() => {
                  setEditingTermId(activeTerm.id);
                  setEditingTermName(activeTerm.name);
                }}
                className="font-mono text-xs text-[#8B949E] hover:text-white underline-offset-4 hover:underline whitespace-nowrap"
              >
                Rename Term
              </button>
            )}
            {terms.length > 1 && activeTerm && (
              <button
                type="button"
                onClick={() => onDeleteTerm(activeTerm.id)}
                className="font-mono text-xs text-[#F85149] hover:text-[#ff7b72] underline-offset-4 hover:underline whitespace-nowrap"
              >
                Delete Term
              </button>
            )}
          </div>
        </div>

        {/* Courses Ledger Table */}
        {activeTerm && activeTerm.courses.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-[#8B949E] bg-[#0D1117]/60">
                  <th className="py-3 pl-6 pr-3 w-32">Code</th>
                  <th className="py-3 px-3 min-w-[200px]">Course Title</th>
                  <th className="py-3 px-3 w-28 text-right">Credits</th>
                  <th className="py-3 px-3 w-44">Grade</th>
                  <th className="py-3 px-3 w-28 text-right">Quality Pts</th>
                  <th className="py-3 px-3 w-32 text-center">Options</th>
                  <th className="py-3 pl-3 pr-6 w-14 text-right">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-sm">
                {activeTerm.courses.map((course) => {
                  const qp = calculateCourseQualityPoints(course);
                  return (
                    <tr key={course.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-2.5 pl-6 pr-3">
                        <input
                          type="text"
                          value={course.code}
                          onChange={(e) => handleCourseChange(course.id, { code: e.target.value })}
                          placeholder="CS 101"
                          maxLength={24}
                          aria-label="Course code"
                          className="w-full px-2.5 py-1.5 text-xs font-mono text-[#58A6FF] bg-transparent border border-transparent hover:border-white/15 focus:border-[#56D364] focus:bg-[#0B0E14] rounded focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          value={course.title}
                          onChange={(e) => handleCourseChange(course.id, { title: e.target.value })}
                          placeholder="Course name (optional)"
                          maxLength={80}
                          aria-label="Course title"
                          className="w-full px-2.5 py-1.5 text-sm text-[#F0F6FC] bg-transparent border border-transparent hover:border-white/15 focus:border-[#56D364] focus:bg-[#0B0E14] rounded focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          step={0.5}
                          value={course.credits}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            handleCourseChange(course.id, {
                              credits: Number.isFinite(val) ? Math.max(0, Math.min(20, val)) : 0,
                            });
                          }}
                          aria-label="Credit hours"
                          className="w-full px-2.5 py-1.5 text-sm font-mono text-right tabular-nums text-white bg-[#0B0E14] border border-white/10 focus:border-[#56D364] rounded focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={course.grade}
                          onChange={(e) =>
                            handleCourseChange(course.id, { grade: e.target.value as LetterGrade })
                          }
                          aria-label="Letter grade"
                          className="w-full px-2.5 py-1.5 text-sm font-mono text-white bg-[#0B0E14] border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
                        >
                          {US_PLUS_MINUS_SCALE.map((g) => (
                            <option key={g.grade} value={g.grade}>
                              {g.grade} {g.points !== null ? `(${g.points.toFixed(1)})` : '(No GPA)'}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-sm tabular-nums text-[#F0F6FC]">
                        {course.isRepeated ? (
                          <span className="text-xs text-[#8B949E]">Repeated</span>
                        ) : !course.includeInGpa ? (
                          <span className="text-xs text-[#8B949E]">Excluded</span>
                        ) : (
                          qp.toFixed(2)
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-center gap-3 text-xs">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#8B949E] hover:text-white select-none">
                            <input
                              type="checkbox"
                              checked={course.isRepeated}
                              onChange={(e) =>
                                handleCourseChange(course.id, { isRepeated: e.target.checked })
                              }
                              className="rounded border-white/20 bg-[#0B0E14] accent-[#2EA043]"
                            />
                            <span className="font-mono text-xs">Repeat</span>
                          </label>
                        </div>
                      </td>
                      <td className="py-2.5 pl-3 pr-6 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteCourse(course.id)}
                          aria-label={`Remove ${course.title || course.code || 'course'}`}
                          className="p-1.5 text-[#8B949E] hover:text-[#F85149] rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-12 text-center">
            <BookOpen className="w-8 h-8 text-[#8B949E]/50 mx-auto mb-3" />
            <h2 className="font-editorial text-lg font-bold text-white mb-1">
              No courses recorded in {activeTerm?.name}
            </h2>
            <p className="text-sm text-[#8B949E] max-w-md mx-auto mb-5">
              Add your classes with credit hours and letter grades to compute your semester and cumulative GPA.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleAddCourse}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Course
              </button>
              <button
                type="button"
                onClick={handleLoadSampleCourses}
                className="px-4 py-2 font-mono text-xs text-[#8B949E] border border-white/10 bg-[#0D1117] rounded hover:text-white hover:border-white/25 transition-colors whitespace-nowrap"
              >
                Load Sample Semester
              </button>
            </div>
          </div>
        )}

        {/* Ledger Footer Actions */}
        {activeTerm && activeTerm.courses.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-t border-white/10 bg-[#11151C]">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleAddCourse}
                disabled={activeTerm.courses.length >= 20}
                className="inline-flex items-center gap-1.5 px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Course
              </button>
              <button
                type="button"
                onClick={() => onUpdateTermCourses(activeTerm.id, [])}
                className="inline-flex items-center gap-1.5 px-3 py-2 font-mono text-xs text-[#8B949E] hover:text-white transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear Term
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs text-[#8B949E] font-mono tabular-nums">
              <span>Term Credits: {activeMetrics.totalCredits.toFixed(1)}</span>
              <span>Quality Points: {activeMetrics.qualityPoints.toFixed(2)}</span>
              <span className="font-bold text-[#56D364]">
                Term GPA: {activeMetrics.termGpa.toFixed(3)}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Bottom Split: Quick Target Projection & Grade Scale Reference */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="font-editorial text-lg font-bold text-white">
                  Next-Semester Target Check
                </h2>
                <p className="text-xs text-[#8B949E] mt-0.5">
                  Assuming a standard 15-credit next semester
                </p>
              </div>
              <span className="font-mono text-xl font-bold text-[#56D364] tabular-nums">
                {targetGpa.toFixed(2)}
              </span>
            </div>

            <label className="block mb-4">
              <span className="font-mono text-xs text-[#8B949E] block mb-2">
                Desired Cumulative GPA ({targetGpa.toFixed(2)})
              </span>
              <input
                type="range"
                min={2.0}
                max={4.0}
                step={0.05}
                value={targetGpa}
                onChange={(e) => onUpdateTargetGpa(parseFloat(e.target.value))}
                className="w-full accent-[#2EA043]"
              />
            </label>
          </div>

          <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E]">
                Required Next-Term GPA
              </p>
              <p
                className={`font-mono text-2xl font-bold tabular-nums ${
                  nextTermProjection.status === 'impossible'
                    ? 'text-[#F85149]'
                    : nextTermProjection.status === 'stretch'
                    ? 'text-[#E3B341]'
                    : 'text-[#56D364]'
                }`}
              >
                {nextTermProjection.requiredGpa.toFixed(3)}
              </p>
            </div>
            <p className="font-mono text-xs font-medium text-[#F0F6FC] text-right">
              {nextTermProjection.label}
            </p>
          </div>
        </section>

        <section className="bg-[#161B22] border border-white/10 rounded-lg p-6">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-editorial text-lg font-bold text-white">
                US 4.0 Plus/Minus Scale
              </h2>
              <p className="text-xs text-[#8B949E] mt-0.5">
                Standard collegiate quality-point conversion table
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowScaleTable((v) => !v)}
              className="inline-flex items-center gap-1 font-mono text-xs text-[#58A6FF] hover:text-white whitespace-nowrap"
            >
              {showScaleTable ? 'Hide Table' : 'View All Grades'}
              {showScaleTable ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 mt-4">
            {(showScaleTable ? US_PLUS_MINUS_SCALE : US_PLUS_MINUS_SCALE.slice(0, 10)).map((g) => (
              <div
                key={g.grade}
                className="px-2.5 py-2 border border-white/10 rounded text-center bg-[#0B0E14]"
              >
                <p className="font-mono text-xs font-bold text-white">{g.grade}</p>
                <p className="font-mono text-xs text-[#8B949E] tabular-nums">
                  {g.points !== null ? g.points.toFixed(1) : 'N/A'}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
