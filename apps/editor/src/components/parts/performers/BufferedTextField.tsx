import { useState } from "react";
import { FormField, FormInput } from "@viritura/ui";

export interface BufferedTextFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  message?: string;
  disabled?: boolean;
  /** Called on blur or Enter when the text changed. */
  onCommit: (value: string) => void;
}

/** A labelled text input that edits a local buffer and commits when the user leaves the field. */
export function BufferedTextField({ label, value, placeholder, message, disabled, onCommit }: BufferedTextFieldProps) {
  const [draft, setDraft] = useState(value);
  const [previous, setPrevious] = useState(value);
  if (previous !== value) {
    setPrevious(value);
    setDraft(value);
  }
  return (
    <FormField label={label} message={message}>
      <FormInput
        value={draft}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </FormField>
  );
}
