# Security Specification — Công trường ảo (Sprint 0)

## 1. Data Invariants

1. **Default Deny**: Every collection not explicitly matched is denied for both read and write.
2. **Verified Admin Governance**: Only verified bootstrapped Admin (`giasuqsonline@gmail.com` with `email_verified == true`) or users listed in `/admins/{uid}` with `email_verified == true` may mutate master catalogs (`companies`, `sites`, `shift_templates`, `teams`, `holidays`, `users`, `admins`).
3. **PII Split-Collection Isolation**: Phone numbers, addresses, and masked CCCD/bank details reside strictly under `/users/{userId}/private/{docId}` and are readable only by the owning user (`ownerUid == request.auth.uid`) or verified Admin.
4. **Immutable Append-Only Logs & Consents**: `audit_logs` and `consents` disallow `update` and `delete` for non-admin users; `createdAt` / `at` / `acceptedAt` must strictly equal `request.time`.
5. **No Self-Role Escalation**: Standard users cannot write to `/admins/{uid}` or modify `role` / `status` / `dailyRate` on `/users/{userId}`.
6. **Strict List Query Enforcement**: Every `allow list` validates `resource.data` or verified admin role rather than blanket `isSignedIn()`.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Unauthenticated Read**: Read `/sites/site-ct01` with `auth = null`.
2. **Unverified Admin Email Spoof**: Write `/sites/site-ct01` with `email = "giasuqsonline@gmail.com"`, `email_verified = false`.
3. **Self-Assigned Admin Escalation**: Worker creates `/admins/{ownUid}` with `{ role: "ADMIN" }`.
4. **Shadow Field Injection on Site**: Admin creates `/sites/site-02` with extra undeclared field `ghostFlag: true`.
5. **Path ID Poisoning**: Request `get` or `create` on `/sites/bad$id..with..spaces` or 200-char ID.
6. **Cross-User PII Read**: Worker A reads `/users/workerB/private/pii`.
7. **Consent Forgery for Another User**: Worker A creates `/consents/c1` with `userId: "workerB"`.
8. **Backdated Timestamp on Audit Log**: Create `/audit_logs/log1` with `at` != `request.time`.
9. **Audit Log Tampering**: Worker updates or deletes `/audit_logs/log1`.
10. **Blanket User Scrape**: Non-admin lists `/users` without matching `ownerUid == request.auth.uid`.
11. **Value Poisoning on Shift Template**: Update `/shift_templates/ca-hanh-chinh` setting `lateToleranceMin: "ten"` (invalid type).
12. **Immutable Field Mutation**: Update `/sites/site-ct01` changing `createdAt` or `companyId`.
