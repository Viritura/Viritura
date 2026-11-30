import { FormField, FormInput } from "@viritura/ui";

/** Client-side mirror of the server's minimum password length; the server remains authoritative. */
const NEW_PASSWORD_MIN_LENGTH = 12;

interface CredentialFieldProps {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly error: string | undefined;
  readonly disabled: boolean;
}

/** New-password input for signed-in password forms (set / change). */
export function NewPasswordField({ value, onChange, error, disabled }: CredentialFieldProps) {
  return (
    <FormField label={`New password (at least ${NEW_PASSWORD_MIN_LENGTH} characters)`} error={error}>
      <FormInput
        type="password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        minLength={NEW_PASSWORD_MIN_LENGTH}
        required
        disabled={disabled}
      />
    </FormField>
  );
}

/** Required six-digit authenticator code input for two-factor management forms. */
export function AuthenticatorCodeField({
  label,
  value,
  onChange,
  error,
  disabled,
}: CredentialFieldProps & { readonly label: string }) {
  return (
    <FormField label={label} error={error}>
      <FormInput
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="123 456"
        required
        disabled={disabled}
      />
    </FormField>
  );
}
