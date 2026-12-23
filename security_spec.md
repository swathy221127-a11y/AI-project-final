# Security Specification — OrderWise Assistant

## 1. Data Invariants
1. **Profile Isolation (PII)**: `users/{userId}` documents contain PII (`email`, `phone`, `shippingAddress`) and may only be read or written by the owning authenticated verified user (`request.auth.uid == userId`) or an admin (`isAdmin()`).
2. **No Self-Assigned Roles**: Users cannot assign themselves admin privileges via `users/{userId}` or `admins/{userId}`. Admin status requires either the verified bootstrapped admin email (`swathy221127@gmail.com` with `email_verified == true`) or a document in `admins/{uid}` created by an existing admin.
3. **Order Ownership & State Integrity**: Customers can create orders only with `customerId == request.auth.uid`, initial `status == 'confirmed'`, and `deliveryStatus == 'label_created'`. Customers cannot alter `totalAmount`, `customerId`, `orderNumber`, or set their own order to `shipped`/`delivered`. Customers may only transition a `confirmed` order to `cancelled`.
4. **Admin Fulfillment Control**: Only admins (`isAdmin()`) may advance orders through `processing`, `shipped`, `out_for_delivery`, `delivered`, or edit carrier/tracking fields.
5. **Notification Isolation**: `notifications/{notificationId}` documents are readable only by `userId == request.auth.uid` or `isAdmin()`. Customers may only toggle `read` on their own notifications and cannot tamper with `message`, `title`, `type`, or `userId`.
6. **Temporal Integrity & Path Hardening**: Every document ID path variable is validated with `isValidId()`, and `createdAt` / `updatedAt` timestamps must match `request.time`.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Shadow Field Injection on User Profile**: `{ uid, email, displayName, role: "admin", createdAt, updatedAt }` -> `PERMISSION_DENIED` (`hasOnly` rejects unknown field `role`).
2. **Self-Promotion in Admins Collection**: Unprivileged user attempts `create /admins/{myUid}` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Order Create**: Customer A creates order with `customerId: "customer_b_uid"` -> `PERMISSION_DENIED`.
4. **Status Shortcutting on Order Create**: Customer creates order with `status: "delivered"` -> `PERMISSION_DENIED`.
5. **Price Tampering on Order Update**: Customer updates existing order `totalAmount: 0.01` -> `PERMISSION_DENIED`.
6. **Terminal/Admin State Bypass**: Customer updates order `status: "shipped"` -> `PERMISSION_DENIED`.
7. **Unverified Admin Email Spoof**: Account with `email: "swathy221127@gmail.com"` and `email_verified: false` attempts admin read -> `PERMISSION_DENIED`.
8. **Cross-User PII Read**: Customer A attempts `get /users/{customer_b_uid}` -> `PERMISSION_DENIED`.
9. **Blanket Order List Scrape**: Customer A runs unfiltered `list /orders` without `where('customerId', '==', uid)` -> `PERMISSION_DENIED` (`resource.data.customerId == request.auth.uid` fails for other users' docs).
10. **ID Poisoning Attack**: Create `/orders/<1500-char-invalid-id>` -> `PERMISSION_DENIED` (`isValidId` rejects).
11. **Notification Content Tampering**: Customer updates notification `title: "Free Refund"` -> `PERMISSION_DENIED` (`affectedKeys().hasOnly(['read'])` rejects).
12. **Client Timestamp Forgery**: Create order with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
