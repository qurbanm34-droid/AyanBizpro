# Security Specification — IPKbizpro (Israr Business)

## Data Invariants
1. A user profile at `/users/{userId}` can only be read or written by the verified authenticated user matching `userId`.
2. Every business at `/businesses/{businessId}` must carry an immutable `ownerId` matching `request.auth.uid`.
3. Every subcollection document under `/businesses/{businessId}/*` must match both the parent business's `ownerId` and its own immutable `ownerId` and `businessId`.
4. Immutable ledger records (`/immutableLogs/{logId}` for stock movements & audit logs) can be created and read by the owner, never updated or deleted by clients.
5. Every `list` query explicitly evaluates `resource.data.ownerId == request.auth.uid` so no cross-tenant data scraping is possible.
6. Every string field and document ID is length-bounded and validated via `isValidId()`.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/u1` -> `PERMISSION_DENIED`
2. Cross-user read of `/businesses/b1` where `ownerId != auth.uid` -> `PERMISSION_DENIED`
3. Unverified email write to `/businesses/b1` (`email_verified == false`) -> `PERMISSION_DENIED`
4. Identity spoofing: creating `/businesses/b2` with `ownerId: "victimUid"` -> `PERMISSION_DENIED`
5. Shadow field injection: creating `/users/u1` with extra key `isAdmin: true` -> `PERMISSION_DENIED`
6. Poisoned ID: creating `/businesses/bad$id!@#` -> `PERMISSION_DENIED`
7. Oversized string: `name` of 5000 chars on `/businesses/b1` -> `PERMISSION_DENIED`
8. Mutating immutable `ownerId` on update of `/businesses/b1` -> `PERMISSION_DENIED`
9. Updating or deleting an immutable log in `/businesses/b1/immutableLogs/log1` -> `PERMISSION_DENIED`
10. Blank list query on `/businesses` without `ownerId == auth.uid` -> `PERMISSION_DENIED`
11. Orphaned record write to `/businesses/missing/records/r1` -> `PERMISSION_DENIED`
12. Value poisoning: invalid `costingMethod: "hack"` or `taxRate: "invalid"` -> `PERMISSION_DENIED`
