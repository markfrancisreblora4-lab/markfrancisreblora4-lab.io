import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  US_PLUS_MINUS_SCALE,
  calculateCumulativeMetrics,
  calculateRequiredFutureGpa,
  calculateTermMetrics,
  roundGpa,
  roundTwo,
  sanitizeCourseInput,
  type AcademicTerm,
  type CourseEntry,
} from './src/shared/gpa.ts';

dotenv.config();

interface FirebaseConfigFile {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseConfigFile | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseConfigFile;
  } catch {
    return null;
  }
}

const firebaseConfig = loadFirebaseConfig();

// --- Firebase ID Token Verification (Pure Node crypto using Google public x509 certs) ---
interface CachedCerts {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CachedCerts | null = null;

async function getGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public keys (${res.status})`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
  const certs = (await res.json()) as Record<string, string>;

  certCache = {
    certs,
    expiresAt: now + maxAgeMs,
  };
  return certs;
}

interface VerifiedTokenUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedTokenUser> {
  if (!firebaseConfig?.projectId) {
    throw new Error('Firebase project configuration is unavailable.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  } | null;
  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  } | null;

  if (!header || typeof header !== 'object' || !payload || typeof payload !== 'object') {
    throw new Error('Invalid token structure.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm.');
  }

  let certs = await getGooglePublicCerts();
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Signing certificate not found.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isSigValid = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!isSigValid) {
    throw new Error('Invalid token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (payload.aud !== firebaseConfig.projectId || payload.iss !== expectedIssuer) {
    throw new Error('Token audience or issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Missing subject.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: Boolean(payload.email_verified),
    name: typeof payload.name === 'string' ? payload.name : undefined,
  };
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedTokenUser;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Provide a Firebase ID token in Authorization: Bearer.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty bearer token.' });
    return;
  }

  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'Verified email required.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid token';
    res.status(401).json({ error: `Unauthorized: ${message}` });
  }
}

// --- Gemini Client (Free-Tier Server-Side Configuration) ---
function hasConfiguredGeminiKey(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured yet. Add your free Gemini API key in AI Studio Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON in request body.' });
      return;
    }
    next(err);
  });

  // --- Public API Routes ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'folio-gpa-api',
      scale: 'us-4.0-plus-minus',
      databaseConfigured: Boolean(firebaseConfig?.projectId),
      aiConfigured: hasConfiguredGeminiKey(),
      aiModel: 'gemini-4-hydrogen',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/scales', (_req, res) => {
    res.json({
      scaleId: 'us-4.0-plus-minus',
      name: 'US 4.0 Plus/Minus Scale',
      maxPoints: 4.0,
      grades: US_PLUS_MINUS_SCALE,
    });
  });

  app.post('/api/gpa/calculate', (req, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        courses?: Partial<CourseEntry>[];
        terms?: Array<{ id?: string; name?: string; courses?: Partial<CourseEntry>[] }>;
        targetGpa?: number;
        futureCredits?: number;
      };

      const normalizedTerms: AcademicTerm[] = [];

      if (Array.isArray(body.terms) && body.terms.length > 0) {
        if (body.terms.length > 40) {
          res.status(400).json({ error: 'Maximum of 40 terms per calculation request.' });
          return;
        }
        body.terms.forEach((rawTerm, tIdx) => {
          const termObj = rawTerm && typeof rawTerm === 'object' ? rawTerm : {};
          const rawCourses = Array.isArray(termObj.courses) ? termObj.courses.slice(0, 20) : [];
          const courses = rawCourses.map((c, cIdx) => sanitizeCourseInput(c, cIdx));
          const metrics = calculateTermMetrics(courses);
          normalizedTerms.push({
            id: typeof termObj.id === 'string' && termObj.id ? termObj.id.slice(0, 64) : `term_${tIdx + 1}`,
            userId: 'api-caller',
            name: typeof termObj.name === 'string' && termObj.name.trim() ? termObj.name.trim().slice(0, 80) : `Term ${tIdx + 1}`,
            orderIndex: tIdx,
            courses,
            termGpa: metrics.termGpa,
            totalCredits: metrics.totalCredits,
            qualityPoints: metrics.qualityPoints,
          });
        });
      } else if (Array.isArray(body?.courses)) {
        const courses = body.courses.slice(0, 20).map((c, cIdx) => sanitizeCourseInput(c, cIdx));
        const metrics = calculateTermMetrics(courses);
        normalizedTerms.push({
          id: 'term_1',
          userId: 'api-caller',
          name: 'Current Term',
          orderIndex: 0,
          courses,
          termGpa: metrics.termGpa,
          totalCredits: metrics.totalCredits,
          qualityPoints: metrics.qualityPoints,
        });
      } else {
        res.status(400).json({ error: 'Provide either a "courses" array or a "terms" array.' });
        return;
      }

      const summary = calculateCumulativeMetrics(normalizedTerms);

      let targetProjection: ReturnType<typeof calculateRequiredFutureGpa> | null = null;
      if (typeof body.targetGpa === 'number' && typeof body.futureCredits === 'number') {
        const safeTarget = Math.max(0, Math.min(4, body.targetGpa));
        const safeFuture = Math.max(0, Math.min(240, body.futureCredits));
        targetProjection = calculateRequiredFutureGpa(
          summary.cumulativeGpa,
          summary.totalGpaCredits,
          safeTarget,
          safeFuture
        );
      }

      res.json({
        scale: 'us-4.0-plus-minus',
        summary,
        terms: normalizedTerms.map((t) => ({
          id: t.id,
          name: t.name,
          termGpa: t.termGpa,
          totalCredits: t.totalCredits,
          qualityPoints: t.qualityPoints,
          courseCount: t.courses.length,
        })),
        targetProjection,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid calculation payload.' });
    }
  });

  // --- Protected AI Target GPA Strategy Endpoint (High Thinking Mode) ---
  app.post('/api/advisor/plan', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        currentGpa?: number;
        completedCredits?: number;
        targetGpa?: number;
        remainingTerms?: number;
        creditsPerTerm?: number;
        focusNotes?: string;
        recentTerms?: Array<{ name?: string; termGpa?: number; totalCredits?: number }>;
      };

      const currentGpa = typeof body.currentGpa === 'number' && Number.isFinite(body.currentGpa) ? Math.max(0, Math.min(4, body.currentGpa)) : 0;
      const completedCredits = typeof body.completedCredits === 'number' && Number.isFinite(body.completedCredits) ? Math.max(0, Math.min(300, body.completedCredits)) : 0;
      const targetGpa = typeof body.targetGpa === 'number' && Number.isFinite(body.targetGpa) ? Math.max(0, Math.min(4, body.targetGpa)) : 3.5;
      const remainingTerms = typeof body.remainingTerms === 'number' && Number.isFinite(body.remainingTerms) ? Math.max(1, Math.min(12, Math.round(body.remainingTerms))) : 2;
      const creditsPerTerm = typeof body.creditsPerTerm === 'number' && Number.isFinite(body.creditsPerTerm) ? Math.max(1, Math.min(24, roundTwo(body.creditsPerTerm))) : 15;
      const focusNotes = typeof body.focusNotes === 'string' ? body.focusNotes.trim().slice(0, 500) : '';
      const recentTerms = Array.isArray(body.recentTerms)
        ? body.recentTerms
            .filter((t): t is { name?: string; termGpa?: number; totalCredits?: number } => Boolean(t && typeof t === 'object'))
            .slice(0, 12)
        : [];

      const totalFutureCredits = roundTwo(remainingTerms * creditsPerTerm);
      const mathCheck = calculateRequiredFutureGpa(currentGpa, completedCredits, targetGpa, totalFutureCredits);

      const ai = getGeminiClient();
      const prompt = [
        'You are an expert university academic advisor helping a student build a realistic Target GPA and graduation roadmap on the US 4.0 plus/minus scale.',
        `Student current cumulative GPA: ${currentGpa.toFixed(3)} across ${completedCredits} GPA-weighted credits.`,
        `Desired target cumulative GPA: ${targetGpa.toFixed(3)}.`,
        `Remaining semesters planned: ${remainingTerms} terms at ~${creditsPerTerm} credits per term (${totalFutureCredits} future credits total).`,
        `Exact mathematical average GPA required across future credits: ${mathCheck.requiredGpa.toFixed(3)} (${mathCheck.label}).`,
        recentTerms.length > 0
          ? `Recent term history: ${recentTerms.map((t) => `${String(t.name || 'Term')}: ${Number(t.termGpa || 0).toFixed(2)} (${Number(t.totalCredits || 0)} cr)`).join('; ')}.`
          : 'No prior saved terms recorded yet.',
        focusNotes ? `Student constraints & goals: ${focusNotes}` : 'No special constraints provided.',
        'Analyze the exact credit-weighted math carefully. If the required GPA exceeds 4.00, state that honestly and calculate either the highest possible final GPA (assuming 4.00 each remaining term) or how many extra credits would be needed.',
        'Provide a concrete semester-by-semester roadmap with realistic letter-grade mixes (e.g., "3 As, 2 A-s") and concise strategic advice.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.HIGH,
          },
          systemInstruction:
            'Be mathematically exact, practical, and encouraging without sugarcoating impossible thresholds. Return strictly valid JSON matching the schema.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              feasibility: {
                type: Type.STRING,
                description: 'Short verdict such as Achievable, High-Intensity Stretch, or Requires Extra Credits.',
              },
              strategySummary: {
                type: Type.STRING,
                description: 'Clear 2-4 sentence executive summary explaining the exact GPA math and recommended pacing.',
              },
              keyRecommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 to 5 concrete actionable steps for course load balance, retakes, or study cadence.',
              },
              termTargets: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    termLabel: { type: Type.STRING },
                    plannedCredits: { type: Type.NUMBER },
                    requiredTermGpa: { type: Type.NUMBER },
                    projectedCumulativeGpa: { type: Type.NUMBER },
                    suggestedGradeMix: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                  required: [
                    'termLabel',
                    'plannedCredits',
                    'requiredTermGpa',
                    'projectedCumulativeGpa',
                    'suggestedGradeMix',
                    'rationale',
                  ],
                },
              },
            },
            required: ['feasibility', 'strategySummary', 'keyRecommendations', 'termTargets'],
          },
        },
      });

      const rawText = (response.text ?? '{}')
        .trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as {
        feasibility: string;
        strategySummary: string;
        keyRecommendations: string[];
        termTargets: Array<{
          termLabel: string;
          plannedCredits: number;
          requiredTermGpa: number;
          projectedCumulativeGpa: number;
          suggestedGradeMix: string;
          rationale: string;
        }>;
      };

      res.json({
        model: 'gemini-4-hydrogen',
        thinkingLevel: 'HIGH',
        mathBaseline: {
          requiredAverageGpa: roundGpa(mathCheck.requiredGpa),
          status: mathCheck.status,
          label: mathCheck.label,
          totalFutureCredits,
        },
        plan: parsed,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate target GPA strategy.';
      if (msg.includes('GEMINI_API_KEY is not configured')) {
        res.status(503).json({ error: msg });
        return;
      }
      if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('403') || msg.includes('400')) {
        res.status(502).json({
          error: 'Gemini API key rejected or missing. Please verify your free GEMINI_API_KEY in AI Studio Settings > Secrets.',
        });
        return;
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({
          error: 'Free-tier Gemini quota temporarily reached. Please wait a moment and try again.',
        });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  // --- Protected Backup Validation & Checksum Endpoint ---
  app.post('/api/backups/validate', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        snapshotUsers?: unknown[];
        snapshotTerms?: unknown[];
      };

      const users = Array.isArray(body.snapshotUsers) ? body.snapshotUsers : null;
      const terms = Array.isArray(body.snapshotTerms) ? body.snapshotTerms : null;

      if (!users || !terms) {
        res.status(400).json({
          valid: false,
          errors: ['Backup archive must include "snapshotUsers" and "snapshotTerms" arrays.'],
        });
        return;
      }

      const errors: string[] = [];
      if (users.length > 200) errors.push('Snapshot exceeds maximum of 200 user profiles per Firestore backup batch.');
      if (terms.length > 500) errors.push('Snapshot exceeds maximum of 500 academic terms per Firestore backup batch.');

      const seenUids = new Set<string>();
      for (let i = 0; i < users.length; i++) {
        const u = users[i] as Record<string, unknown>;
        if (!u || typeof u.uid !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(u.uid)) {
          errors.push(`User entry #${i + 1} is missing a valid uid.`);
          break;
        }
        if (typeof u.email !== 'string' || !u.email.includes('@')) {
          errors.push(`User ${u.uid} is missing a valid email.`);
          break;
        }
        if (seenUids.has(u.uid)) {
          errors.push(`Duplicate user uid detected: ${u.uid}`);
          break;
        }
        seenUids.add(u.uid);
      }

      const seenTermIds = new Set<string>();
      for (let i = 0; i < terms.length; i++) {
        const t = terms[i] as Record<string, unknown>;
        if (!t || typeof t.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(t.id)) {
          errors.push(`Term entry #${i + 1} is missing a valid id.`);
          break;
        }
        if (typeof t.userId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(t.userId)) {
          errors.push(`Term ${t.id} is missing a valid userId.`);
          break;
        }
        if (!Array.isArray(t.courses)) {
          errors.push(`Term ${t.id} is missing a courses array.`);
          break;
        }
        if (seenTermIds.has(t.id)) {
          errors.push(`Duplicate term id detected: ${t.id}`);
          break;
        }
        seenTermIds.add(t.id);
      }

      const canonicalPayload = JSON.stringify({ snapshotUsers: users, snapshotTerms: terms });
      const checksum = crypto.createHash('sha256').update(canonicalPayload).digest('hex').slice(0, 24);

      res.json({
        valid: errors.length === 0,
        checksum,
        userCount: users.length,
        termCount: terms.length,
        errors,
      });
    } catch (err) {
      res.status(400).json({
        valid: false,
        errors: [err instanceof Error ? err.message : 'Unable to validate backup archive.'],
      });
    }
  });

  // Unknown /api/* routes always return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // --- Vite Middleware / Static Production Assets ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const message = err instanceof Error ? err.message : 'Internal server error.';
      res.status(500).json({ error: message });
      return;
    }
    res.status(500).send('Internal server error.');
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Folio GPA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
