import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Menu, X } from 'lucide-react';
import {
  calculateCumulativeMetrics,
  calculateTermMetrics,
  type AcademicTerm,
  type AdvisorPlan,
  type CourseEntry,
  type UserProfile,
} from './shared/gpa';
import { auth, logOut, signInWithGoogle } from './lib/firebase';
import {
  deleteUserTerm,
  ensureUserProfile,
  fetchAdvisorPlans,
  fetchUserTerms,
  saveAdvisorPlan,
  saveUserTerm,
  syncUserSummary,
} from './lib/firestoreStore';
import { GpaLedgerView } from './components/GpaLedgerView';
import { HistoryView } from './components/HistoryView';
import { TargetAdvisorView } from './components/TargetAdvisorView';
import { ApiExplorerView } from './components/ApiExplorerView';
import { AdminConsoleView } from './components/AdminConsoleView';

type AppView = 'calculator' | 'history' | 'advisor' | 'api' | 'admin';

const GUEST_STORAGE_KEY = 'folio_gpa_guest_terms_v1';
const GUEST_TARGET_KEY = 'folio_gpa_guest_target_v1';

function buildDefaultGuestTerms(): AcademicTerm[] {
  const sampleCourses: CourseEntry[] = [
    {
      id: 'crs_sample_1',
      code: 'CS 201',
      title: 'Data Structures & Algorithms',
      credits: 4,
      grade: 'A',
      includeInGpa: true,
      isRepeated: false,
    },
    {
      id: 'crs_sample_2',
      code: 'MATH 240',
      title: 'Multivariable Calculus',
      credits: 4,
      grade: 'A-',
      includeInGpa: true,
      isRepeated: false,
    },
    {
      id: 'crs_sample_3',
      code: 'ECON 102',
      title: 'Macroeconomic Principles',
      credits: 3,
      grade: 'B+',
      includeInGpa: true,
      isRepeated: false,
    },
  ];
  const metrics = calculateTermMetrics(sampleCourses);
  return [
    {
      id: 'term_fall_2026',
      userId: 'guest',
      name: 'Fall 2026',
      orderIndex: 0,
      courses: sampleCourses,
      termGpa: metrics.termGpa,
      totalCredits: metrics.totalCredits,
      qualityPoints: metrics.qualityPoints,
    },
  ];
}

