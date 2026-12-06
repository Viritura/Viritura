# Collaborative History and Attribution

> **Status:** Proposed. Nothing in this plan is implemented. It connects three shipped systems: live collaboration ([collaboration-system.md](../spec/collaboration-system.md)), Git-backed versioning ([git-versioning.md](git-versioning.md)), and the MCP relay ([mcp-integration.md](../spec/mcp-integration.md)).

## Goal

Live collaborators, MCP agents, and saved versions should share one answer to three questions: who changed what, what the change looks like, and where it is permanently recorded. Git stores the durable history and attribution, so Viritura does not build a second history database.

## Responsibilities

| Concern                               | Owner                        | Notes                                                                                          |
| ------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------- |
| Live score state and per-user undo    | Yjs                          | Unchanged. Remote edits stay out of local undo.                                                |
| Contribution capture during a session | The host's editor tab        | Maps Yjs client IDs to reported identities and records run boundaries.                         |
| Durable history, authorship, recovery | Git through `isomorphic-git` | Private draft ref while editing; normal commits on the project branch after Save.              |
| Visual comparison                     | Review diff engine           | One surface for MCP proposals, version comparison, pulls, restores, and per-contributor views. |
| Agent edits                           | MCP proposals                | Validated, attributed to the approving user with the agent as co-author.                       |

## Decisions

These were settled before writing the plan. Changing one requires revisiting the dependent phases.

