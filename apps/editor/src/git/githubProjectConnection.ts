import { getGitHubGitProxyUrl, type CreatedGitHubRepository } from "../github/api";
import { connectAndPublishRemote } from "./connectAndPublishRemote";
import type { ProjectAdapter, RemoteCompatibility } from "./ProjectAdapter";

export interface ConnectGitHubRepositoryRequest {
  readonly repository: CreatedGitHubRepository;
  readonly compatibility: RemoteCompatibility;
}

function requireVersionedProject(adapter: ProjectAdapter | null): ProjectAdapter {
  if (!adapter?.isVersioned()) {
    throw new Error("Open a local project before setting up GitHub.");
  }
  return adapter;
}

export async function inspectGitHubRepository(
  adapter: ProjectAdapter | null,
  repository: CreatedGitHubRepository,
): Promise<RemoteCompatibility> {
  return await requireVersionedProject(adapter).inspectRemote({
    url: repository.cloneUrl,
    defaultBranch: repository.defaultBranch,
    corsProxy: getGitHubGitProxyUrl(),
  });
}

export async function publishGitHubRepository(
  adapter: ProjectAdapter | null,
  login: string | undefined,
  request: ConnectGitHubRepositoryRequest,
): Promise<void> {
  const project = requireVersionedProject(adapter);
  if (!login) {
    throw new Error("Sign in with GitHub before connecting a repository.");
  }
  await connectAndPublishRemote(project, {
    remote: "origin",
    url: request.repository.cloneUrl,
    compatibility: request.compatibility,
    corsProxy: getGitHubGitProxyUrl(),
  });
}
