using Microsoft.AspNetCore.Antiforgery;

namespace Viritura.Api.Controllers;

/// <summary>
/// Shared antiforgery check for controller actions. Callers own the failure response because
/// endpoints intentionally differ in status code and message.
/// </summary>
internal static class AntiforgeryValidation
{
    /// <summary>
    /// Validates the request token regardless of HTTP method. Unlike
    /// <see cref="IAntiforgery.IsRequestValidAsync"/>, safe methods are not skipped. Only
    /// <see cref="AntiforgeryValidationException"/> is treated as a failed check.
    /// </summary>
    internal static async Task<bool> TryValidateRequestAsync(this IAntiforgery antiforgery, HttpContext context)
    {
        try
        {
            await antiforgery.ValidateRequestAsync(context);
            return true;
        }
        catch (AntiforgeryValidationException)
        {
            return false;
        }
    }
}