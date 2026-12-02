# Canvas Sharing Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement tasks with tests first. User approved design and requested execution.

**Goal:** Ship email invitations and shared canvas editing with actor-paid execution.
**Architecture:** Retain owner UID, store accepted editor UIDs and typed invitation records, centralize access predicates, separate job payer from canvas ownership. Reuse Server Actions, SMTP and existing graph reconciliation.
**Tech Stack:** Next.js, React, MongoDB native driver, Firebase, TypeScript, Node/tsx tests.
**Spec:** docs/superpowers/specs/2026-12-02-canvas-sharing-design.md

## Constraints
No real emails or paid API calls during verification. Do not use owner impersonation for execution or private assets. Do not commit or push unless requested. Preserve other tasks and existing changes.

## Review focus
Revocation races; forged IDs and unverified emails; payer identity across recovery; lost graph updates; output settlement from old jobs; SMTP failures and enumeration; existing owner behavior.

### Task 1: Membership and invitations
- [ ] Add failing unit tests for owner/editor/outsider access, verified matching-email acceptance, expiration, repeat accept, revoke and send failure.
- [ ] Add typed model/collection, owner management and member predicates, invitation service and Server Actions. Invitation tokens must be hashed; pending email grants no access.
- [ ] Reuse Firebase trusted email verification, keep invite URL through auth, and list pending invitations by authenticated verified email.
- [ ] Run tests. Confirm no real mail sent.

### Task 2: Shared canvas access
- [ ] Add tests for shared lists, editor graph writes, owner-only delete/member management, revoked access and per-user folder restrictions.
- [ ] Apply centralized access to project reads, graph commits, workspace, agent and media flows; preserve CAS and private assets.
- [ ] Ensure list DTO exposes owner/editor capability without leaking private account fields.
- [ ] Run affected tests and validate conflict behavior.

### Task 3: Actor-paid execution
- [ ] Add mocked two-user tests for payer billing/refund, shared job visibility, graph settlement, flow observer/recovery identity and cross-payer append rejection.
- [ ] Separate trusted canvas graph updates from persisted job payer; persist flow runner, prevent new payments after revocation and duplicate busy-node runs.
- [ ] Audit directors/backing records and private assets. Never remove private-resource guards without trusted canvas association.
- [ ] Verify run pre-save preserves concurrent graph updates and old completion cannot overwrite a newer job.

### Task 4: Share and invitation UI
- [ ] Reuse modal and header styles; separate new components in owning directories. Add top-right Share and owner invite/member management.
- [ ] Add pending invitation accept/decline surface after login and shared canvas list indicators and capability-aware controls.
- [ ] Keep viewport personal; reuse safe graph refresh rather than overwriting dirty local edits.
- [ ] Run UI/static checks and safe browser checks when available.

### Task 5: Verification and review
- [ ] Run all affected local tests, TypeScript, targeted lint and diff checks.
- [ ] Obtain independent review of access, payer isolation and invitation lifecycle; fix substantive findings with regression tests.
- [ ] Report exact implemented scope, verified tests and remaining blockers; do not claim live deployment.
