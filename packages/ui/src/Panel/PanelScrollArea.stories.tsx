import { useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "../Button/Button";
import { PanelSearchHeader } from "../PanelSearchHeader";
import { SectionLabel } from "../SectionLabel/SectionLabel";
import { Panel, PanelFooter, PanelScrollArea } from "./Panel";

const FRAME_STYLE: CSSProperties = { position: "relative", width: 280, height: 360 };
const PANEL_STYLE: CSSProperties = { position: "absolute", inset: 0 };
const COLUMN_STYLE: CSSProperties = { display: "flex", flexDirection: "column", height: "100%", minHeight: 0 };
const ROW_STYLE: CSSProperties = {
  padding: "var(--space-2) var(--space-3)",
  borderRadius: "var(--radius-sm)",
  background: "color-mix(in srgb, var(--accent) 10%, transparent)",
  marginBottom: "var(--space-1)",
};

const meta: Meta<typeof PanelScrollArea> = {
  title: "UI Components/PanelScrollArea",
  component: PanelScrollArea,
  parameters: { layout: "centered" },
};
export default meta;

type Story = StoryObj<typeof PanelScrollArea>;

function AlignedPanel({ rows }: { rows: number }) {
  const [query, setQuery] = useState("");
  return (
    <div style={FRAME_STYLE}>
      <Panel side="left" width={280} style={PANEL_STYLE}>
        <div style={COLUMN_STYLE}>
          <PanelSearchHeader
            value={query}
            onValueChange={setQuery}
            placeholder="Search..."
            searchLabel="Search"
            anyOpen
            onToggleAll={() => undefined}
            toggleLabel="Collapse all sections"
          />
          <PanelScrollArea>
            <SectionLabel label="Items" />
            {Array.from({ length: rows }, (_, index) => (
              <div key={index} style={ROW_STYLE}>
                Item {index + 1}
              </div>
            ))}
          </PanelScrollArea>
          <PanelFooter>
            <Button fullWidth size="sm">
              Add item
            </Button>
          </PanelFooter>
        </div>
      </Panel>
    </div>
  );
}

/** Header, rows, and footer share one horizontal grid whether or not the body scrolls. */
export const Overflowing: Story = { render: () => <AlignedPanel rows={16} /> };

export const NotOverflowing: Story = { render: () => <AlignedPanel rows={3} /> };
