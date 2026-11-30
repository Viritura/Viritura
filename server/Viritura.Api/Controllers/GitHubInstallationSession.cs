using System.Net;

using Microsoft.AspNetCore.Mvc;

using Viritura.GitHub;

namespace Viritura.Api.Controllers;

/// <summary>
/// Resolves the signed-in user's GitHub installation token and maps GitHub session failures for
/// controller actions. Session expiry during refresh and an upstream 401 both delete the stored
/// installation so a dead token is never reused. Endpoint-specific status mappings stay with the
/// caller.
/// </summary>
internal sealed class GitHubInstallationSession(
    IGitHubInstallationStore installationStore,
    GitHubInstallationRefresher refresher,
    string userId,
    string missingInstallationMessage = GitHubInstallationSession.DefaultMissingInstallationMessage,
    string expiredMessage = GitHubInstallationSession.DefaultExpiredMessage)
{
    internal const string DefaultMissingInstallationMessage = "No Viritura GitHub installation is linked to this account.";
    internal const string DefaultExpiredMessage = "The Viritura GitHub session has expired. Sign in again.";

    /// <summary>
    /// Finds and refreshes the installation, then passes its access token to
    /// <paramref name="useToken"/>. Exceptions from <paramref name="useToken"/> are not mapped.
    /// When <paramref name="anyRefreshFailureIsUnavailable"/> is false, only transient refresh
    /// failures map to 503 and other <see cref="HttpRequestException"/>s propagate.
    /// </summary>
    internal async Task<IActionResult> WithAccessTokenAsync(
        bool anyRefreshFailureIsUnavailable,
        Func<string, Task<IActionResult>> useToken,
        CancellationToken cancellationToken)
    {
        var installation = await installationStore.FindAsync(userId, cancellationToken);
        if (installation is null)
        {
            return new UnauthorizedObjectResult(new { error = missingInstallationMessage });
        }

        GitHubSessionEnvelope refreshed;
        try
        {
            refreshed = await refresher.RefreshAsync(installation, cancellationToken);
        }
        catch (GitHubSessionExpiredException)
        {
            await installationStore.DeleteAsync(userId, cancellationToken);
            return Expired();
        }
        catch (HttpRequestException exception) when (anyRefreshFailureIsUnavailable || IsTransient(exception.StatusCode))
        {
            return Unavailable();
        }

        return await useToken(refreshed.TokenBundle.AccessToken);
    }

    /// <summary>
    /// Runs a GitHub API call with a refreshed token. Callers map endpoint-specific statuses
    /// (such as 403, 422, or 429) inside <paramref name="call"/>; an upstream 401 deletes the
    /// stored installation, transient failures map to 503, and anything else propagates.
    /// </summary>
    internal Task<IActionResult> CallGitHubAsync(
        Func<string, Task<IActionResult>> call,
        CancellationToken cancellationToken) =>
        WithAccessTokenAsync(
            anyRefreshFailureIsUnavailable: false,
            async accessToken =>
            {
                try
                {
                    return await call(accessToken);
                }
                catch (HttpRequestException exception) when (exception.StatusCode == HttpStatusCode.Unauthorized)
                {
                    await installationStore.DeleteAsync(userId, cancellationToken);
                    return Expired();
                }
                catch (HttpRequestException exception) when (IsTransient(exception.StatusCode))
                {
                    return Unavailable();
                }
            },
            cancellationToken);

    private UnauthorizedObjectResult Expired() => new(new { error = expiredMessage });

    private static ObjectResult Unavailable() =>
        new(new { error = "GitHub is temporarily unavailable." }) { StatusCode = StatusCodes.Status503ServiceUnavailable };

    private static bool IsTransient(HttpStatusCode? statusCode) =>
        statusCode is null or HttpStatusCode.RequestTimeout or HttpStatusCode.BadGateway or
            HttpStatusCode.ServiceUnavailable or HttpStatusCode.GatewayTimeout or
            HttpStatusCode.InternalServerError;
}