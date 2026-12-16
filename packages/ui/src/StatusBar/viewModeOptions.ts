import { Columns2, File, LayoutTemplate, MoveHorizontal, Rows2 } from "lucide-react";

export const PAGE_VIEW_OPTIONS = [
  { value: "page", label: "Page", icon: File },
  { value: "spread", label: "Spread", icon: Rows2 },
  { value: "spread-h", label: "Spread (H)", icon: Columns2 },
] as const;

export const HORIZON_VIEW_OPTION = { value: "horizon", label: "Horizon", icon: MoveHorizontal } as const;
export const RESPONSIVE_VIEW_OPTION = { value: "responsive", label: "Responsive", icon: LayoutTemplate } as const;
