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

The Live panel heading shows the session state:

- **Connecting**: the session is starting, or a guest is joining.
- **Live**: the host is waiting for others. A guest sees **Waiting for host**
  until the host connects.
- **Live · N connected**: other people have joined.
- **Reconnecting**: the connection dropped. Your local edits are kept.
- **Connection failed**: the panel names the likely cause, such as an
  unreachable relay, an ended session, or a network that blocks direct sync.
  Choose **Retry**.

To report a connection problem, select **Connection diagnostics** (the activity
icon beside **Leave**). It shows the transport, remote peer count, and
reconnect attempts.

### See who is here

Each participant has an avatar in their session color: a profile photo, an
initial, or a music symbol for an unnamed guest. Hover over or focus an avatar
to see
the person's name, role, and location in the score. As a guest, select your own
avatar to change your display name.

Other people's note-entry cursors appear on the score in their colors. Hover
over or focus a cursor to see whose it is. Select someone's avatar to jump to the
measure they are editing, or to the passage they are viewing if their cursor
is off screen.

The host page anchors the live session. Closing it ends the session for
everyone. Choose **Leave** when you are finished and remove the room link from
the address bar before sharing an unrelated browser URL.

For project history and inspecting revisions, see
[Viewing & Review](/docs/viewing-and-review#review-version-history). To connect
an external client to an open document, see [MCP](/docs/mcp).
