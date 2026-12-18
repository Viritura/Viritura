import { useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Glasses, ListMusic } from "lucide-react";
import { SelectTrigger } from "../Select";
import { Switch } from "../Switch/Switch";
import { PickerEmpty, PickerGroup, PickerOption, PickerPopover, PickerSection } from "./PickerPopover";

const meta: Meta<typeof PickerPopover> = {
  title: "UI Components/PickerPopover",
  component: PickerPopover,
  parameters: { layout: "centered" },
};

export default meta;
type Story = StoryObj<typeof PickerPopover>;

const INSTRUMENTS = [
  "Flute",
  "Oboe",
  "Clarinet in B♭",
  "Bassoon",
  "Horn in F",
  "Trumpet in B♭",
  "Timpani",
  "Violin I",
  "Violin II",
  "Viola",
  "Cello",
  "Contrabass",
];

function useFiltered(query: string) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? INSTRUMENTS.filter((name) => name.toLowerCase().includes(q)) : INSTRUMENTS;
  }, [query]);
}

/** Navigation picker: groups, detail text, and search for long lists. */
export const ScoreSwitcher: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState("Full score");
    const parts = useFiltered(query);
    const choose = (name: string) => {
      setSelected(name);
      setOpen(false);
      setQuery("");
    };
    return (
      <PickerPopover
        open={open}
        onOpenChange={setOpen}
        ariaLabel="Scores and parts"
        listLabel="Scores and parts"
        search={{ value: query, onValueChange: setQuery, placeholder: "Search scores…", itemCount: 13 }}
        trigger={<SelectTrigger leading={<ListMusic size={13} aria-hidden="true" />}>{selected}</SelectTrigger>}
      >
        {!query.trim() && (
          <PickerGroup label="Scores">
            <PickerOption
              selected={selected === "Full score"}
              onSelect={() => choose("Full score")}
              detail="12 instruments"
            >
              Full score
            </PickerOption>
          </PickerGroup>
        )}
        {parts.length > 0 && (
          <PickerGroup label="Parts">
            {parts.map((name) => (
              <PickerOption key={name} selected={selected === name} onSelect={() => choose(name)}>
                {name}
              </PickerOption>
            ))}
          </PickerGroup>
        )}
        {parts.length === 0 && <PickerEmpty>No matching scores.</PickerEmpty>}
      </PickerPopover>
    );
  },
};

/** Titled picker with settings below the list. */
export const WithFooterSettings: Story = {
  render: function Render() {
    const [open, setOpen] = useState(true);
    const [query, setQuery] = useState("");
    const [source, setSource] = useState<string | null>(null);
    const [slurs, setSlurs] = useState(false);
    const sources = useFiltered(query);
    return (
      <PickerPopover
        open={open}
        onOpenChange={setOpen}
        title="Follow source"
        listLabel="Rhythm source"
        search={{ value: query, onValueChange: setQuery, placeholder: "Search instruments…", itemCount: 12 }}
        trigger={
          <SelectTrigger variant="icon-button" aria-label="Follow source">
            <Glasses size={16} aria-hidden="true" />
          </SelectTrigger>
        }
        footer={
          <PickerSection label="Copy from source">
            <Switch size="sm" label="Rhythm" checked disabled onCheckedChange={() => {}} />
            <Switch size="sm" label="Slurs" checked={slurs} onCheckedChange={setSlurs} />
          </PickerSection>
        }
      >
        {!query.trim() && (
          <PickerGroup>
            <PickerOption selected={source === null} onSelect={() => setSource(null)}>
              Manual entry
            </PickerOption>
          </PickerGroup>
        )}
        {sources.length > 0 && (
          <PickerGroup label="Instruments">
            {sources.map((name) => (
              <PickerOption key={name} selected={source === name} onSelect={() => setSource(name)}>
                {name}
              </PickerOption>
            ))}
          </PickerGroup>
        )}
        {sources.length === 0 && <PickerEmpty>No matching instruments.</PickerEmpty>}
      </PickerPopover>
    );
  },
};
