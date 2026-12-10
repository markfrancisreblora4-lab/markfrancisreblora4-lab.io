export async function safeParseJsonResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  const trimmed = rawText.trim();

  if (trimmed.startsWith('<') || contentType.includes('text/html')) {
    throw new Error(
      `API endpoint returned HTML (HTTP ${res.status}) instead of JSON. Please reload the app or ensure the backend server is active.`
    );
  }

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Request failed with HTTP ${res.status}.`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(`Invalid JSON response from server (HTTP ${res.status}).`);
  }
}

export async function validateBackupLocally(
  snapshotUsers: unknown[],
  snapshotTerms: unknown[]
): Promise<{
  valid: boolean;
  checksum: string;
  userCount: number;
  termCount: number;
  errors: string[];
}> {
  const errors: string[] = [];
  if (snapshotUsers.length > 200) {
    errors.push('Snapshot exceeds maximum of 200 user profiles per Firestore backup batch.');
  }
  if (snapshotTerms.length > 500) {
    errors.push('Snapshot exceeds maximum of 500 academic terms per Firestore backup batch.');
  }

  const seenUids = new Set<string>();
  for (let i = 0; i < snapshotUsers.length; i++) {
    const u = snapshotUsers[i] as Record<string, unknown>;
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
  for (let i = 0; i < snapshotTerms.length; i++) {
    const t = snapshotTerms[i] as Record<string, unknown>;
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

  const canonical = JSON.stringify({ snapshotUsers, snapshotTerms });
  let checksum = `bkp_${Date.now().toString(16)}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(canonical);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    checksum = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 24);
  }

  return {
    valid: errors.length === 0,
    checksum,
    userCount: snapshotUsers.length,
    termCount: snapshotTerms.length,
    errors,
  };
}
