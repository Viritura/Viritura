using System.Net;

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

using Viritura.Api.Controllers;
using Viritura.GitHub;
using Viritura.Infrastructure;

using Xunit;

namespace Viritura.Api.Tests;

/// <summary>
/// Characterizes the GitHub session failure mapping shared by the repository, Gist, and git-proxy
/// endpoints: which failures delete the stored installation and which statuses they map to.
/// </summary>
public sealed class GitHubInstallationSessionTests
{
    private const string UserId = "user-1";

    [Fact]
    public async Task CallGitHubAsync_WhenUpstreamReturnsUnauthorized_DeletesInstallation()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService());

        var result = await session.CallGitHubAsync(
            _ => throw new HttpRequestException("unauthorized", null, HttpStatusCode.Unauthorized),
            CancellationToken.None);

        AssertError<UnauthorizedObjectResult>(result, StatusCodes.Status401Unauthorized, "expired");
        Assert.True(store.Deleted);
    }

    [Fact]
    public async Task CallGitHubAsync_WhenRefreshExpires_DeletesInstallation()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService(new GitHubSessionExpiredException()));

        var result = await session.CallGitHubAsync(_ => throw new InvalidOperationException("not called"), CancellationToken.None);

        AssertError<UnauthorizedObjectResult>(result, StatusCodes.Status401Unauthorized, "expired");
        Assert.True(store.Deleted);
    }

    [Fact]
    public async Task CallGitHubAsync_WhenUpstreamIsTransient_PreservesInstallation()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService());

        var result = await session.CallGitHubAsync(
            _ => throw new HttpRequestException("bad gateway", null, HttpStatusCode.BadGateway),
            CancellationToken.None);

        AssertError<ObjectResult>(result, StatusCodes.Status503ServiceUnavailable, "GitHub is temporarily unavailable.");
        Assert.False(store.Deleted);
    }

    [Fact]
    public async Task CallGitHubAsync_WhenUpstreamFailureIsUnmapped_Propagates()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService());

        await Assert.ThrowsAsync<HttpRequestException>(() => session.CallGitHubAsync(
            _ => throw new HttpRequestException("not found", null, HttpStatusCode.NotFound),
            CancellationToken.None));
        Assert.False(store.Deleted);
    }

    [Fact]
    public async Task CallGitHubAsync_WhenRefreshFailsNonTransiently_PropagatesWithoutCallingGitHub()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService(new HttpRequestException("bad request", null, HttpStatusCode.BadRequest)));

        await Assert.ThrowsAsync<HttpRequestException>(() => session.CallGitHubAsync(
            _ => throw new InvalidOperationException("not called"),
            CancellationToken.None));
        Assert.False(store.Deleted);
    }

    [Fact]
    public async Task WithAccessTokenAsync_WhenAnyRefreshFailureIsUnavailable_MapsNonTransientRefreshTo503()
    {
        var store = new InstallationStore();
        var session = CreateSession(store, new TokenService(new HttpRequestException("bad request", null, HttpStatusCode.BadRequest)));

        var result = await session.WithAccessTokenAsync(
            anyRefreshFailureIsUnavailable: true,
            _ => throw new InvalidOperationException("not called"),
            CancellationToken.None);

        AssertError<ObjectResult>(result, StatusCodes.Status503ServiceUnavailable, "GitHub is temporarily unavailable.");
        Assert.False(store.Deleted);
    }

    [Fact]
    public async Task WithAccessTokenAsync_WhenInstallationIsMissing_UsesCallerMessage()
    {
        var store = new InstallationStore { Installation = null };
        var session = new GitHubInstallationSession(
            store,
            new GitHubInstallationRefresher(new TokenService(), store),
            UserId,
            missingInstallationMessage: "missing");

        var result = await session.WithAccessTokenAsync(
            anyRefreshFailureIsUnavailable: false,
            _ => throw new InvalidOperationException("not called"),
            CancellationToken.None);

        AssertError<UnauthorizedObjectResult>(result, StatusCodes.Status401Unauthorized, "missing");
    }

    private static GitHubInstallationSession CreateSession(InstallationStore store, TokenService tokenService) =>
        new(store, new GitHubInstallationRefresher(tokenService, store), UserId, expiredMessage: "expired");

    private static void AssertError<TResult>(IActionResult result, int statusCode, string error)
        where TResult : ObjectResult
    {
        var objectResult = Assert.IsType<TResult>(result);
        Assert.Equal(statusCode, objectResult.StatusCode);
        Assert.Equal(error, objectResult.Value?.GetType().GetProperty("error")?.GetValue(objectResult.Value));
    }

    private sealed class TokenService(Exception? refreshFailure = null) : IGitHubTokenService
    {
        public string BuildAuthorizationUrl(string state) => throw new NotSupportedException();

        public Task<GitHubSessionEnvelope> CreateSessionFromAuthorizationCodeAsync(string code, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<GitHubSessionEnvelope> RefreshIfNeededAsync(GitHubSessionEnvelope session, CancellationToken cancellationToken = default) =>
            refreshFailure is null ? Task.FromResult(session) : Task.FromException<GitHubSessionEnvelope>(refreshFailure);
    }

    private sealed class InstallationStore : IGitHubInstallationStore
    {
        public UserGitHubInstallation? Installation { get; set; } = new()
        {
            Id = 42,
            UserId = UserId,
            LoginProvider = "GitHub",
            ProviderKey = "101",
            Login = "viritura-user",
            GitHubUserId = 101,
            AccessToken = "access-token",
            RefreshToken = "refresh-token",
            AccessTokenExpiresAtUtc = DateTimeOffset.UtcNow.AddHours(1),
            RefreshTokenExpiresAtUtc = DateTimeOffset.UtcNow.AddDays(30),
            TokenType = "bearer",
            Scope = "repo read:user"
        };

        public bool Deleted { get; private set; }

        public Task<UserGitHubInstallation?> FindAsync(string userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(Installation);

        public Task<UserGitHubInstallation?> FindByProviderKeyAsync(string providerKey, CancellationToken cancellationToken = default) =>
            Task.FromResult<UserGitHubInstallation?>(null);

        public Task UpsertAsync(string userId, GitHubSessionEnvelope session, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task UpdateTokensAsync(int installationId, GitHubTokenBundle tokens, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DeleteAsync(string userId, CancellationToken cancellationToken = default)
        {
            Deleted = true;
            return Task.CompletedTask;
        }

        public Task<int> DeleteByGitHubAccountIdAsync(long gitHubAccountId, CancellationToken cancellationToken = default) =>
            Task.FromResult(0);
    }
}