function loadGuestTerms(): AcademicTerm[] {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return buildDefaultGuestTerms();
    const parsed = JSON.parse(raw) as AcademicTerm[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    return buildDefaultGuestTerms();
  } catch {
    return buildDefaultGuestTerms();
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('calculator');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [terms, setTerms] = useState<AcademicTerm[]>(() => loadGuestTerms());
  const [activeTermId, setActiveTermId] = useState<string>(() => loadGuestTerms()[0]?.id || 'term_fall_2026');
  const [targetGpa, setTargetGpa] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(GUEST_TARGET_KEY));
      return Number.isFinite(saved) && saved >= 0 && saved <= 4 ? saved : 3.7;
    } catch {
      return 3.7;
    }
  });
  const [savedPlans, setSavedPlans] = useState<AdvisorPlan[]>([]);

  const [isLoadingCloud, setIsLoadingCloud] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [authError, setAuthError] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  const dirtyTermIdsRef = useRef<Set<string>>(new Set());
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestTermsRef = useRef<AcademicTerm[]>(terms);
  const latestTargetRef = useRef<number>(targetGpa);

  latestTermsRef.current = terms;
  latestTargetRef.current = targetGpa;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 3500);
  }, []);

  const loadCloudDataForUser = useCallback(async (user: User) => {
    setIsLoadingCloud(true);
    setAuthError('');
    try {
      const profile = await ensureUserProfile(user);
      setUserProfile(profile);
      if (typeof profile.targetGpa === 'number') {
        setTargetGpa(profile.targetGpa);
      }

      const cloudTerms = await fetchUserTerms(user.uid);
      if (cloudTerms.length > 0) {
        setTerms(cloudTerms);
        setActiveTermId(cloudTerms[0].id);
      } else {
        // Migrate guest terms on first sign-in
        const guest = loadGuestTerms();
        const migrated: AcademicTerm[] = [];
        for (let i = 0; i < guest.length; i++) {
          const t = guest[i];
          const newId = `term_${Date.now()}_${i}`;
          const saved = await saveUserTerm(
            user.uid,
            { ...t, id: newId, userId: user.uid, orderIndex: i },
            true
          );
          migrated.push(saved);
        }
        setTerms(migrated);
        if (migrated[0]) setActiveTermId(migrated[0].id);

        const summary = calculateCumulativeMetrics(migrated);
        await syncUserSummary(
          user.uid,
          summary.cumulativeGpa,
          summary.totalGpaCredits,
          migrated.length,
          profile.targetGpa ?? 3.7
        );
      }

      const plans = await fetchAdvisorPlans(user.uid);
      setSavedPlans(plans);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to load account records.');
    } finally {
      setIsLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void loadCloudDataForUser(user);
      } else {
        setUserProfile(null);
        setSavedPlans([]);
        const guest = loadGuestTerms();
        setTerms(guest);
        setActiveTermId(guest[0]?.id || '');
        setView((curr) => (curr === 'admin' ? 'calculator' : curr));
      }
    });
    return unsubscribe;
  }, [loadCloudDataForUser]);

  // Persist guest changes to localStorage
  useEffect(() => {
    if (!firebaseUser) {
      try {
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(terms));
        localStorage.setItem(GUEST_TARGET_KEY, String(targetGpa));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [terms, targetGpa, firebaseUser]);

  // Debounced Firestore sync (1s) to respect quota efficiency
  const scheduleCloudSync = useCallback(
    (termIdsToSave: string[]) => {
      if (!firebaseUser || userProfile?.status === 'suspended') return;
      for (const id of termIdsToSave) {
        dirtyTermIdsRef.current.add(id);
      }

      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }

      syncTimerRef.current = setTimeout(async () => {
        const ids = Array.from(dirtyTermIdsRef.current);
        dirtyTermIdsRef.current.clear();
        if (ids.length === 0 && !firebaseUser) return;

        setIsSyncing(true);
        try {
          const currentTerms = latestTermsRef.current;
          for (const id of ids) {
            const term = currentTerms.find((t) => t.id === id);
            if (term) {
              await saveUserTerm(firebaseUser.uid, term, false);
            }
          }
          const summary = calculateCumulativeMetrics(currentTerms);
          await syncUserSummary(
            firebaseUser.uid,
            summary.cumulativeGpa,
            summary.totalGpaCredits,
            currentTerms.length,
            latestTargetRef.current
          );
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Cloud sync failed.');
        } finally {
          setIsSyncing(false);
        }
      }, 1000);
    },
    [firebaseUser, userProfile?.status]
  );

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    }
  };

  const handleSignOut = async () => {
    setAuthError('');
    await logOut();
    setView('calculator');
    showToast('Signed out.');
  };

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const handleAddTerm = async (name: string) => {
    const newId = `term_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newTerm: AcademicTerm = {
      id: newId,
      userId: firebaseUser?.uid || 'guest',
      name: name.trim().slice(0, 80) || 'New Term',
      orderIndex: terms.length,
      courses: [],
      termGpa: 0,
      totalCredits: 0,
      qualityPoints: 0,
    };

    const nextTerms = [...terms, newTerm];
    setTerms(nextTerms);
    setActiveTermId(newId);

    if (firebaseUser && userProfile?.status !== 'suspended') {
      setIsSyncing(true);
      try {
        await saveUserTerm(firebaseUser.uid, newTerm, true);
        const summary = calculateCumulativeMetrics(nextTerms);
        await syncUserSummary(
          firebaseUser.uid,
          summary.cumulativeGpa,
          summary.totalGpaCredits,
          nextTerms.length,
          targetGpa
        );
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to save new term.');
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const handleRenameTerm = (termId: string, name: string) => {
    const cleanName = name.trim().slice(0, 80);
    if (!cleanName) return;
    setTerms((prev) =>
      prev.map((t) => (t.id === termId ? { ...t, name: cleanName } : t))
    );
    scheduleCloudSync([termId]);
  };

  const handleDeleteTerm = async (termId: string) => {
    if (terms.length <= 1) return;
    const nextTerms = terms.filter((t) => t.id !== termId);
    setTerms(nextTerms);
    if (activeTermId === termId && nextTerms[0]) {
      setActiveTermId(nextTerms[0].id);
    }

    if (firebaseUser && userProfile?.status !== 'suspended') {
      setIsSyncing(true);
      try {
        await deleteUserTerm(termId);
        const summary = calculateCumulativeMetrics(nextTerms);
        await syncUserSummary(
          firebaseUser.uid,
          summary.cumulativeGpa,
          summary.totalGpaCredits,
          nextTerms.length,
          targetGpa
        );
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to delete term.');
      } finally {
        setIsSyncing(false);
      }
    }
  };

  const handleUpdateTermCourses = (termId: string, courses: CourseEntry[]) => {
    const metrics = calculateTermMetrics(courses);
    setTerms((prev) =>
      prev.map((t) =>
        t.id === termId
          ? {
              ...t,
              courses,
              termGpa: metrics.termGpa,
              totalCredits: metrics.totalCredits,
              qualityPoints: metrics.qualityPoints,
            }
          : t
      )
    );
    scheduleCloudSync([termId]);
  };

  const handleUpdateTargetGpa = (val: number) => {
    setTargetGpa(val);
    scheduleCloudSync([]);
  };

  const handleSaveAdvisorPlan = async (plan: AdvisorPlan) => {
    if (!firebaseUser) return;
    await saveAdvisorPlan(firebaseUser.uid, { ...plan, userId: firebaseUser.uid });
    const refreshed = await fetchAdvisorPlans(firebaseUser.uid);
    setSavedPlans(refreshed);
  };

  const navItems = useMemo(() => {
    const base: Array<{ id: AppView; label: string }> = [
      { id: 'calculator', label: 'Calculator' },
      { id: 'history', label: 'History' },
      { id: 'advisor', label: 'Advisor' },
      { id: 'api', label: 'API' },
    ];
    if (userProfile?.role === 'admin') {
      base.push({ id: 'admin', label: 'Admin' });
    }
    return base;
  }, [userProfile?.role]);

  return (
    <div className="min-h-screen flex flex-col text-[#F0F6FC]">
      {/* Variation 3 Glass Header */}
      <header className="bg-[#161B22]/85 backdrop-blur-md border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-[1520px] mx-auto px-5 sm:px-8 lg:px-10 h-[68px] flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => setView('calculator')}
            className="font-editorial text-[1.35rem] font-extrabold tracking-tight text-white flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2EA043] rounded"
          >
            <span
              aria-hidden="true"
              className="w-3.5 h-3.5 rounded-[2px] bg-[#2EA043] shadow-[0_0_10px_#2EA043] shrink-0"
            />
            Folio GPA
          </button>

          {/* Zone 2: Nav Dock */}
          <nav
            className="hidden md:flex items-center gap-1.5 bg-[#0D1117]/80 p-1 rounded-md border border-white/10"
            aria-label="Primary"
          >
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`font-mono text-xs px-4 py-1.5 rounded transition-colors whitespace-nowrap shrink-0 border ${
                    active
                      ? 'text-white bg-[#21262D] border-white/10 font-bold'
                      : 'text-[#8B949E] border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {!authReady ? (
              <span className="font-mono text-xs text-[#8B949E] whitespace-nowrap">Loading...</span>
            ) : firebaseUser ? (
              <button
                type="button"
                onClick={handleSignOut}
                title={`Signed in as ${firebaseUser.email || 'Account'}`}
                className="font-mono text-xs text-[#8B949E] px-3.5 py-1.5 rounded border border-white/10 bg-[#161B22] hover:text-white hover:border-[#8B949E] transition-colors whitespace-nowrap shrink-0"
              >
                Sign Out ({userProfile?.displayName?.split(' ')[0] || 'Account'})
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="font-mono text-xs font-bold text-white bg-[#238636] border border-[#56D364] rounded px-4 py-1.5 hover:bg-[#2EA043] shadow-[0_0_14px_rgba(46,160,67,0.15)] transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 text-[#8B949E] hover:text-white"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <nav className="md:hidden border-t border-white/10 bg-[#161B22] px-4 py-3 flex flex-wrap gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id);
                  setMobileNavOpen(false);
                }}
                className={`font-mono px-3 py-1.5 text-xs rounded border whitespace-nowrap ${
                  view === item.id
                    ? 'bg-[#21262D] text-white border-white/15 font-bold'
                    : 'text-[#8B949E] bg-[#0D1117] border-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1520px] w-full mx-auto px-5 sm:px-8 lg:px-10 py-8">
        {authError && (
          <div className="mb-6 p-4 border border-[#F85149]/30 bg-[#F85149]/10 text-[#F0F6FC] text-sm rounded-lg flex items-center justify-between gap-4">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError('')}
              className="font-mono text-xs font-medium text-[#F85149] underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {toastMessage && (
          <div className="mb-6 p-3 border border-[#2EA043]/40 bg-[#238636]/15 text-[#56D364] font-mono text-xs font-medium rounded-lg">
            {toastMessage}
          </div>
        )}

        {userProfile?.status === 'suspended' ? (
          <section className="bg-[#161B22] border border-[#F85149]/30 rounded-lg p-8 max-w-xl mx-auto text-center">
            <h1 className="font-editorial text-2xl font-bold text-white mb-2">
              Account Suspended
            </h1>
            <p className="text-sm text-[#8B949E] mb-6">
              Your Folio GPA account ({userProfile.email}) has been suspended by an administrator. Please contact your academic administrator to restore access.
            </p>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-4 py-2 font-mono text-xs font-bold bg-[#21262D] border border-white/15 text-white rounded hover:bg-[#30363D]"
            >
              Sign Out
            </button>
          </section>
        ) : isLoadingCloud ? (
          <div className="space-y-6 animate-pulse">
            <div className="h-44 bg-[#161B22] border border-white/10 rounded-lg" />
            <div className="h-80 bg-[#161B22] border border-white/10 rounded-lg" />
          </div>
        ) : (
          <>
            {view === 'calculator' && (
              <GpaLedgerView
                terms={terms}
                activeTermId={activeTermId}
                targetGpa={targetGpa}
                isSignedIn={Boolean(firebaseUser)}
                isSyncing={isSyncing}
                onSelectTerm={setActiveTermId}
                onAddTerm={handleAddTerm}
                onRenameTerm={handleRenameTerm}
                onDeleteTerm={handleDeleteTerm}
                onUpdateTermCourses={handleUpdateTermCourses}
                onUpdateTargetGpa={handleUpdateTargetGpa}
                onSignInPrompt={handleSignIn}
              />
            )}

            {view === 'history' && (
              <HistoryView
                terms={terms}
                isSignedIn={Boolean(firebaseUser)}
                onSelectTermInEditor={(termId) => {
                  setActiveTermId(termId);
                  setView('calculator');
                }}
                onSignInPrompt={handleSignIn}
              />
            )}

            {view === 'advisor' && (
              <TargetAdvisorView
                terms={terms}
                targetGpa={targetGpa}
                isSignedIn={Boolean(firebaseUser)}
                savedPlans={savedPlans}
                getIdToken={getIdToken}
                onSavePlan={handleSaveAdvisorPlan}
                onSignInPrompt={handleSignIn}
              />
            )}

            {view === 'api' && <ApiExplorerView getIdToken={getIdToken} />}

            {view === 'admin' && userProfile?.role === 'admin' && (
              <AdminConsoleView
                currentUser={userProfile}
                getIdToken={getIdToken}
                onDataRestored={async () => {
                  if (firebaseUser) {
                    await loadCloudDataForUser(firebaseUser);
                  }
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Fixed-Style Dark Footer */}
      <footer className="border-t border-white/10 bg-[#0D1117] mt-10">
        <div className="max-w-[1520px] mx-auto px-5 sm:px-8 lg:px-10 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#8B949E]">
          <p className="font-editorial font-semibold text-white">
            Folio GPA · US 4.0 Plus/Minus Academic Ledger
          </p>
          <div className="font-mono text-[11px] flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => setView('api')}
              className="hover:text-white hover:underline transition-colors"
            >
              REST API & Cloud SSL
            </button>
            <span aria-hidden="true">·</span>
            <span>Secured with Firebase Authentication & Cloud Firestore</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
