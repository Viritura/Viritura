namespace Viritura.Api;

/// <summary>
/// Upgrade and Origin checks shared by browser WebSocket endpoints. Runs before any session
/// lookup or per-IP accounting.
/// </summary>
internal static class WebSocketOriginGate
{
    /// <summary>
    /// Writes 400 with "WebSocket upgrade required." for non-upgrade requests, or 403 with no body
    /// when the Origin header is missing, malformed, or not allowed. Returns true when a rejection
    /// was written.
    /// </summary>
    internal static async Task<bool> TryRejectAsync(HttpContext context, FrontendOriginPolicy origins)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsync("WebSocket upgrade required.");
            return true;
        }

        var originValue = context.Request.Headers.Origin.ToString();
        if (!Uri.TryCreate(originValue, UriKind.Absolute, out var origin) || !origins.IsAllowed(origin))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return true;
        }

        return false;
    }
}