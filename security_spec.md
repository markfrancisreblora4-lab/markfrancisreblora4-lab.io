# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Privilege Integrity**: A student creating `/users/{userId}` can never assign themselves `role: "admin"` or `status: "suspended"` unless they are already a verified admin or match the bootstrapped admin email with `email_verified == true`.
2. **PII Protection**: User profile records (`/users/{userId}`) contain email addresses and academic metrics and are strictly readable only by the profile owner or an admin (`isOwner(userId) || isAdmin()`). Blanket `isSignedIn()` reads and unscoped list queries are prohibited.
3. **Referential Integrity on Terms & Plans**: Every `/terms/{termId}` and `/advisorPlans/{planId}` document must belong to an existing user in `/users/{userId}` and must match `request.auth.uid` on creation (unless created/restored by an admin).
4. **Immutable Audit Fields**: `uid`, `userId`, `createdAt`, `createdByUid` cannot be changed after creation, and all `createdAt` / `updatedAt` timestamps must strictly equal `request.time`.
5. **Bounded Payloads**: Strings enforce strict `size()` limits, path IDs match `^[a-zA-Z0-9_\-]+$`, and arrays (`courses`, `snapshotUsers`, `snapshotTerms`, `termTargets`) enforce explicit maximum sizes.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. Unauthenticated read/write on `/users/{userId}` or `/terms/{termId}`.
2. Self-elevation on user registration: `{ uid: caller, email: "student@uni.edu", role: "admin", status: "active", ... }`.
3. Student updating own `role` or `status`: `update({ role: "admin", updatedAt: serverTimestamp() })`.
4. Shadow/ghost field injection on `/terms/{termId}`: `{ ..., isOfficialTranscript: true }`.
5. Email spoofing without verification: `request.auth.token.email == "markfr2006@gmail.com"` with `email_verified: false`.
6. Cross-user term creation: Student A creating `/terms/term1` with `userId: "studentB"`.
7. Cross-user query scraping: Student A listing `/terms` without `where('userId', '==', studentA)`.
8. Backdated/forged timestamp: `createdAt: Timestamp.fromMillis(1000)` instead of `request.time`.
9. Oversized ID poisoning: Creating `/terms/${"a".repeat(200)}`.
10. Unbounded array injection: Creating `/terms/term1` with 25 courses (`> 20` limit).
11. Student reading or creating `/backups/{backupId}` or `/admins/{userId}`.
12. Mutating immutable `userId` or `createdAt` on `/terms/{termId}` update.
