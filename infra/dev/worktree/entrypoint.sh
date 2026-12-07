#!/usr/bin/env sh
# The dev image already bakes a complete node_modules tree, and Docker seeds
# content-addressed shared volumes from it, so there is nothing to install here.
# A dependency-manifest change automatically selects a new image and volume set.
#
# Containers start as root, then run their command as the host user so files
# written through the /workspace bind mount stay owned by that user. Linux and
# WSL hosts preserve container UIDs on bind mounts; other hosts pass UID 0 and
# keep running as root. Before dropping privileges, root-owned files left by
# earlier root containers return to the host user. VIRITURA_OWNED_PATHS lists
# writable Docker volumes and tmpfs mounts that the command also needs to own.
set -e

uid="${VIRITURA_HOST_UID:-0}"
gid="${VIRITURA_HOST_GID:-0}"

if [ "$uid" = 0 ] || [ "$(id -u)" != 0 ]; then
  echo "[viritura-dev] starting: $*"
  exec "$@"
fi

reown() {
  find "$@" \( ! -user "$uid" -o ! -group "$gid" \) -exec chown -h "$uid:$gid" {} +
}

# -xdev keeps the scan on the bind mount, skipping the shared read-only
# dependency volumes, Cargo target volume, and tmpfs caches mounted beneath it.
reown /workspace -xdev \( -name node_modules -o -name .git -o -name target \) -prune -o -uid 0
for path in ${VIRITURA_OWNED_PATHS:-}; do
  mkdir -p "$path"
  reown "$path"
done

export HOME=/tmp/viritura-home
mkdir -p "$HOME"
chown "$uid:$gid" "$HOME"

echo "[viritura-dev] starting as $uid:$gid: $*"
exec setpriv --reuid="$uid" --regid="$gid" --clear-groups "$@"
