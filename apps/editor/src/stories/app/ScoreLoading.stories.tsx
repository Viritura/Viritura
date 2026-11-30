import type { Meta, StoryObj } from "@storybook/react-vite";
import type { CSSProperties } from "react";
import { Button } from "@viritura/ui";
import { ScoreLoading } from "../../components/ScoreLoading";

const workspaceStyle: CSSProperties = { display: "flex", flexDirection: "column", height: "100vh" };
const canvasStyle: CSSProperties = { position: "relative", flex: 1 };

const meta = {
  title: "App/Score Loading",
  component: ScoreLoading,
  parameters: { layout: "fullscreen" },
  args: { label: "Opening a large orchestral score" },
  decorators: [
    (Story) => (
      <div style={workspaceStyle}>
        <Button>Select another score</Button>
        <div style={canvasStyle}>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof ScoreLoading>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Opening: Story = {};
export const SwitchingView: Story = { args: { label: "Switching score view" } };
