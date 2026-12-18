import { configure } from "@testing-library/react";

// Match the editor: mount under StrictMode so effects are double-invoked in tests.
configure({ reactStrictMode: true });
