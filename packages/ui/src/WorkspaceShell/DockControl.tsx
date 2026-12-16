import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ExternalLink, PanelsTopLeft } from "lucide-react";
import { DockMoveMenu } from "./DockMoveMenu";
import { useDockDrag, type DockControlProps } from "./useDockDrag";
import type { DockStepDirection } from "./dockOrder";

const STEP_ICONS: Record<DockStepDirection, typeof ArrowUp> = {
  up: ArrowUp,
  down: ArrowDown,
  left: ArrowLeft,
  right: ArrowRight,
};

export function DockControl(props: DockControlProps) {
  const { label, side, steps, onMove, onPopOut, slots = [] } = props;
  const currentSlot = slots.find(({ current }) => current);
  const dragProps = useDockDrag(props);
  const items = [
    ...slots.map((slot) => ({
      label: `Dock in ${slot.label}`,
      icon: <PanelsTopLeft size={16} />,
      current: slot.current,
      onSelect: slot.onSelect,
    })),
    ...steps.map(({ label: stepLabel, direction, target }, index) => {
      const Icon = STEP_ICONS[direction];
      return {
        label: stepLabel,
        icon: <Icon size={16} />,
        separatorBefore: index === 0,
        onSelect: () => onMove(target),
      };
    }),
    ...(onPopOut
      ? [
          {
            label: "Open in separate window",
            icon: <ExternalLink size={16} />,
            separatorBefore: true,
            onSelect: onPopOut,
          },
        ]
      : []),
  ];

  return (
    <DockMoveMenu
      label={label}
      side={currentSlot?.side ?? side}
      currentSide={currentSlot ? null : side}
      onMoveSide={(target) => onMove({ side: target })}
      triggerProps={dragProps}
      items={items}
    />
  );
}
