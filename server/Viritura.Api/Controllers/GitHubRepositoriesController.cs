using System.ComponentModel.DataAnnotations;
using System.Net;

using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

using Viritura.GitHub;
using Viritura.Infrastructure;

namespace Viritura.Api.Controllers;

[ApiController]
[Microsoft.AspNetCore.Cors.EnableCors("VirituraEditor")]
[Route("github/repositories")]
[Authorize]
[EnableRateLimiting("GitHubRepository")]
public sealed class GitHubRepositoriesController(
    IGitHubInstallationStore installationStore,
    GitHubInstallationRefresher refresher,
    IGitHubOAuthClient oauthClient,
    UserManager<AppUser> userManager,
    IAntiforgery antiforgery) : ControllerBase
{
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<GitHubCreatedRepository>), StatusCodes.Status200OK)]
    public async Task<IActionResult> List(CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var userId = userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId)) return Unauthorized();

        return await Session(userId).CallGitHubAsync(
            async accessToken => Ok(await oauthClient.ListRepositoriesAsync(accessToken, cancellationToken)),
            cancellationToken);
    }

    [HttpGet("{owner}/{name}")]
    [ProducesResponseType(typeof(GitHubCreatedRepository), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Find(
        [FromRoute, RegularExpression("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")] string owner,
        [FromRoute, RegularExpression("^[A-Za-z0-9._-]{1,100}$")] string name,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        var userId = userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId)) return Unauthorized();

        return await Session(userId).CallGitHubAsync(
            async accessToken =>
            {
                var repository = await oauthClient.FindRepositoryAsync(
                    accessToken,
                    owner,
                    name,
                    cancellationToken);
                return repository is null ? NotFound() : Ok(repository);
            },
            cancellationToken);
    }

    public sealed record CreateRepositoryRequest
    {
        [Required, StringLength(100, MinimumLength = 1)]
        [RegularExpression("^[A-Za-z0-9._-]+$")]
        public string Name { get; init; } = string.Empty;

        [StringLength(350)]
        public string? Description { get; init; }

        public bool Private { get; init; }

        public bool AutoInit { get; init; }
    }

    [HttpPost]
    [ProducesResponseType(typeof(GitHubCreatedRepository), StatusCodes.Status200OK)]
    public async Task<IActionResult> Create(
        [FromBody] CreateRepositoryRequest request,
        CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        if (!await antiforgery.TryValidateRequestAsync(HttpContext))
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "Antiforgery token is missing or invalid." });
        }
        if (!ModelState.IsValid) return ValidationProblem(ModelState);

        var userId = userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId)) return Unauthorized();

        return await Session(userId).CallGitHubAsync(
            async accessToken =>
            {
                try
                {
                    var repository = await oauthClient.CreateRepositoryAsync(
                        accessToken,
                        new GitHubCreateRepository(
                            request.Name.Trim(),
                            string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim(),
                            request.Private,
                            request.AutoInit),
                        cancellationToken);
                    return Ok(repository);
                }
                catch (HttpRequestException exception) when (exception.StatusCode == HttpStatusCode.Forbidden)
                {
                    return StatusCode(StatusCodes.Status403Forbidden, new { error = "The GitHub installation cannot create repositories." });
                }
                catch (HttpRequestException exception) when (exception.StatusCode == HttpStatusCode.TooManyRequests)
                {
                    return StatusCode(StatusCodes.Status429TooManyRequests, new { error = "GitHub rate-limited the request. Try again later." });
                }
            },
            cancellationToken);
    }

    private GitHubInstallationSession Session(string userId) =>
        new(installationStore, refresher, userId);
}