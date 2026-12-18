# Collaboration

**Live** collaboration lets people edit the same document together through a
shared capability link.

## Start a live session

Open a versioned project, choose the Live button near the bottom of the Activity
Bar, and select **Start live session**. Viritura creates a capability link and
copies it when clipboard access is available.

Anyone with the link can join without creating an account. Share it only with
people who should be able to edit the document.

## During collaboration

Document edits and collaborator presence update in real time.

### Connection status

The Live panel heading shows the session's state:

- **Connecting** while the session starts or a guest joins.
- **Live** while the host waits for others, with the reminder that anyone with
  the link can edit. A guest sees **Waiting for host** until the host connects.
- **Live · N connected** once other people have joined.
- **Reconnecting** after a dropped connection. Your local edits are kept while
  Viritura tries again.
- **Connection failed**, with the likely cause, such as an unreachable relay,
  a session that has ended, or a network that blocks direct sync. Choose
  **Retry** to try again.

Select **Connection diagnostics**, the activity icon beside **Leave**, to
show technical details, including the transport, the number of remote peers,
and reconnect attempts. These help when reporting a connection problem.

### See who is here

Each participant appears as an avatar in their own session color: a profile
photo, the initial of their name, or a music symbol for an unnamed guest.
Hover over or focus an avatar to see the person's name, whether they are the
host or a guest, and where they are working in the score. As a guest, select
your own avatar to change your display name.

Other people's note-entry cursors appear on the score in their colors. Hover
over or focus a cursor to see whose it is. To go to where someone is working,
select their avatar: Viritura moves to the measure they are editing, or to the
part of the score they are viewing when their cursor is off screen.

The host page anchors the live session. Closing it ends the session for
everyone. Choose **Leave** when you are finished and remove the room link from
the address bar before sharing an unrelated browser URL.

For project history and inspecting revisions, see
[Viewing & Review](/docs/viewing-and-review#review-version-history). To connect
an external client to an open document, see [MCP](/docs/mcp).
