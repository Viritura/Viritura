import { useState, type CSSProperties } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ListRow } from "../ListRow/ListRow";
import { VirtualList } from "./VirtualList";

const FRAME_STYLE: CSSProperties = { display: "flex", flexDirection: "column", width: 320, height: 420 };

interface Row {
  id: string;
  label: string;
  detail: boolean;
}

const ROWS: Row[] = Array.from({ length: 10_000 }, (_, index) => ({
  id: `row-${index}`,
  label: `Finding ${index + 1}`,
  detail: index % 7 === 0,
}));

const meta: Meta<typeof VirtualList<Row>> = {
  title: "UI Components/VirtualList",
  component: VirtualList,
  parameters: { layout: "centered" },
};
export default meta;

type Story = StoryObj<typeof VirtualList<Row>>;

function MixedHeights() {
  const [selected, setSelected] = useState<string>();
  return (
    <div style={FRAME_STYLE}>
      <VirtualList
        aria-label="Findings"
        items={ROWS}
        getKey={(row) => row.id}
        estimateSize={(row) => (row.detail ? 56 : 28)}
        renderItem={(row) => (
          <ListRow density="compact" selected={selected === row.id} onClick={() => setSelected(row.id)}>
            {row.label}
            {row.detail && (
              <>
                <br />
                Taller row measured after it renders
              </>
            )}
          </ListRow>
        )}
      />
    </div>
  );
}

/** Ten thousand rows with mixed heights; only the rows near the viewport are mounted. */
export const TenThousandRows: Story = { render: () => <MixedHeights /> };
