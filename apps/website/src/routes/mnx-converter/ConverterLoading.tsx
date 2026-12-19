import type { PropsWithChildren } from "react";

export function ConverterLoading({ children }: PropsWithChildren) {
  return (
    <div className="converter-loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {children}
    </div>
  );
}
