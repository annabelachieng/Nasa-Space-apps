# Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and its subcollections (`craftProgress`, `missionLogs`, `customCrafts`, `chatMessages`) is strictly owned by `userId` (`request.auth.uid == userId` with `request.auth.token.email_verified == true`).
2. `ownerId` / `uid` is immutable after creation and must always equal `userId` and `request.auth.uid`.
3. `createdAt` and `updatedAt` timestamps must equal `request.time` on creation, `updatedAt` must equal `request.time` on update, and `createdAt` is immutable.
4. Subcollection writes (`craftProgress`, `missionLogs`, `customCrafts`, `chatMessages`) require the parent `/users/{userId}` document to exist.
5. Every document ID (`userId`, `craftId`, `logId`, `configId`, `messageId`) must match `^[a-zA-Z0-9_-]{1,128}$`.
6. Every string and array field has strict explicit bounds and strict key allowlists (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update).
7. Collection `list` rules explicitly enforce `resource.data.ownerId == request.auth.uid` on subcollections and deny `list` on `/users`.

## 2. Dirty Dozen Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: Read `/users/alice` with `auth = null`.
2. **Unverified email spoofing**: Create `/users/alice` with `email_verified: false`.
3. **Cross-user profile read (PII leak)**: User `bob` reads `/users/alice`.
4. **Users collection enumeration**: Authenticated user lists `/users`.
5. **Identity spoofing on create**: User `bob` creates `/users/bob/craftProgress/voyager-1` with `ownerId: "alice"`.
6. **Shadow field injection on create**: User `alice` creates `/users/alice` with extra ghost field `isAdmin: true`.
7. **Shadow field injection on update**: User `alice` updates `/users/alice` attempting to mutate `uid` or `createdAt` or add `role: "admin"`.
8. **Invalid ID poisoning**: User `alice` creates `/users/alice/craftProgress/bad:id$123` (fails `isValidId`).
9. **Array overflow / type poisoning**: User `alice` writes `partsVisited` with 17 items or non-string element `[123]`.
10. **Client-forged timestamp**: User `alice` writes `updatedAt: new Date(0)` instead of `serverTimestamp()`.
11. **Orphaned subcollection write**: User `alice` writes `/users/alice/missionLogs/log1` before `/users/alice` exists.
12. **Oversized string DoS**: User `alice` writes `chatMessages` `text` exceeding 8000 characters.
