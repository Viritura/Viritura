import type { Dispatch, SetStateAction } from "react";
import { PanelColumns, PanelScrollArea, PanelSearchHeader, useBottomPanelLayout } from "@viritura/ui";
import { DndContext, closestCenter, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { panelStyle, SortablePaletteSection } from "../palette";
import type { PaletteSectionDefinition } from "./types";
import type { usePalettePanelState } from "./usePalettePanelState";

interface PalettePanelContentProps {
  categories: PaletteSectionDefinition[];
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  paletteOrder: string[];
  setPaletteOrder: (next: string[]) => void;
  openMap: Record<string, boolean>;
  setOpenMap: (next: Record<string, boolean>) => void;
  dismissedOpenRequests: Record<string, number>;
  setDismissedOpenRequests: Dispatch<SetStateAction<Record<string, number>>>;
  dndSensors: ReturnType<typeof usePalettePanelState>["dndSensors"];
  openSectionRequest?: { id: string; requestId: number } | null;
}

export function PalettePanelContent({
  categories,
  searchQuery,
  setSearchQuery,
  paletteOrder,
  setPaletteOrder,
  openMap,
  setOpenMap,
  dismissedOpenRequests,
  setDismissedOpenRequests,
  dndSensors,
  openSectionRequest,
}: PalettePanelContentProps) {
  const bottomLayout = useBottomPanelLayout();
  const allCategoryIds = categories.map((category) => category.id);
  const orderedIds = [
    ...paletteOrder.filter((id) => allCategoryIds.includes(id)),
    ...allCategoryIds.filter((id) => !paletteOrder.includes(id)),
  ];
  const byId = new Map(categories.map((category) => [category.id, category]));
  const visibleIds = orderedIds.filter((id) => byId.get(id)?.show);
  const anyOpen = visibleIds.some((id) => openMap[id] !== false);
  const handleToggleAll = () => {
    const next = { ...openMap };
    const target = !anyOpen;
    for (const id of allCategoryIds) next[id] = target;
    setOpenMap(next);
  };
  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = orderedIds.indexOf(String(active.id));
    const newIndex = orderedIds.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    setPaletteOrder(arrayMove(orderedIds, oldIndex, newIndex));
  };

  return (
    <div style={panelStyle}>
      <PanelSearchHeader
        value={searchQuery}
        onValueChange={setSearchQuery}
        placeholder="Search palettes..."
        searchLabel="Search palettes"
        anyOpen={anyOpen}
        onToggleAll={handleToggleAll}
        toggleLabel={anyOpen ? "Collapse all palette sections" : "Expand all palette sections"}
      />
      <PanelScrollArea>
        <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={visibleIds}
            strategy={bottomLayout ? rectSortingStrategy : verticalListSortingStrategy}
          >
            <PanelColumns>
              {visibleIds.map((id) => {
                const category = byId.get(id)!;
                const requestedOpen =
                  openSectionRequest?.id === category.id &&
                  openSectionRequest.requestId > (dismissedOpenRequests[category.id] ?? 0);
                return (
                  <SortablePaletteSection
                    key={category.id}
                    id={category.id}
                    title={category.title}
                    shortcut={category.shortcut}
                    open={requestedOpen || openMap[category.id] !== false}
                    onOpenChange={(open) => {
                      if (!open && requestedOpen && openSectionRequest) {
                        setDismissedOpenRequests({
                          ...dismissedOpenRequests,
                          [category.id]: openSectionRequest.requestId,
                        });
                      }
                      setOpenMap({ ...openMap, [category.id]: open });
                    }}
                  >
                    {category.render()}
                  </SortablePaletteSection>
                );
              })}
            </PanelColumns>
          </SortableContext>
        </DndContext>
      </PanelScrollArea>
    </div>
  );
}
