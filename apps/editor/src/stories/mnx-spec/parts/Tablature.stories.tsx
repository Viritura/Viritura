import type { Meta, StoryObj } from "@storybook/react-vite";
import { ScorePreview } from "../../storyFixtures/ScorePreview";
import tablatureMnx from "../../../../../../packages/format/fixtures/mnx/tablature.mnx?raw";

const meta: Meta = {
  title: "MNX Spec/Instruments & Parts/Tablature",
  component: ScorePreview,
};
export default meta;

export const NotationAndTab: StoryObj = {
  name: "Notation + TAB below",
  render: () => <ScorePreview mnxJson={tablatureMnx} />,
};
