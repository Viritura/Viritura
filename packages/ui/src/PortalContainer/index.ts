import { createContext } from "react";

/** Allows a live panel's overlays to render in its current window. */
export const PortalContainer = createContext<HTMLElement | undefined>(undefined);
