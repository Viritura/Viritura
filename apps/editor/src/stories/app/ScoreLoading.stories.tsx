import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScoreLoading } from "../../components/ScoreLoading";

const meta = {
  title: "App/Score Loading",
  component: ScoreLoading,
  parameters: { layout: "fullscreen" },
  args: { label: "Opening a large orchestral score" },
} satisfies Meta<typeof ScoreLoading>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Opening: Story = {};
export const SwitchingView: Story = { args: { label: "Switching score view" } };
