using System.Net;
using System.Net.Http.Json;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using Viritura.Api.Contracts.Auth;
using Viritura.GitHub;
using Viritura.Infrastructure;

using Xunit;

namespace Viritura.Api.Tests;

public sealed class GitHubGitProxyControllerTests : IClassFixture<WebApplicationFactory<Program>>
{
    private readonly WebApplicationFactory<Program> _factory;

    public GitHubGitProxyControllerTests(WebApplicationFactory<Program> factory)
    {
        _factory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Database:Provider"] = "Sqlite",
                ["ConnectionStrings:VirituraDb"] = $"Data Source=viritura.test.{Guid.NewGuid():N}.db",
                ["Auth:RequireEmailVerification"] = "false",
                ["Viritura:GitHub:ClientId"] = "client-id",
                ["Viritura:GitHub:ClientSecret"] = "client-secret",
                ["Viritura:GitHub:RedirectUri"] = "https://localhost/github/auth/callback",
                ["Viritura:GitHub:FrontendBaseUrl"] = "http://localhost:5173",
                ["Email:Provider"] = "Console"
            }));
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IHttpClientFactory>();
                services.AddSingleton<UnauthorizedHandler>();
                services.AddSingleton<IHttpClientFactory, UnauthorizedHttpClientFactory>();
            });
        });
    }

    [Fact]
    public async Task Proxy_WhenGitHubReturnsUnauthorized_DeletesInstallationAndForwardsResponse()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false,
            BaseAddress = new Uri("https://localhost"),
            HandleCookies = true
        });
        var registration = await client.PostAsJsonAsync("/auth/register", new RegisterRequest
        {
            Email = $"proxy.{Guid.NewGuid():N}@viritura.test",
            Password = "GoodPassw0rd!12"
        });
        registration.EnsureSuccessStatusCode();
        var userId = (await registration.Content.ReadFromJsonAsync<AuthUserResponse>())!.Id;

        using (var scope = _factory.Services.CreateScope())
        {
            var store = scope.ServiceProvider.GetRequiredService<IGitHubInstallationStore>();
            await store.UpsertAsync(userId, new GitHubSessionEnvelope(
                new GitHubTokenBundle(
                    "access-token",
                    "refresh-token",
                    DateTimeOffset.UtcNow.AddHours(1),
                    DateTimeOffset.UtcNow.AddDays(30),
                    "bearer",
                    "repo read:user"),
                new GitHubViewer(101, "viritura-user", "Viritura User", null),
                DateTimeOffset.UtcNow));
        }

        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            "/github/git/github.com/viritura-user/score-project.git/info/refs?service=git-upload-pack");
        request.Headers.Add("Origin", "http://localhost:5173");

        using var response = await client.SendAsync(request);
        var responseBody = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("upstream unauthorized", responseBody);
        using var verifyScope = _factory.Services.CreateScope();
        var verifyStore = verifyScope.ServiceProvider.GetRequiredService<IGitHubInstallationStore>();
        Assert.Null(await verifyStore.FindAsync(userId));
    }

    private sealed class UnauthorizedHttpClientFactory(UnauthorizedHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) =>
            new(handler, disposeHandler: false);
    }

    private sealed class UnauthorizedHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.Unauthorized)
            {
                Content = new StringContent("upstream unauthorized")
            });
    }
}