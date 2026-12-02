# Canvas sharing and co-editing design

## Requested outcome

Each canvas has a top-right Share button. The owner enters an email and sends an invitation. Existing users explicitly accept and then see the same canvas in their list. New users receive a registration invitation and see the pending request after registering and logging in. The person who starts generation pays with their own credits (explicitly selected by the user).

## Roles and trust boundaries

Retain CanvasProject.clerkUserId as owner. Add accepted editor UIDs; pending invitations never grant access. Editors can view and edit the shared graph and execute with their own wallet. Only the owner can delete the canvas, invite, revoke invitations and remove editors. Personal folders, private libraries and private agent conversations remain personal. Shared graph assets and results are visible to accepted members; removing a member cannot recall files already downloaded or public Blob URLs.

Use a typed invitation collection, normalized email, random token stored as a hash, expiry, inviter, status and accepted UID. Accept requires a verified Firebase email matching the invitation and an explicit action, never a GET. Existing and new users use the same acceptance path. Duplicate acceptance is idempotent; revoked or expired invitations fail. Use existing SMTP, report send failures, escape email HTML and rate-limit invites. Do not expose account existence.

## Access and execution

Centralize member read/edit and owner-management filters. Recheck membership in mutations, not only in the UI. Member revocation blocks subsequent access and new paid submissions. Continue settlement/refunds for previously accepted jobs using persisted trusted job identity.

CanvasJob.clerkUserId remains payer. Canvas updates use the trusted canvas association, not payer-as-owner. Scope shared job visibility to an authorized canvas. A flow persists its initiator/payer; observers and recovery cannot change who pays. Do not permit one payer to append work to another payer's active flow. Guard duplicate runs and stale job completion. Never impersonate the owner to access private character or backing-video services.

Reuse delta/CAS merging for shared graph writes and refreshes. Run pre-save must not overwrite another editor's graph. Shared backing director records require trusted canvas/node associations; editable IDs are not authorization.

## UI

Share dialog follows existing modal styling and lives beside canvas components. Owner sees email entry, pending invitations and accepted members with revoke/remove controls; editors see read-only membership information. Canvas list distinguishes shared projects and suppresses owner-only controls. Pending invitations appear after login on the canvas landing experience, including users arriving without the email link. Sign-in and registration preserve invitation destination.

## Delivery and verification

No paid provider calls in development. Test with mocked two-user scenarios: invitation lifecycle, verified email mismatch, revocation races, shared reads/edits, owner-only management, member-paid run and refunds, flow recovery identity, concurrent changes, private asset isolation and SMTP failures. Browser verification covers Share placement, invite dialog, pending request and shared list using safe fixtures.

This is shared editing, not cursor-presence/CRDT collaboration. Polling may use existing graph reconciliation; viewport stays personal.
