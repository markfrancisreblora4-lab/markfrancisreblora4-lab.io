import React, { useMemo, useState } from 'react';
import { Compass, BookmarkCheck, Loader2 } from 'lucide-react';
import {
  calculateCumulativeMetrics,
  calculateRequiredFutureGpa,
  type AcademicTerm,
  type AdvisorPlan,
  type AdvisorTermTarget,
} from '../shared/gpa';
import { safeParseJsonResponse } from '../lib/apiClient';

interface TargetAdvisorViewProps {
  terms: AcademicTerm[];
  targetGpa: number;
  isSignedIn: boolean;
  savedPlans: AdvisorPlan[];
  getIdToken: () => Promise<string | null>;
  onSavePlan: (plan: AdvisorPlan) => Promise<void>;
  onSignInPrompt: () => void;
}

interface GeneratedStrategyResponse {
  model: string;
  thinkingLevel: string;
  mathBaseline: {
    requiredAverageGpa: number;
    status: string;
    label: string;
    totalFutureCredits: number;
  };
  plan: {
    feasibility: string;
    strategySummary: string;
    keyRecommendations: string[];
    termTargets: AdvisorTermTarget[];
  };
}

export const TargetAdvisorView: React.FC<TargetAdvisorViewProps> = ({
  terms,
  targetGpa: initialTargetGpa,
  isSignedIn,
  savedPlans,
  getIdToken,
  onSavePlan,
  onSignInPrompt,
}) => {
  const summary = useMemo(() => calculateCumulativeMetrics(terms), [terms]);

  const [desiredGpa, setDesiredGpa] = useState<number>(initialTargetGpa || 3.7);
  const [remainingTerms, setRemainingTerms] = useState<number>(3);
  const [creditsPerTerm, setCreditsPerTerm] = useState<number>(15);
  const [focusNotes, setFocusNotes] = useState<string>('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<GeneratedStrategyResponse | null>(null);

  const mathBaseline = useMemo(() => {
    return calculateRequiredFutureGpa(
      summary.cumulativeGpa,
      summary.totalGpaCredits,
      desiredGpa,
      remainingTerms * creditsPerTerm
    );
  }, [summary, desiredGpa, remainingTerms, creditsPerTerm]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedNotice('');

    if (!isSignedIn) {
      onSignInPrompt();
      return;
    }

    setIsGenerating(true);
    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Unable to verify your session token. Please sign in again.');
      }

      const res = await fetch('/api/advisor/plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentGpa: summary.cumulativeGpa,
          completedCredits: summary.totalGpaCredits,
          targetGpa: desiredGpa,
          remainingTerms,
          creditsPerTerm,
          focusNotes,
          recentTerms: terms.slice(-6).map((t) => ({
            name: t.name,
            termGpa: t.termGpa,
            totalCredits: t.totalCredits,
          })),
        }),
      });

      const data = await safeParseJsonResponse<GeneratedStrategyResponse & { error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Advisor request failed.');
      }
      setResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate strategy.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSaveCurrentPlan = async () => {
    if (!result) return;
    setIsSaving(true);
    setSavedNotice('');
    try {
      await onSavePlan({
        id: `plan_${Date.now()}`,
        userId: '',
        targetGpa: desiredGpa,
        remainingTerms,
        creditsPerTerm,
        focusNotes,
        feasibility: result.plan.feasibility,
        strategySummary: result.plan.strategySummary,
        termTargets: result.plan.termTargets,
      });
      setSavedNotice('Graduation strategy saved to your account.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save plan.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
        <p className="font-mono text-xs text-[#8B949E] mb-1.5">
          High-Reasoning Graduation Planner · Current Cumulative{' '}
          <span className="text-[#56D364]">{summary.cumulativeGpa.toFixed(3)}</span> (
          {summary.totalGpaCredits.toFixed(1)} GPA Credits)
        </p>
        <h1 className="font-editorial text-3xl font-bold text-white mb-6">
          Target GPA &amp; Graduation Strategy
        </h1>

        <form onSubmit={handleGenerate} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label
                htmlFor="target-gpa-input"
                className="block font-mono text-xs text-[#8B949E] mb-1.5"
              >
                Target Cumulative GPA (0.00 – 4.00)
              </label>
              <input
                id="target-gpa-input"
                type="number"
                min={0}
                max={4}
                step={0.01}
                value={desiredGpa}
                onChange={(e) => setDesiredGpa(Math.max(0, Math.min(4, parseFloat(e.target.value) || 0)))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
              />
            </div>

            <div>
              <label
                htmlFor="remaining-terms-input"
                className="block font-mono text-xs text-[#8B949E] mb-1.5"
              >
                Remaining Semesters (1 – 12)
              </label>
              <input
                id="remaining-terms-input"
                type="number"
                min={1}
                max={12}
                step={1}
                value={remainingTerms}
                onChange={(e) => setRemainingTerms(Math.max(1, Math.min(12, parseInt(e.target.value, 10) || 1)))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
              />
            </div>

            <div>
              <label
                htmlFor="credits-term-input"
                className="block font-mono text-xs text-[#8B949E] mb-1.5"
              >
                Planned Credits per Semester
              </label>
              <input
                id="credits-term-input"
                type="number"
                min={1}
                max={24}
                step={0.5}
                value={creditsPerTerm}
                onChange={(e) => setCreditsPerTerm(Math.max(1, Math.min(24, parseFloat(e.target.value) || 12)))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="advisor-notes" className="block font-mono text-xs text-[#8B949E] mb-1.5">
              Academic Goals &amp; Constraints (Optional)
            </label>
            <textarea
              id="advisor-notes"
              rows={2}
              maxLength={500}
              value={focusNotes}
              onChange={(e) => setFocusNotes(e.target.value)}
              placeholder="e.g. Pre-med track, planning a lighter 12-credit final semester, considering retaking Organic Chemistry..."
              className="w-full px-3 py-2 text-sm bg-[#0B0E14] text-white border border-white/10 rounded focus:outline-none focus:border-[#56D364] placeholder:text-[#8B949E]/60"
            />
          </div>

          {/* Mathematical Baseline Preview */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[#0D1117] border border-white/10 rounded-md">
            <div>
              <p className="font-mono text-[11px] uppercase tracking-wider text-[#8B949E]">
                Mathematical Baseline across {remainingTerms * creditsPerTerm} Future Credits
              </p>
              <p className="text-sm font-medium text-white mt-1">
                Required Average Future GPA:{' '}
                <span
                  className={`font-mono font-bold tabular-nums ${
                    mathBaseline.status === 'impossible'
                      ? 'text-[#F85149]'
                      : mathBaseline.status === 'stretch'
                      ? 'text-[#E3B341]'
                      : 'text-[#56D364]'
                  }`}
                >
                  {mathBaseline.requiredGpa.toFixed(3)}
                </span>{' '}
                <span className="font-mono text-xs text-[#8B949E]">· {mathBaseline.label}</span>
              </p>
            </div>

            {isSignedIn ? (
              <button
                type="submit"
                disabled={isGenerating}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] shadow-[0_0_14px_rgba(46,160,67,0.15)] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analyzing Path...
                  </>
                ) : (
                  <>
                    <Compass className="w-4 h-4" />
                    Generate Target Strategy
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignInPrompt}
                className="px-5 py-2.5 font-mono text-xs font-bold bg-[#238636] border border-[#56D364] text-white rounded hover:bg-[#2EA043] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In to Generate AI Strategy
              </button>
            )}
          </div>
        </form>

        {errorMsg && (
          <div className="mt-4 p-4 border border-[#F85149]/30 bg-[#F85149]/10 text-[#F0F6FC] text-sm rounded-md">
            {errorMsg}
          </div>
        )}
      </section>

      {/* AI Strategy Result */}
      {result && (
        <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/10">
            <div>
              <p className="font-mono text-xs text-[#8B949E] mb-1">
                Feasibility: <span className="font-bold text-[#56D364]">{result.plan.feasibility}</span>
              </p>
              <h2 className="font-editorial text-2xl font-bold text-white">
                Recommended Graduation Roadmap
              </h2>
            </div>

            <button
              type="button"
              onClick={handleSaveCurrentPlan}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 font-mono text-xs border border-white/15 bg-[#0D1117] text-white rounded hover:border-[#56D364] transition-colors whitespace-nowrap shrink-0"
            >
              <BookmarkCheck className="w-4 h-4 text-[#56D364]" />
              {isSaving ? 'Saving...' : 'Save Roadmap'}
            </button>
          </div>

          {savedNotice && (
            <p className="font-mono text-xs font-medium text-[#56D364]">{savedNotice}</p>
          )}

          <p className="text-sm text-[#F0F6FC] leading-relaxed max-w-3xl">
            {result.plan.strategySummary}
          </p>

          {result.plan.keyRecommendations.length > 0 && (
            <div className="bg-[#58A6FF]/[0.04] border border-[#58A6FF]/20 rounded-md p-4">
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#58A6FF] mb-3">
                Strategic Priorities
              </h3>
              <ul className="space-y-2 text-sm text-[#F0F6FC] list-disc pl-5">
                {result.plan.keyRecommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="overflow-x-auto border border-white/10 rounded-md">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#0D1117] border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-[#8B949E]">
                  <th className="py-3 pl-4 pr-3">Term</th>
                  <th className="py-3 px-3 text-right">Credits</th>
                  <th className="py-3 px-3 text-right">Target Term GPA</th>
                  <th className="py-3 px-3 text-right">Projected Cum. GPA</th>
                  <th className="py-3 px-3">Suggested Grade Mix</th>
                  <th className="py-3 pl-3 pr-4">Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {result.plan.termTargets.map((row, idx) => (
                  <tr key={idx}>
                    <td className="py-3 pl-4 pr-3 font-medium text-white whitespace-nowrap">
                      {row.termLabel}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#8B949E]">
                      {Number(row.plannedCredits).toFixed(1)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#56D364]">
                      {Number(row.requiredTermGpa).toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-white">
                      {Number(row.projectedCumulativeGpa).toFixed(3)}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#58A6FF]">
                      {row.suggestedGradeMix}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-xs text-[#8B949E]">{row.rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Saved Roadmaps History */}
      {isSignedIn && savedPlans.length > 0 && (
        <section className="bg-[#161B22] border border-white/10 rounded-lg p-6 md:p-8">
          <h2 className="font-editorial text-xl font-bold text-white mb-4">
            Saved Graduation Plans
          </h2>
          <div className="divide-y divide-white/10">
            {savedPlans.map((plan) => (
              <div key={plan.id} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-[#8B949E] mb-1">
                  <span className="font-bold text-white">
                    Target {plan.targetGpa.toFixed(2)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {plan.remainingTerms} terms × {plan.creditsPerTerm} credits
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#56D364] font-bold">{plan.feasibility}</span>
                </div>
                <p className="text-sm text-[#8B949E]">{plan.strategySummary}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
