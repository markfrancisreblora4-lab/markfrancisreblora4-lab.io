import React, { useState } from 'react';
import { Play, Globe, ShieldCheck } from 'lucide-react';
import { safeParseJsonResponse } from '../lib/apiClient';

interface ApiExplorerViewProps {
  getIdToken: () => Promise<string | null>;
}

const SAMPLE_CALCULATE_BODY = JSON.stringify(
  {
    courses: [
      { code: 'CS 301', title: 'Algorithms', credits: 4, grade: 'A', includeInGpa: true, isRepeated: false },
      { code: 'HIST 210', title: 'Modern History', credits: 3, grade: 'A-', includeInGpa: true, isRepeated: false },
      { code: 'PHYS 180', title: 'Mechanics', credits: 4, grade: 'B+', includeInGpa: true, isRepeated: false },
    ],
    targetGpa: 3.85,
    futureCredits: 15,
  },
  null,
  2
);

export const ApiExplorerView: React.FC<ApiExplorerViewProps> = ({ getIdToken }) => {
  const [selectedEndpoint, setSelectedEndpoint] = useState<'health' | 'scales' | 'calculate'>('health');
  const [requestBody, setRequestBody] = useState(SAMPLE_CALCULATE_BODY);
  const [responseText, setResponseText] = useState('');
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-app.run.app';

  const handleRunTest = async () => {
    setIsRunning(true);
    setResponseText('');
    setResponseStatus(null);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      let res: Response;
      if (selectedEndpoint === 'health') {
        res = await fetch('/api/health', { headers });
      } else if (selectedEndpoint === 'scales') {
        res = await fetch('/api/scales', { headers });
      } else {
        try {
          JSON.parse(requestBody);
        } catch {
          setResponseStatus(400);
          setResponseText(JSON.stringify({ error: 'Request payload is not valid JSON.' }, null, 2));
          setIsRunning(false);
          return;
        }
        res = await fetch('/api/gpa/calculate', {
          method: 'POST',
          headers,
          body: requestBody,
        });
      }

      setResponseStatus(res.status);
      const json = await safeParseJsonResponse<unknown>(res);
      setResponseText(JSON.stringify(json, null, 2));
    } catch (err) {
      setResponseStatus((prev) => prev ?? 500);
      setResponseText(JSON.stringify({ error: err instanceof Error ? err.message : 'Request failed' }, null, 2));
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Cloud Matrix Spec (Variation 3) */}
      <section className="grid grid-cols-1 lg:grid-cols-[1fr_380px] bg-[#161B22] border border-white/10 rounded-lg overflow-hidden">
        <div className="p-7 sm:px-9 flex flex-col gap-3">
          <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#56D364]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Cloud Run HTTPS / SSL Enabled</span>
          </div>
          <h1 className="font-editorial text-2xl sm:text-[2.1rem] font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Web App REST API &amp; Cloud Publishing
          </h1>
          <p className="text-sm text-[#8B949E] leading-relaxed">
            This application runs on a managed cloud server with automatic TLS/SSL encryption and serves both the interactive planner and REST endpoints from the same origin. When you publish the app, students anywhere can access it over HTTPS. To attach a custom domain such as{' '}
            <code className="font-mono text-xs bg-white/5 px-1.5 py-0.5 rounded text-[#58A6FF]">
              gpa.yourdomain.edu
            </code>
            , register the domain with a DNS provider and add a Cloud Run Domain Mapping pointing your DNS CNAME/A records to the published service.
          </p>
        </div>

        <div className="bg-[#0D1117] border-t lg:border-t-0 lg:border-l border-white/10 p-7 flex flex-col justify-between gap-6">
          <div>
            <div className="font-mono text-[10px] text-[#8B949E] uppercase tracking-[0.1em] mb-2.5 flex items-center gap-1.5">
              <Globe className="w-3 h-3" />
              <span>Active HTTPS Origin</span>
            </div>
            <div className="font-mono text-xs leading-relaxed text-[#56D364] bg-[#238636]/10 border border-[#2EA043]/30 p-3 rounded break-all">
              {originUrl}
            </div>
          </div>
          <div className="font-mono text-[10px] text-[#8B949E] uppercase tracking-wider">
            Managed TLS · HTTP/2 Active
          </div>
        </div>
      </section>

      {/* Console Workbench Section (Variation 3) */}
      <section className="bg-[#161B22] border border-white/10 rounded-lg overflow-hidden flex flex-col">
        <div className="min-h-[52px] bg-[#11151C] border-b border-white/10 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedEndpoint('calculate')}
              className={`font-mono text-[11px] px-3 py-1.5 rounded border transition-colors whitespace-nowrap ${
                selectedEndpoint === 'calculate'
                  ? 'bg-[#21262D] text-white border-white/15 font-bold'
                  : 'text-[#8B949E] border-transparent hover:text-white'
              }`}
            >
              POST /api/gpa/calculate
            </button>
            <button
              type="button"
              onClick={() => setSelectedEndpoint('scales')}
              className={`font-mono text-[11px] px-3 py-1.5 rounded border transition-colors whitespace-nowrap ${
                selectedEndpoint === 'scales'
                  ? 'bg-[#21262D] text-white border-white/15 font-bold'
                  : 'text-[#8B949E] border-transparent hover:text-white'
              }`}
            >
              GET /api/scales
            </button>
            <button
              type="button"
              onClick={() => setSelectedEndpoint('health')}
              className={`font-mono text-[11px] px-3 py-1.5 rounded border transition-colors whitespace-nowrap ${
                selectedEndpoint === 'health'
                  ? 'bg-[#21262D] text-white border-white/15 font-bold'
                  : 'text-[#8B949E] border-transparent hover:text-white'
              }`}
            >
              GET /api/health
            </button>
          </div>

          <button
            type="button"
            onClick={handleRunTest}
            disabled={isRunning}
            className="inline-flex items-center gap-2 bg-[#238636] hover:bg-[#2EA043] text-white font-mono text-xs font-bold px-4 py-1.5 rounded border border-[#56D364] shadow-[0_0_14px_rgba(46,160,67,0.15)] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <Play className="w-3 h-3 fill-current" />
            {isRunning ? 'Sending...' : 'Send Live Request'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
          {/* Request Column */}
          <div className="p-6 flex flex-col gap-4">
            <div className="font-mono text-[10px] text-[#8B949E] uppercase tracking-[0.12em] font-bold flex items-center justify-between">
              <span>Request Payload &amp; Example</span>
              <span>{selectedEndpoint === 'calculate' ? 'JSON Body' : 'cURL Client'}</span>
            </div>

            {selectedEndpoint === 'calculate' ? (
              <textarea
                rows={11}
                value={requestBody}
                onChange={(e) => setRequestBody(e.target.value)}
                spellCheck={false}
                className="w-full p-4 text-xs font-mono leading-relaxed bg-[#0B0E14] border border-white/10 rounded-md text-[#E6EDF3] focus:outline-none focus:border-[#56D364]"
              />
            ) : (
              <pre className="p-4 text-xs font-mono leading-relaxed bg-[#0B0E14] border border-white/10 rounded-md overflow-x-auto text-[#E6EDF3]">
{`curl -X GET "${originUrl}/api/${selectedEndpoint}"`}
              </pre>
            )}

            <div className="bg-[#58A6FF]/[0.04] border border-[#58A6FF]/20 rounded-md p-4 flex flex-col gap-2">
              <div className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#58A6FF]">
                Protected Endpoints (Require Firebase Bearer Token):
              </div>
              <div className="font-mono text-xs text-[#8B949E]">
                <strong className="text-white font-medium">POST /api/advisor/plan</strong> — High-thinking graduation strategy
              </div>
              <div className="font-mono text-xs text-[#8B949E]">
                <strong className="text-white font-medium">POST /api/backups/validate</strong> — Backup integrity &amp; SHA-256 verification
              </div>
            </div>
          </div>

          {/* Response Column */}
          <div className="p-6 flex flex-col gap-4">
            <div className="font-mono text-[10px] text-[#8B949E] uppercase tracking-[0.12em] font-bold flex items-center justify-between">
              <span>Live JSON Response</span>
              <span className={responseStatus !== null ? 'text-[#56D364]' : 'text-[#8B949E]'}>
                {responseStatus !== null ? `HTTP ${responseStatus}` : 'IDLE'}
              </span>
            </div>
            <pre className="flex-1 p-4 text-xs font-mono leading-relaxed bg-[#0B0E14] border border-white/10 rounded-md min-h-[240px] max-h-[420px] overflow-auto text-[#8B949E]">
              {responseText || 'Click "Send Live Request" to test the Express API endpoint.'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
};
