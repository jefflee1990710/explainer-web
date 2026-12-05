# Canvas sharing feedback and trackpad navigation

- Approved: create the invitation before returning; schedule SMTP with Next.js `after()`, then settle `sending` to `pending` or `send_failed`. Do not claim delivery in the creation toast.
- Show loading until invitation creation completes; refresh delivery status while sending; show failed invitations with a retry action. Retain server-side ownership, quota, token and revocation checks.
- Use the existing dependency-injected sharing service and an optional background scheduler. Keep synchronous execution available for existing service consumers/tests; the Server Action always supplies `after`.
- Alternative: a durable mail queue provides retries but is outside this small change. Bare fire-and-forget is unsafe on Vercel and is not used.
- Trackpad fix: contain horizontal browser overscroll only while the canvas is mounted. Prevent unconsumed horizontal wheel defaults inside the canvas without stopping React Flow propagation; preserve pinch and nested scrolling.
- No deployment or unrelated changes. Native macOS history gestures require manual browser verification.
