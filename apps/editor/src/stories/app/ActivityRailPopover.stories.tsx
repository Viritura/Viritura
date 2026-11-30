import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Radio } from "lucide-react";
import { ActivityRailPopover } from "../../components/ActivityRailPopover";

function RailPopoverDemo({ initiallyOpen, active }: { initiallyOpen: boolean; active: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", height: 320, padding: 16 }}>
      <ActivityRailPopover
        open={open}
        onOpenChange={setOpen}
        label={active ? "Live session, open panel" : "Start live session"}
        active={active}
        icon={<Radio size={20} aria-hidden="true" />}
        panelLabel="Example panel"
      >
        <p style={{ margin: 12, maxWidth: 280 }}>Panel content opens to the right of the activity rail.</p>
      </ActivityRailPopover>
    </div>
  );
}

const meta: Meta<typeof RailPopoverDemo> = {
  title: "App/Activity Rail Popover",
  component: RailPopoverDemo,
  args: { initiallyOpen: false, active: false },
};

export default meta;

export const Closed: StoryObj<typeof RailPopoverDemo> = {};

export const OpenActive: StoryObj<typeof RailPopoverDemo> = {
  args: { initiallyOpen: true, active: true },
  name: "Open (active)",
};
