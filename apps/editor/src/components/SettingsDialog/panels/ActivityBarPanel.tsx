import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Button, Checkbox, SettingsRow } from "@viritura/ui";
import { ACTIVITY_DEFINITIONS, type ActivityDefinition } from "../../activityRegistry";
import { useActivityBarItemsStore } from "../../../store/activityBarItemsStore";
import styles from "./ActivityBarPanel.module.css";

const byView = new Map(ACTIVITY_DEFINITIONS.map((item) => [item.view, item]));

interface ActivityRowProps {
  definition: ActivityDefinition;
  pinned: boolean;
  onPinnedChange: (pinned: boolean) => void;
}

function ActivityRow({ definition, pinned, onPinnedChange }: ActivityRowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: definition.view,
    disabled: { draggable: !pinned, droppable: !pinned },
  });
  const Icon = definition.icon;
  const dragStyle = { transform: CSS.Translate.toString(transform), transition };
  return (
    <div ref={setNodeRef} className={styles.row} style={dragStyle} data-dragging={isDragging || undefined}>
      <Checkbox
        checked={pinned}
        onChange={(event) => onPinnedChange(event.currentTarget.checked)}
        label={
          <span className={styles.option}>
            <Icon size={16} aria-hidden="true" />
            {definition.label}
          </span>
        }
      />
      {pinned && (
        <Button
          {...attributes}
          {...listeners}
          ref={setActivatorNodeRef}
          shape="icon"
          size="sm"
          variant="ghost"
          ariaLabel={`Reorder ${definition.label}`}
          className={styles.grip}
        >
          <GripVertical size={16} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export function ActivityBarPanel() {
  const order = useActivityBarItemsStore((s) => s.order);
  const hidden = useActivityBarItemsStore((s) => s.hidden);
  const setPinned = useActivityBarItemsStore((s) => s.setPinned);
  const moveActivity = useActivityBarItemsStore((s) => s.moveActivity);
  const reset = useActivityBarItemsStore((s) => s.reset);
  const pinned = order.filter((view) => !hidden.includes(view));
  const unpinned = order.filter((view) => hidden.includes(view));
  const isDefault = hidden.length === 0 && order.every((view, i) => view === ACTIVITY_DEFINITIONS[i]?.view);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  return (
    <>
      <SettingsRow
        layout="stacked"
        label="Activities"
        description="Drag the handles to set the order of pinned activities. Unpinned activities are listed below and stay available from the Jump Bar."
      >
        {({ labelId, descriptionId }) => (
          <div role="group" aria-labelledby={labelId} aria-describedby={descriptionId} className={styles.list}>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={({ active, over }) => {
                if (over) moveActivity(active.id, over.id);
              }}
            >
              <SortableContext items={pinned} strategy={verticalListSortingStrategy}>
                {[...pinned, ...unpinned].map((view) => {
                  const definition = byView.get(view);
                  return (
                    definition && (
                      <ActivityRow
                        key={view}
                        definition={definition}
                        pinned={!hidden.includes(view)}
                        onPinnedChange={(checked) => setPinned(view, checked)}
                      />
                    )
                  );
                })}
              </SortableContext>
            </DndContext>
          </div>
        )}
      </SettingsRow>
      <SettingsRow label="Restore defaults" description="Pin every activity and restore the original order.">
        {({ controlId, descriptionId }) => (
          <Button id={controlId} aria-describedby={descriptionId} disabled={isDefault} onClick={reset}>
            Restore defaults
          </Button>
        )}
      </SettingsRow>
    </>
  );
}
