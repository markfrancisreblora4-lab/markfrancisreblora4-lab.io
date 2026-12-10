import React, { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import {
  calculateCourseQualityPoints,
  calculateCumulativeMetrics,
  roundGpa,
  type AcademicTerm,
} from '../shared/gpa';

interface HistoryViewProps {
  terms: AcademicTerm[];
  isSignedIn: boolean;
  onSelectTermInEditor: (termId: string) => void;
  onSignInPrompt: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  terms,
  isSignedIn,
  onSelectTermInEditor,
  onSignInPrompt,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [gradeFilter, setGradeFilter] = useState<'all' | 'honors' | 'attention'>('all');

  const summary = useMemo(() => calculateCumulativeMetrics(terms), [terms]);

  const chartPoints = useMemo(() => {
    let runningCredits = 0;
    let runningPoints = 0;
    return terms.map((term) => {
      runningCredits += term.totalCredits || 0;
      runningPoints += term.qualityPoints || 0;
      const runningCum = runningCredits > 0 ? roundGpa(runningPoints / runningCredits) : 0;
      return {
        id: term.id,
        name: term.name,
        termGpa: term.termGpa || 0,
        cumGpa: runningCum,
        credits: term.totalCredits || 0,
      };
    });
  }, [terms]);

  const flattenedCourses = useMemo(() => {
    const rows: Array<{
      termId: string;
      termName: string;
      code: string;
      title: string;
      credits: number;
      grade: string;
      qualityPoints: number;
      isRepeated: boolean;
    }> = [];

    for (const term of terms) {
      for (const c of term.courses || []) {
        rows.push({
          termId: term.id,
          termName: term.name,
          code: c.code || '—',
          title: c.title || 'Untitled Course',
          credits: c.credits,
          grade: c.grade,
          qualityPoints: calculateCourseQualityPoints(c),
          isRepeated: c.isRepeated,
        });
      }
    }

    return rows.filter((r) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        r.code.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.termName.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (gradeFilter === 'honors') {
        return ['A+', 'A', 'A-'].includes(r.grade);
      }
      if (gradeFilter === 'attention') {
        return ['C', 'C-', 'D+', 'D', 'D-', 'F'].includes(r.grade);
      }
      return true;
    });
  }, [terms, searchQuery, gradeFilter]);

  const handleExportCsv = () => {
    const header = ['Term', 'Course Code', 'Course Title', 'Credits', 'Grade', 'Quality Points', 'Repeated'];
    const lines = [
      header.join(','),
      ...flattenedCourses.map((r) =>
        [
          `"${r.termName.replace(/"/g, '""')}"`,
          `"${r.code.replace(/"/g, '""')}"`,
          `"${r.title.replace(/"/g, '""')}"`,
          r.credits,
          r.grade,
          r.qualityPoints.toFixed(2),
          r.isRepeated ? 'Yes' : 'No',
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folio-gpa-transcript-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      summary,
      terms,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `folio-gpa-history-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs text-[#8B949E] mb-1.5">
              {terms.length} Semesters · {flattenedCourses.length} Matching Courses ·{' '}
              <span className="text-[#56D364]">{summary.standing}</span>
            </p>
            <h1 className="font-editorial text-3xl font-bold text-white">
              Academic History &amp; Transcript
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {!isSignedIn && (
              <button
                type="button"
                onClick={onSignInPrompt}
                className="px-4 py-2 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] transition-colors whitespace-nowrap"
              >
                Sign In to Sync Cloud History
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 font-mono text-xs text-[#F0F6FC] bg-[#0D1117] border border-white/10 rounded hover:border-white/25 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 font-mono text-xs text-[#F0F6FC] bg-[#0D1117] border border-white/10 rounded hover:border-white/25 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </button>
          </div>
        </div>
      </section>

      {/* Trajectory SVG Chart */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="font-editorial text-xl font-bold text-white">
              GPA Trajectory Over Time
            </h2>
            <p className="text-xs text-[#8B949E] mt-0.5">
              Comparing semester performance (bars) against cumulative trend (line)
            </p>
          </div>
          <div className="flex items-center gap-5 font-mono text-xs text-[#8B949E]">
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-3 bg-[#30363D] border border-white/15 rounded-xs inline-block" />
              Term GPA
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-3 h-0.5 bg-[#56D364] inline-block" />
              Cumulative GPA
            </span>
          </div>
        </div>

        {chartPoints.length > 0 ? (
          <div className="w-full overflow-x-auto bg-[#0B0E14] border border-white/10 rounded-md p-4">
            <svg
              viewBox={`0 0 ${Math.max(640, chartPoints.length * 110 + 80)} 240`}
              className="w-full min-w-[540px] h-60"
              role="img"
              aria-label="GPA trajectory chart across terms"
            >
              {[1.0, 2.0, 3.0, 4.0].map((tick) => {
                const y = 200 - (tick / 4.0) * 165;
                return (
                  <g key={tick}>
                    <line x1={48} y1={y} x2="98%" y2={y} stroke="rgba(240,246,252,0.1)" strokeDasharray="3 3" />
                    <text x={10} y={y + 4} fontSize="11" fill="#8B949E" fontFamily="Space Mono, monospace">
                      {tick.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {chartPoints.map((pt, idx) => {
                const xCenter = 95 + idx * 110;
                const barHeight = (pt.termGpa / 4.0) * 165;
                const barY = 200 - barHeight;
                return (
                  <g key={pt.id}>
                    <rect
                      x={xCenter - 20}
                      y={barY}
                      width={40}
                      height={Math.max(2, barHeight)}
                      rx={3}
                      fill="#21262D"
                      stroke="rgba(240,246,252,0.12)"
                    />
                    <text
                      x={xCenter}
                      y={barY - 6}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#8B949E"
                      fontFamily="Space Mono, monospace"
                    >
                      {pt.termGpa.toFixed(2)}
                    </text>
                    <text
                      x={xCenter}
                      y={224}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#F0F6FC"
                      fontFamily="Inter, sans-serif"
                    >
                      {pt.name.length > 14 ? `${pt.name.slice(0, 12)}…` : pt.name}
                    </text>
                  </g>
                );
              })}

              {chartPoints.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#56D364"
                  strokeWidth="2.5"
                  points={chartPoints
                    .map((pt, idx) => {
                      const x = 95 + idx * 110;
                      const y = 200 - (pt.cumGpa / 4.0) * 165;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />
              )}

              {chartPoints.map((pt, idx) => {
                const x = 95 + idx * 110;
                const y = 200 - (pt.cumGpa / 4.0) * 165;
                return (
                  <circle
                    key={`dot-${pt.id}`}
                    cx={x}
                    cy={y}
                    r={4.5}
                    fill="#56D364"
                    stroke="#0B0E14"
                    strokeWidth="2"
                  />
                );
              })}
            </svg>
          </div>
        ) : (
          <p className="text-sm text-[#8B949E] py-8 text-center">
            Add courses to at least one term to visualize your GPA trend.
          </p>
        )}
      </section>

      {/* Searchable Transcript Table */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 border-b border-white/10 bg-[#11151C]">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#8B949E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search code, title, or term..."
              className="w-full pl-9 pr-3 py-1.5 font-mono text-xs bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#0D1117] border border-white/10 rounded-md self-start sm:self-auto">
            {(['all', 'honors', 'attention'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setGradeFilter(tab)}
                className={`font-mono px-3 py-1 text-xs rounded transition-colors whitespace-nowrap ${
                  gradeFilter === tab
                    ? 'bg-[#21262D] text-white font-bold border border-white/10'
                    : 'text-[#8B949E] hover:text-white'
                }`}
              >
                {tab === 'all' ? 'All Courses' : tab === 'honors' ? 'A- / A / A+' : 'C or Lower'}
              </button>
            ))}
          </div>
        </div>

        {flattenedCourses.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-[#8B949E] bg-[#0D1117]/60">
                  <th className="py-3 pl-6 pr-3">Term</th>
                  <th className="py-3 px-3">Code</th>
                  <th className="py-3 px-3">Course Title</th>
                  <th className="py-3 px-3 text-right">Credits</th>
                  <th className="py-3 px-3">Grade</th>
                  <th className="py-3 pl-3 pr-6 text-right">Quality Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {flattenedCourses.map((row, index) => (
                  <tr key={`${row.termId}-${row.code}-${index}`} className="hover:bg-white/[0.02]">
                    <td className="py-3 pl-6 pr-3">
                      <button
                        type="button"
                        onClick={() => onSelectTermInEditor(row.termId)}
                        className="font-mono text-xs text-[#56D364] hover:underline whitespace-nowrap"
                      >
                        {row.termName}
                      </button>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#58A6FF]">{row.code}</td>
                    <td className="py-3 px-3 text-[#F0F6FC]">{row.title}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#8B949E]">
                      {row.credits.toFixed(1)}
                    </td>
                    <td className="py-3 px-3 font-mono font-bold text-white">{row.grade}</td>
                    <td className="py-3 pl-3 pr-6 text-right font-mono tabular-nums text-[#F0F6FC]">
                      {row.isRepeated ? 'Repeated' : row.qualityPoints.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-6 py-10 text-center text-sm text-[#8B949E]">
            No courses match your current search or grade filter.
          </div>
        )}
      </section>
    </div>
  );
};