1. **Identity is trusted as reported.** Participants report their identity through awareness. The host decides whom to admit and is responsible for that trust. Git authorship is best-effort attribution, not proof of identity; commits are not signed by contributors. Server-mediated verification would require routing edits through the server, which conflicts with the peer-to-peer transport.
2. **Commit email uses noreply addresses.** Use the GitHub noreply address (`<id>+<login>@users.noreply.github.com`) when the account is linked to GitHub, otherwise a Viritura noreply address. Using a real account email is a later explicit opt-in.
3. **Attribution tracking requires a Git project.** Standalone files and sessions without a versioned project behave as they do today.
4. **Only the host writes Git history.** Guests see save status. If the host disconnects, recording pauses visibly; no other participant takes over.
5. **Rooms auto-accept MCP proposals.** Connecting an MCP client to a room tab counts as consent. Room-level review of proposals is deferred. This changes the current per-connection auto-accept rule and must be documented in [mcp-integration.md](../spec/mcp-integration.md) when implemented.
6. **Agent identity comes from the relay, not the agent.** The relay attaches the OAuth client ID (server-issued, user-approved) and client name (self-reported at registration) to forwarded calls.
7. **Room admission is advisory.** The host chooses "signed-in users only" or "guests require approval". The secret room ID remains the access boundary (see [Room admission](#room-admission)).
8. **No host capacity limit.** Revisit only with real usage data.

## Attribution model

| Change                           | Git author     | Git committer | Trailers                                  |
| -------------------------------- | -------------- | ------------- | ----------------------------------------- |
| Host edits                       | Host           | Host          | None                                      |
| Signed-in guest edits            | Guest          | Host          | None                                      |
| User-accepted MCP proposal       | Approving user | Host          | `Co-authored-by: <agent>`                 |
| Mixed or anonymous-guest changes | Host           | Host          | `Viritura-Contributors:` listing everyone |

- `Co-authored-by` is reserved for agent-assisted changes.
- Anonymous guests are never Git authors. They appear only in `Viritura-Contributors`, labeled as guests.
- Each finalized commit carries `Viritura-Save: <id>` so History can group the commits of one Save.
- The agent's co-author address is derived from its OAuth client ID under the Viritura noreply domain. History marks the client name as self-reported; users may rename a connected client in the MCP panel.

## Phases

Phases 1 and 2 deliver value on their own and do not depend on live sessions. Phases 3 to 6 form the attribution pipeline. Phase 7 depends on phase 3.

### 1. Shared change model

- Define an actor (`human` or `agent`; user ID; display name; noreply email; guest flag; for agents, client ID and approving user).
- Define a change record (ID, actor, base revision, affected measures, source: `live`, `mcp`, `restore`, or `pull`).
- Add the noreply email to the awareness identity for signed-in users.
- No UI changes.

### 2. Unified review surface

- Extract the diff pane from `ReviewView` into a reusable component that accepts before and after scores, a summary, attribution, and actions.
- Replace the raw patch dialog and metrics-only dialog for MCP proposals with it. Large scores render only the affected measure range.
- Reuse it for Pull previews and the planned Restore workflow in [git-versioning.md](git-versioning.md).
- Works without Git and without a live session.

### 3. Contribution capture

The host maps every applied change to a contributor.

- **Client ownership.** Awareness state is keyed by the Yjs client ID, so the host maps client IDs to reported identities. Keep the mapping after a participant leaves.
- **Author markers.** Each local write transaction also updates a small per-client entry in a dedicated Yjs map. Yjs updates do not record who deleted content; the marker ensures even deletion-only transactions contain an insert owned by the author.
- **Transaction authors.** After each transaction, compare `transaction.beforeState` and `transaction.afterState` to find the client IDs that wrote content. One author attributes the transaction; several authors (for example, an offline peer reconnecting with merged state) make it a shared change.
- **Run boundaries.** A run ends when a transaction's author differs from the current run, after 60 seconds without edits, or when an MCP proposal is accepted (always its own run).
- **Boundary snapshots.** When a boundary is detected, retain the editor's score from before that transaction was applied. The editor's score is immutable with structural sharing, so retaining a reference is cheap; serialize only when writing a draft commit.
- Edits are ordered as the host applied them. That order is a valid result of the CRDT merge.

### 4. Private draft history

- Write each finished run as a commit to a private ref, `refs/viritura/session/<session-id>`, never pushed. Author and trailers follow the attribution model.
- Idle snapshots are run boundaries, so idle auto-commits land here rather than on the project branch. This replaces the planned `[auto]` commits on the branch and most of their squash workflow.
- Keep at most 50 draft commits per session by merging the oldest adjacent runs with the same attribution.
- On reopening a project with leftover draft refs, offer recovery. Delete draft refs older than 14 days.
- A draft ref blocks Pull, like unsaved edits.

### 5. Save finalization

1. Fix the current score revision. Edits arriving during Save start the next batch.
2. Compact the draft commits:
   - Merge consecutive runs with the same attribution.
   - Never reorder runs by different authors. `Alice, Bob, Alice` stays three commits; History groups them visually.
   - Keep each accepted MCP proposal as its own commit so its co-author is accurate.
   - Merge runs below a size threshold into a shared commit.
3. Write the finalized commits on the project branch. The host is the committer of every commit.
4. Delete the draft ref only after the branch update succeeds. A failed Save keeps the draft history recoverable.
5. Broadcast the save status and resulting commit to guests through awareness.

Only private draft history is rewritten. Published history is never rewritten.

`isomorphic-git` does not garbage-collect, so compaction reduces the visible history but not disk usage. Add a storage compaction command later if measurements show a problem.

### 6. History and review grouping

- Show each Save as one expandable entry, with contributors and an agent badge. Expanding it lists the commits in order, each with a visual before and after.
- Add contributor filters. Shared commits are listed under "several contributors", not assigned to one person.
- "Everything Alice changed" combines the diffs of her commits rather than filtering a combined diff, so elements touched by several people are not double-counted.
- Label names as reported by the participant.

### 7. MCP in rooms

- The relay attaches `{ clientId, clientName, approvedByUserId }` outside the tool arguments, so an agent cannot alter it.
- Accepted proposals carry the agent and approving user into the change record and end the current run.
- The host's tab publishes an awareness entry for the agent, linked to the approving user, focused on the measures it last read or proposed. The entry disappears when the MCP session ends.
- Proposals auto-accept in rooms (decision 5). A host-controlled room switch and shared proposal review can be added later.
- Later: bounded MCP read tools for listing versions and summarizing differences between two versions, and Restore as a reviewed proposal that appends a commit.

### Room admission

The host chooses the admission mode when starting a room. Enforcement is advisory:

- Room IDs carry 80 bits of entropy. With the signaling limit of 4,096 active topics, a random guess finds an active room with probability about 3 × 10<sup>-21</sup>; guessing is not a practical threat.
- The practical risk is a forwarded link. Anyone with the link can join while the room is active and can read the late-join snapshot from `GET /live/room/{roomId}/snapshot` without signing in.
- Clients show the host's chosen mode and identify signed-in versus guest participants. A later control may let the host ask a participant to leave; like admission, it is advisory.
- Enforced admission would need a host-issued room key that encrypts both Yjs traffic and the server snapshot. That is deferred.

## Testing

- Attribution: concurrent edits from several clients, deletion-only edits, reconnecting peers with merged state, and anonymous guests.
- Compaction: same-author runs merge; interleaved authors are never reordered; MCP commits stay separate.
- Recovery: a crash during Save, a reload with leftover draft refs, and expired draft cleanup.
- Agent attribution: the relay-supplied client ID produces the expected co-author trailer, independent of tool arguments.
- Performance: draft commit time, Save time, and repository growth on a large score such as Rhapsody, with several participants.

## Not in scope

- Cryptographic verification of contributor identity or contributor-signed commits.
- Server-mediated edit routing or a headless agent room participant.
- Server-side Git operations.
- Per-user branches for live edits. Branches remain for deliberate alternatives.
- Music-aware merge between branches.
- Rewriting published history.

## Completion criteria

- One review surface serves MCP proposals, version comparisons, pulls, and restores.
- Every Save made during a live session credits human authors and agent co-authors as described in the attribution model.
- Idle snapshots go to private draft history, which can be recovered after a reload and is compacted on Save.
- History shows each Save as one grouped entry with per-contributor views.
- Guests see agent activity and save status.
