import type { Meta, StoryObj } from "@storybook/react-vite";
import { GitHubSyncCard } from "../../components/modes/review/GitHubSyncCard";
import type { ProjectStatus } from "../../git";

const STATUS: ProjectStatus = {
  mode: "project",
  name: "String quartet",
  branch: "main",
  dirty: false,
  remoteUrl: "https://github.com/composer/string-quartet.git",
  aheadCount: 0,
  behindCount: 0,
  commitCount: 12,
};

const meta: Meta<typeof GitHubSyncCard> = {
  title: "App/GitHub Sync",
  component: GitHubSyncCard,
  decorators: [
    (Story) => (
      <div style={{ width: "100%", maxWidth: 360, padding: 14, boxSizing: "border-box" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    githubRepository: { fullName: "composer/string-quartet", htmlUrl: "https://github.com/composer/string-quartet" },
    status: STATUS,
    busy: false,
    onFetch: () => undefined,
    onPull: () => undefined,
    onPush: () => undefined,
    onDisconnect: () => undefined,
  },
};

export default meta;
type Story = StoryObj<typeof GitHubSyncCard>;

export const UpToDate: Story = {};
export const ReadyToPush: Story = { args: { status: { ...STATUS, aheadCount: 3 } } };
export const ReadyToPull: Story = { args: { status: { ...STATUS, behindCount: 2 } } };
export const Diverged: Story = { args: { status: { ...STATUS, aheadCount: 3, behindCount: 2 } } };
export const Syncing: Story = { args: { ...ReadyToPull.args, busy: true } };
