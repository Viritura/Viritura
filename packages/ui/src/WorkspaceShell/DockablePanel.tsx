import { cloneElement, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { createPortal } from "react-dom";
import type { PanelProps, PanelSide } from "../Panel/Panel";
import { PanelDockControls, PanelDockResize } from "../Panel/dockControls";
import { PortalContainer } from "../PortalContainer";
import { DockControl } from "./DockControl";
import type { DockDragPreview } from "./dockDrop";
import type { DockTarget, dockSteps } from "./dockOrder";
import styles from "./WorkspaceShell.module.css";

interface DockablePanelProps {
  id: string;
  panel: ReactElement<PanelProps>;
  side: PanelSide;
  frameStyle: CSSProperties;
  collapsed: boolean;
  resize: React.ContextType<typeof PanelDockResize>;
  allowPopout: boolean;
  steps: ReturnType<typeof dockSteps>;
  onMove: (id: string, target: DockTarget) => void;
  onPreview: (preview: DockDragPreview | null) => void;
  onPoppedOut: (id: string, poppedOut: boolean) => void;
}

interface PanelWindow {
  window: Window;
  body: HTMLElement;
}

function prepareWindow(popup: Window, source: Document, title: string): () => void {
  const target = popup.document;
  target.title = title;
  target.body.style.margin = "0";
  const base = target.createElement("base");
  base.href = source.baseURI;
  target.head.append(base);
  const copies = new Map<Element, Node>();
  const updateStyles = () => {
    const stylesheets = Array.from(source.head.querySelectorAll('style, link[rel="stylesheet"]'));
    for (const [original, copy] of copies) {
      if (stylesheets.includes(original)) continue;
      copy.parentNode?.removeChild(copy);
      copies.delete(original);
    }
    for (const original of stylesheets) {
      const existing = copies.get(original);
      if (original.tagName === "STYLE" && existing) existing.textContent = original.textContent;
      if (existing) continue;
      const copy = target.importNode(original, true);
      target.head.append(copy);
      copies.set(original, copy);
    }
  };
  const updateTheme = () => {
    const theme = source.documentElement.getAttribute("data-theme");
    if (theme === null) target.documentElement.removeAttribute("data-theme");
    else target.documentElement.setAttribute("data-theme", theme);
  };
  updateStyles();
  updateTheme();
  const stylesObserver = new MutationObserver(updateStyles);
  const themeObserver = new MutationObserver(updateTheme);
  stylesObserver.observe(source.head, { childList: true, subtree: true, characterData: true });
  themeObserver.observe(source.documentElement, { attributeFilter: ["data-theme"] });
  return () => {
    stylesObserver.disconnect();
    themeObserver.disconnect();
  };
}

export function DockablePanel({
  id,
  panel,
  side,
  frameStyle,
  collapsed,
  resize,
  allowPopout,
  steps,
  onMove,
  onPreview,
  onPoppedOut,
}: DockablePanelProps) {
  const slot = useRef<HTMLDivElement>(null);
  const [host] = useState(() => (typeof document === "undefined" ? null : document.createElement("div")));
  const [popup, setPopup] = useState<PanelWindow | null>(null);
  const [blocked, setBlocked] = useState(false);
  const label = panel.props.dockLabel ?? "panel";

  useLayoutEffect(() => {
    if (!host) return;
    if (!popup) {
      slot.current?.append(host);
      return;
    }
    const { window: panelWindow, body } = popup;
    body.append(host);
    const disposeStyles = prepareWindow(panelWindow, document, `${label} | Viritura`);
    const redock = () => setPopup(null);
    const closePopup = () => panelWindow.close();
    panelWindow.addEventListener("pagehide", redock);
    window.addEventListener("pagehide", closePopup);
    // Some browsers do not dispatch pagehide when the popup is closed.
    const check = window.setInterval(() => {
      if (panelWindow.closed) redock();
    }, 500);
    onPoppedOut(id, true);
    return () => {
      window.clearInterval(check);
      panelWindow.removeEventListener("pagehide", redock);
      window.removeEventListener("pagehide", closePopup);
      disposeStyles();
      closePopup();
      onPoppedOut(id, false);
    };
  }, [host, id, label, onPoppedOut, popup]);

  function popOut() {
    if (!host) return;
    const next = window.open("", "_blank", `popup,width=${Math.max(panel.props.width, 360)},height=640`);
    setBlocked(!next);
    if (next) setPopup({ window: next, body: next.document.body });
  }

  const controls = popup ? (
    <button type="button" className={styles.returnToEditor} onClick={() => setPopup(null)}>
      Return to editor
    </button>
  ) : (
    <>
      <DockControl
        id={id}
        label={label}
        side={side}
        steps={steps}
        onMove={(target) => onMove(id, target)}
        onPreview={onPreview}
        onPopOut={allowPopout ? popOut : undefined}
      />
      {blocked && <span role="alert">Allow pop-ups to open this panel in a separate window.</span>}
    </>
  );
  const content = (
    <PortalContainer.Provider value={popup?.body}>
      <PanelDockControls.Provider value={controls}>
        <PanelDockResize.Provider value={popup ? false : resize}>
          {cloneElement(panel, {
            side,
            shellStyle: {
              position: "absolute",
              // Keep top explicit so clearing the bottom resize preview restores it.
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              ...(side === "bottom" || popup ? { width: "auto" } : {}),
            },
          })}
        </PanelDockResize.Provider>
      </PanelDockControls.Provider>
    </PortalContainer.Provider>
  );
  // Keep the portal target stable so docking does not remount editors or discard drafts.
  return (
    <>
      <div
        ref={slot}
        style={frameStyle}
        hidden={popup !== null || collapsed}
        data-workspace-panel={id}
        data-dock-item={popup || collapsed ? undefined : id}
        data-side={side}
      >
        {!host && content}
      </div>
      {host && createPortal(content, host)}
    </>
  );
}
