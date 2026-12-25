# DEUKER Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Organization Isolation**: A user can only read or write vehicles, inspections, reference scans, damages, test runs, annotations, settings, and audit logs belonging to an `organizations/{orgId}` where `/organizations/{orgId}/members/{request.auth.uid}` exists with `active == true`.
2. **Verified Identity & Anti-Spoofing**: All writes require `request.auth != null && request.auth.token.email_verified == true`. Creator fields (`createdBy`, `ownerId`, `actorId`) must equal `request.auth.uid`.
3. **Immutable History & Terminal Locking**: Completed inspections (`status == 'completed'`) and audit logs cannot be silently tampered with by non-admins; `createdAt`, `organizationId`, and `createdBy` are immutable after creation.
4. **PII Isolation**: User email addresses reside exclusively under `/users/{userId}/private/{docId}` readable only by `userId == request.auth.uid` or verified admin.
5. **No Self-Assigned Privilege Escalation**: Non-admins cannot grant themselves `admin` role in `/organizations/{orgId}/members/{userId}` on existing orgs they do not own.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Cross-tenant vehicle read (`orgB` member reading `organizations/orgA/vehicles/v1`) -> `PERMISSION_DENIED`.
2. Unverified email write (`email_verified: false` creating a vehicle) -> `PERMISSION_DENIED`.
3. Identity spoofing (`createdBy: "other_uid"` when creating an inspection) -> `PERMISSION_DENIED`.
4. Shadow/ghost field injection (`{ ...validVehicle, isAdmin: true }`) -> `PERMISSION_DENIED`.
5. Path ID poisoning (`vehicleId` containing invalid characters or > 128 chars) -> `PERMISSION_DENIED`.
6. Value poisoning (string field exceeding maxLength, e.g., 500-char license plate) -> `PERMISSION_DENIED`.
7. Timestamp forgery (client-provided `createdAt` not matching `request.time`) -> `PERMISSION_DENIED`.
8. Immutability violation (changing `createdBy` or `organizationId` during vehicle update) -> `PERMISSION_DENIED`.
9. Terminal state bypass (inspector modifying an already `completed` inspection) -> `PERMISSION_DENIED`.
10. PII leak (non-owner reading `/users/victimUid/private/info`) -> `PERMISSION_DENIED`.
11. Audit log tampering (updating or deleting `/organizations/{orgId}/auditLogs/{logId}`) -> `PERMISSION_DENIED`.
12. Role escalation (viewer updating their own `members/{uid}` doc to `role: "admin"`) -> `PERMISSION_DENIED`.
