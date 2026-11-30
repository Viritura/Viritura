import type { ReactNode } from "react";

/** Success card shown while an auth link redirects back to the editor, with a manual fallback link. */
export function AuthRedirectNotice({
  title,
  appUrl,
  children,
}: {
  readonly title: string;
  readonly appUrl: string;
  /** Success message; include the "Redirecting you to the editor" copy. */
  readonly children: ReactNode;
}) {
  return (
    <section className="auth-card">
      <h1>{title}</h1>
      <p className="auth-success">{children}</p>
      <p className="auth-footer-link">
        Not redirected? <a href={appUrl}>Open the editor</a>
      </p>
    </section>
  );
}
