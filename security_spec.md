# DrixGO Firestore Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Capacity Integrity (Zero Overbooking)**: Every `taxis/{taxiId}` document MUST satisfy `occupiedSeats >= 0 && occupiedSeats <= capacity && availableSeats == (capacity - occupiedSeats)`.
2. **Pre-Booking Availability Gate**: Creating a `bookings/{bookingId}` document MUST verify `exists(taxis/{taxiId})`, `isOnline == true`, `acceptingRequests == true`, `verificationStatus == 'approved'`, and `availableSeats >= seatsRequested`.
3. **PII Isolation**: `users/{userId}` and `driverDocuments/{docId}` are strictly readable only by the owning UID or verified admin (`email_verified == true`). Public taxi discovery (`taxis/{taxiId}`) excludes driver emails, phone numbers, and licence IDs.
4. **Privilege Escalation Prevention**: Users cannot self-assign `role: 'admin'` on creation or modify `role` / `status` on update. Drivers cannot self-approve `verificationStatus` on `taxis/{taxiId}` or `reviewStatus` on `driverDocuments/{docId}`.
5. **Terminal State Locking**: Once a booking reaches `completed`, `rejected`, `cancelled`, or `expired`, non-admin users cannot alter its status, fare, or occupancy fields (only post-trip rating is allowed on `completed` trips).
6. **Immutable Audit Trail**: `auditLogs/{logId}` is strictly append-only; `update` and `delete` are permanently denied.
7. **Temporal Integrity**: `createdAt` on create and `updatedAt` on update MUST equal server `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Yield PERMISSION_DENIED)
1. **Self-Admin Escalation**: `POST /users/{uid}` with `{ role: "admin", ... }` by non-admin.
2. **PII Snooping**: `GET /users/{otherUid}` by signed-in non-admin user.
3. **Ghost Shadow Field**: `PATCH /users/{uid}` injecting `{ displayName: "Ok", isSuperAdmin: true }`.
4. **Capacity Overflow Attack**: `PATCH /taxis/{taxiId}` with `{ capacity: 15, occupiedSeats: 16, availableSeats: -1 }`.
5. **Desynced Available Seats**: `PATCH /taxis/{taxiId}` with `{ capacity: 15, occupiedSeats: 14, availableSeats: 5 }`.
6. **Driver Self-Approval**: `PATCH /taxis/{taxiId}` by driver changing `verificationStatus: "approved"`.
7. **Booking a Full Taxi**: `POST /bookings/{id}` referencing a taxi where `availableSeats == 0`.
8. **Spoofing Passenger UID**: `POST /bookings/{id}` where `passengerUid != request.auth.uid`.
9. **Terminal Trip Tampering**: `PATCH /bookings/{id}` changing `status: "cancelled"` on an already `"completed"` trip.
10. **Unverified Admin Email Spoof**: Request with admin email claim but `email_verified: false`.
11. **Audit Log Deletion**: `DELETE /auditLogs/{logId}` by any user (including admin).
12. **ID Poisoning**: Creating a document with a 500-character or `../evil` path ID.
