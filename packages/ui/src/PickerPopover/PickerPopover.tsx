import {
  useContext,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check } from "lucide-react";
import { ListRow } from "../ListRow/ListRow";
import { PortalContainer } from "../PortalContainer";
import { SearchInput } from "../SearchInput/SearchInput";
import { Text } from "../Text/Text";
import { isPickerNavigationKey, nextPickerFocus, PICKER_SEARCH_THRESHOLD } from "./pickerNavigation";
import styles from "./PickerPopover.module.css";

export interface PickerSearch {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  /** Search placeholder, e.g. "Search scores…". */
  readonly placeholder: string;
  /** Unfiltered option count. The field appears only for lists longer than eight. */
  readonly itemCount: number;
}

type PickerPopoverName =
  | {
      /** Visible heading that also names the popover. */
      readonly title: string;
      readonly ariaLabel?: never;
    }
  | {
      readonly title?: never;
      /** Accessible name when the popover has no visible heading. */
      readonly ariaLabel: string;
    };

export type PickerPopoverProps = PickerPopoverName & {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Trigger control, usually a `SelectTrigger`. */
  readonly trigger: ReactElement;
  /** Accessible name of the option list. */
  readonly listLabel: string;
  readonly search?: PickerSearch;
  /** `PickerGroup`, `PickerOption`, and `PickerEmpty` children. */
  readonly children: ReactNode;
  /** Settings below the list, usually one or more `PickerSection`s. */
  readonly footer?: ReactNode;
};

const OPTION_SELECTOR = '[role="option"]:not(:disabled)';

/**
 * PickerPopover — the one shell for choosing an item from a popover list
 * (score, file, follow source). It owns padding, width, search placement,
 * focus rings, grouping, and keyboard behavior so pickers cannot drift apart:
 * there is deliberately no `className` on any part.
 *
 * Keyboard: Arrow keys move between options (ArrowDown from the search field
 * enters the list, ArrowUp from the first option returns), Home/End jump to
 * the ends, and Enter in a non-empty search chooses the first match. Key
 * presses stop at the popover so typing never reaches host shortcuts.
 */
export function PickerPopover({
  open,
  onOpenChange,
  trigger,
  title,
  ariaLabel,
  listLabel,
  search,
  children,
  footer,
}: PickerPopoverProps) {
  const portal = useContext(PortalContainer);
  const titleId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const showSearch = search !== undefined && search.itemCount > PICKER_SEARCH_THRESHOLD;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const list = listRef.current;
    if (!list) return;
    const options = Array.from(list.querySelectorAll<HTMLElement>(OPTION_SELECTOR));
    const inSearch = showSearch && event.target === searchRef.current;
    if (event.key === "Enter" && inSearch) {
      if (!search.value.trim()) return;
      event.preventDefault();
      options[0]?.click();
      return;
    }
    if (!isPickerNavigationKey(event.key)) return;
    const index = options.indexOf(event.target as HTMLElement);
    if (!inSearch && index < 0) return;
    const next = nextPickerFocus(event.key, inSearch ? null : index, options.length, showSearch);
    if (next === null) return;
    event.preventDefault();
    if (next === "search") searchRef.current?.focus();
    else options[next]?.focus();
  };

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal container={portal}>
        <Popover.Content
          className={styles.content}
          aria-label={title === undefined ? ariaLabel : undefined}
          aria-labelledby={title === undefined ? undefined : titleId}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onKeyDown={onKeyDown}
        >
          {title !== undefined && (
            <Text variant="control" as="h2" id={titleId} className={styles.title}>
              {title}
            </Text>
          )}
          {showSearch && (
            <div className={styles.search}>
              <SearchInput
                ref={searchRef}
                value={search.value}
                onValueChange={search.onValueChange}
                placeholder={search.placeholder}
                size="sm"
                autoFocus
              />
            </div>
          )}
          <div ref={listRef} className={styles.list} role="listbox" aria-label={listLabel}>
            {children}
          </div>
          {footer !== undefined && <div className={styles.footer}>{footer}</div>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export interface PickerGroupProps {
  /** Group heading. Omit for a leading group such as a "none" choice. */
  readonly label?: string;
  readonly children: ReactNode;
}

/** A run of options, separated from the previous group by a hairline. */
export function PickerGroup({ label, children }: PickerGroupProps) {
  const labelId = useId();
  return (
    <div className={styles.group} role="group" aria-labelledby={label === undefined ? undefined : labelId}>
      {label !== undefined && (
        <div id={labelId} className={styles.label}>
          {label}
        </div>
      )}
      {children}
    </div>
  );
}

export interface PickerOptionProps {
  readonly selected?: boolean;
  readonly onSelect: () => void;
  /** Secondary text under the name, such as a folder or instrument count. */
  readonly detail?: ReactNode;
  readonly onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly children: ReactNode;
}

export function PickerOption({ selected = false, onSelect, detail, onContextMenu, children }: PickerOptionProps) {
  return (
    <ListRow
      density="compact"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      trailing={selected ? <Check size={13} className={styles.check} aria-hidden="true" /> : undefined}
    >
      <span className={styles.name}>{children}</span>
      {detail !== undefined && <span className={styles.detail}>{detail}</span>}
    </ListRow>
  );
}

/** Shown in place of options when a search matches nothing. */
export function PickerEmpty({ children }: { readonly children: ReactNode }) {
  return (
    <Text variant="small" tone="muted" as="p" className={styles.empty}>
      {children}
    </Text>
  );
}

export interface PickerSectionProps {
  readonly label: string;
  readonly children: ReactNode;
}

/** A labelled settings stack for the picker footer, e.g. a column of switches. */
export function PickerSection({ label, children }: PickerSectionProps) {
  const labelId = useId();
  return (
    <section className={styles.section} aria-labelledby={labelId}>
      <h3 id={labelId} className={styles.label}>
        {label}
      </h3>
      <div className={styles.sectionBody}>{children}</div>
    </section>
  );
}
