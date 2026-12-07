self.addEventListener("message", (event) => {
  const port = event.ports[0];
  if (event.data?.type !== "VIRITURA_COUNT_EDITOR_WINDOWS" || !port) return;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
      (clients) => {
        const senderId = event.source?.id;
        port.postMessage(clients.some((client) => client.id === senderId) ? clients.length : null);
      },
      (error) => {
        console.error("Could not check for other Viritura windows:", error);
        port.postMessage(null);
      },
    ),
  );
});
