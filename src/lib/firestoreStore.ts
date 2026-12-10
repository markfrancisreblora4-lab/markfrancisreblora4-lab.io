import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  calculateTermMetrics,
  sanitizeCourseInput,
  type AcademicTerm,
  type AdvisorPlan,
  type DatabaseBackup,
  type UserProfile,
} from '../shared/gpa';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { safeParseJsonResponse, validateBackupLocally } from './apiClient';

const BOOTSTRAP_ADMIN_EMAIL = 'markfr2006@gmail.com';

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);

    let isBootstrapAdmin =
      Boolean(user.emailVerified) && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;

    if (!isBootstrapAdmin) {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        if (adminSnap.exists()) {
          isBootstrapAdmin = true;
        }
      } catch {
        // Non-admins cannot read another admin doc; own doc check is safe
      }
    }

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return {
        ...data,
        role: isBootstrapAdmin ? 'admin' : data.role,
      };
    }

    const rawName = (user.displayName || '').trim();
    const fallbackName = (user.email?.split('@')[0] || 'Student').trim() || 'Student';
    const newProfile: UserProfile = {
      uid: user.uid,
      email: (user.email || 'student@folio.edu').trim().slice(0, 254),
      displayName: (rawName || fallbackName).slice(0, 100),
      role: isBootstrapAdmin ? 'admin' : 'student',
      status: 'active',
      targetGpa: 3.7,
      totalCredits: 0,
      cumulativeGpa: 0,
      termCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userRef, newProfile);

    if (isBootstrapAdmin) {
      await setDoc(doc(db, 'admins', user.uid), {
        uid: user.uid,
        email: newProfile.email,
        grantedBy: user.uid,
        createdAt: serverTimestamp(),
      });
    }

    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserTerms(uid: string): Promise<AcademicTerm[]> {
  const path = 'terms';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as AcademicTerm);
    return items.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveUserTerm(
  uid: string,
  term: AcademicTerm,
  isNew: boolean
): Promise<AcademicTerm> {
  const safeId = sanitizeId(term.id, 'term');
  const path = `terms/${safeId}`;
  const cleanCourses = (term.courses || []).slice(0, 20).map((c, idx) => sanitizeCourseInput(c, idx));
  const metrics = calculateTermMetrics(cleanCourses);

  try {
    const termRef = doc(db, 'terms', safeId);

    if (isNew) {
      const payload = {
        id: safeId,
        userId: uid,
        name: (term.name || 'New Term').trim().slice(0, 80) || 'New Term',
        orderIndex: Math.max(0, Math.min(200, Number(term.orderIndex) || 0)),
        courses: cleanCourses,
        termGpa: metrics.termGpa,
        totalCredits: metrics.totalCredits,
        qualityPoints: metrics.qualityPoints,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(termRef, payload);
      return { ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    }

    try {
      await updateDoc(termRef, {
        name: (term.name || 'New Term').trim().slice(0, 80) || 'New Term',
        orderIndex: Math.max(0, Math.min(200, Number(term.orderIndex) || 0)),
        courses: cleanCourses,
        termGpa: metrics.termGpa,
        totalCredits: metrics.totalCredits,
        qualityPoints: metrics.qualityPoints,
        updatedAt: serverTimestamp(),
      });
    } catch (updateErr) {
      if (
        updateErr &&
        typeof updateErr === 'object' &&
        'code' in updateErr &&
        (updateErr as { code?: string }).code === 'not-found'
      ) {
        const payload = {
          id: safeId,
          userId: uid,
          name: (term.name || 'New Term').trim().slice(0, 80) || 'New Term',
          orderIndex: Math.max(0, Math.min(200, Number(term.orderIndex) || 0)),
          courses: cleanCourses,
          termGpa: metrics.termGpa,
          totalCredits: metrics.totalCredits,
          qualityPoints: metrics.qualityPoints,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(termRef, payload);
      } else {
        throw updateErr;
      }
    }

    return {
      ...term,
      id: safeId,
      userId: uid,
      courses: cleanCourses,
      termGpa: metrics.termGpa,
      totalCredits: metrics.totalCredits,
      qualityPoints: metrics.qualityPoints,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserTerm(termId: string): Promise<void> {
  const safeId = sanitizeId(termId, 'term');
  const path = `terms/${safeId}`;
  try {
    await deleteDoc(doc(db, 'terms', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncUserSummary(
  uid: string,
  cumulativeGpa: number,
  totalCredits: number,
  termCount: number,
  targetGpa: number
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      cumulativeGpa: Math.max(0, Math.min(4, cumulativeGpa)),
      totalCredits: Math.max(0, Math.min(500, totalCredits)),
      termCount: Math.max(0, Math.min(100, termCount)),
      targetGpa: Math.max(0, Math.min(4, targetGpa)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAdvisorPlans(uid: string): Promise<AdvisorPlan[]> {
  const path = 'advisorPlans';
  try {
    const q = query(collection(db, path), where('userId', '==', uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdvisorPlan);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdvisorPlan(uid: string, plan: AdvisorPlan): Promise<void> {
  const safeId = sanitizeId(plan.id, 'plan');
  const path = `advisorPlans/${safeId}`;
  try {
    await setDoc(doc(db, 'advisorPlans', safeId), {
      id: safeId,
      userId: uid,
      targetGpa: Math.max(0, Math.min(4, plan.targetGpa)),
      remainingTerms: Math.max(1, Math.min(16, Math.round(plan.remainingTerms))),
      creditsPerTerm: Math.max(1, Math.min(30, plan.creditsPerTerm)),
      focusNotes: (plan.focusNotes || '').slice(0, 500),
      feasibility: (plan.feasibility || 'Calculated').slice(0, 60),
      strategySummary: (plan.strategySummary || '').slice(0, 4000),
      termTargets: (plan.termTargets || []).slice(0, 16),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Admin Queries & Mutations ---
export async function adminListUsers(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateUserAccess(
  targetUid: string,
  email: string,
  role: 'student' | 'admin',
  status: 'active' | 'suspended'
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      role,
      status,
      updatedAt: serverTimestamp(),
    });

    const adminDocRef = doc(db, 'admins', targetUid);
    if (role === 'admin') {
      await setDoc(adminDocRef, {
        uid: targetUid,
        email: email.slice(0, 254),
        grantedBy: auth.currentUser?.uid || targetUid,
        createdAt: serverTimestamp(),
      });
    } else {
      try {
        await deleteDoc(adminDocRef);
      } catch {
        // Ignore if not present
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminListBackups(): Promise<DatabaseBackup[]> {
  const path = 'backups';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DatabaseBackup);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function serializePlainRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (v && typeof v === 'object' && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
      out[k] = (v as { toDate: () => Date }).toDate().toISOString();
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function adminCreateBackup(
  adminUid: string,
  adminEmail: string,
  note: string,
  idToken: string
): Promise<DatabaseBackup> {
  try {
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const termsSnap = await getDocs(query(collection(db, 'terms'), limit(500)));

    const snapshotUsers = usersSnap.docs.map((d) => serializePlainRecord(d.data() as Record<string, unknown>));
    const snapshotTerms = termsSnap.docs.map((d) => serializePlainRecord(d.data() as Record<string, unknown>));

    let validateJson: {
      valid: boolean;
      checksum?: string;
      errors?: string[];
    };
    try {
      const validateRes = await fetch('/api/backups/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ snapshotUsers, snapshotTerms }),
      });
      validateJson = await safeParseJsonResponse<{
        valid: boolean;
        checksum?: string;
        errors?: string[];
      }>(validateRes);
      if (!validateRes.ok || !validateJson.valid || !validateJson.checksum) {
        throw new Error(validateJson.errors?.[0] || 'Backup validation failed.');
      }
    } catch (apiErr) {
      const msg = apiErr instanceof Error ? apiErr.message : '';
      if (msg.includes('returned HTML')) {
        validateJson = await validateBackupLocally(snapshotUsers, snapshotTerms);
        if (!validateJson.valid) {
          throw new Error(validateJson.errors?.[0] || 'Backup validation failed.');
        }
      } else {
        throw apiErr;
      }
    }

    const checksum = validateJson.checksum || `bkp_${Date.now().toString(16)}`;
    const backupId = `bkp_${Date.now()}`;
    const backupDoc = {
      id: backupId,
      createdByUid: adminUid,
      createdByEmail: adminEmail.slice(0, 254),
      note: (note.trim() || 'Manual administrative snapshot').slice(0, 300),
      userCount: snapshotUsers.length,
      termCount: snapshotTerms.length,
      checksum,
      snapshotUsers,
      snapshotTerms,
      createdAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'backups', backupId), backupDoc);
    return {
      ...backupDoc,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'backups');
  }
}

export async function adminDeleteBackup(backupId: string): Promise<void> {
  const safeId = sanitizeId(backupId, 'bkp');
  try {
    await deleteDoc(doc(db, 'backups', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `backups/${safeId}`);
  }
}

export async function adminRestoreBackup(
  snapshotUsers: Record<string, unknown>[],
  snapshotTerms: Record<string, unknown>[],
  idToken: string
): Promise<{ restoredUsers: number; restoredTerms: number }> {
  let validateJson: { valid: boolean; errors?: string[] };
  try {
    const validateRes = await fetch('/api/backups/validate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ snapshotUsers, snapshotTerms }),
    });
    validateJson = await safeParseJsonResponse<{ valid: boolean; errors?: string[] }>(validateRes);
    if (!validateRes.ok || !validateJson.valid) {
      throw new Error(validateJson.errors?.[0] || 'Backup archive validation failed.');
    }
  } catch (apiErr) {
    const msg = apiErr instanceof Error ? apiErr.message : '';
    if (msg.includes('returned HTML')) {
      validateJson = await validateBackupLocally(snapshotUsers, snapshotTerms);
      if (!validateJson.valid) {
        throw new Error(validateJson.errors?.[0] || 'Backup archive validation failed.');
      }
    } else {
      throw apiErr;
    }
  }

  try {
    const existingUsersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const existingTermsSnap = await getDocs(query(collection(db, 'terms'), limit(500)));
    const existingUserIds = new Set(existingUsersSnap.docs.map((d) => d.id));
    const existingTermIds = new Set(existingTermsSnap.docs.map((d) => d.id));

    const ops: Array<{
      mode: 'set' | 'update';
      col: 'users' | 'terms';
      id: string;
      data: Record<string, unknown>;
    }> = [];

    for (const rawUser of snapshotUsers) {
      const uid = sanitizeId(String(rawUser.uid || ''), 'user');
      const exists = existingUserIds.has(uid);
      if (exists) {
        ops.push({
          mode: 'update',
          col: 'users',
          id: uid,
          data: {
            displayName: String(rawUser.displayName || 'Student').slice(0, 100),
            role: rawUser.role === 'admin' ? 'admin' : 'student',
            status: rawUser.status === 'suspended' ? 'suspended' : 'active',
            targetGpa: Number(rawUser.targetGpa) || 3.5,
            totalCredits: Number(rawUser.totalCredits) || 0,
            cumulativeGpa: Number(rawUser.cumulativeGpa) || 0,
            termCount: Number(rawUser.termCount) || 0,
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          mode: 'set',
          col: 'users',
          id: uid,
          data: {
            uid,
            email: String(rawUser.email || 'student@folio.edu').slice(0, 254),
            displayName: String(rawUser.displayName || 'Student').slice(0, 100),
            role: rawUser.role === 'admin' ? 'admin' : 'student',
            status: rawUser.status === 'suspended' ? 'suspended' : 'active',
            targetGpa: Number(rawUser.targetGpa) || 3.5,
            totalCredits: Number(rawUser.totalCredits) || 0,
            cumulativeGpa: Number(rawUser.cumulativeGpa) || 0,
            termCount: Number(rawUser.termCount) || 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    for (const rawTerm of snapshotTerms) {
      const id = sanitizeId(String(rawTerm.id || ''), 'term');
      const userId = sanitizeId(String(rawTerm.userId || ''), 'user');
      const rawCourses = Array.isArray(rawTerm.courses) ? rawTerm.courses : [];
      const courses = rawCourses.slice(0, 20).map((c, idx) => sanitizeCourseInput(c as Record<string, unknown>, idx));
      const metrics = calculateTermMetrics(courses);
      const exists = existingTermIds.has(id);

      if (exists) {
        ops.push({
          mode: 'update',
          col: 'terms',
          id,
          data: {
            name: String(rawTerm.name || 'Restored Term').slice(0, 80),
            orderIndex: Math.max(0, Math.min(200, Number(rawTerm.orderIndex) || 0)),
            courses,
            termGpa: metrics.termGpa,
            totalCredits: metrics.totalCredits,
            qualityPoints: metrics.qualityPoints,
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          mode: 'set',
          col: 'terms',
          id,
          data: {
            id,
            userId,
            name: String(rawTerm.name || 'Restored Term').slice(0, 80),
            orderIndex: Math.max(0, Math.min(200, Number(rawTerm.orderIndex) || 0)),
            courses,
            termGpa: metrics.termGpa,
            totalCredits: metrics.totalCredits,
            qualityPoints: metrics.qualityPoints,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      const chunk = ops.slice(i, i + 400);
      for (const op of chunk) {
        const ref = doc(db, op.col, op.id);
        if (op.mode === 'update') {
          batch.update(ref, op.data);
        } else {
          batch.set(ref, op.data);
        }
      }
      await batch.commit();
    }

    return {
      restoredUsers: snapshotUsers.length,
      restoredTerms: snapshotTerms.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'backups/restore');
  }
}
