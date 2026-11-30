using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

using Viritura.Infrastructure;

namespace Viritura.Api.Controllers;

/// <summary>
/// Re-authentication gate for credential-surface mutations on signed-in accounts.
/// </summary>
internal static class ReauthGate
{
    /// <summary>
    /// Requires the current password when the account has one; otherwise consumes a matching
    /// recent-auth grant. The grant is consumed only on the passwordless branch. Returns
    /// <see langword="null"/> when the gate passes, or the failure response: a validation problem
    /// keyed to <paramref name="currentPasswordKey"/>, or 403 with <c>requiresRecentAuth</c>.
    /// </summary>
    internal static async Task<IActionResult?> RequireCurrentPasswordOrRecentAuthAsync(
        this ControllerBase controller,
        UserManager<AppUser> userManager,
        RecentAuthService recentAuth,
        AppUser user,
        bool hasPassword,
        string? currentPassword,
        string currentPasswordKey,
        RecentAuthAction action)
    {
        if (hasPassword)
        {
            if (string.IsNullOrEmpty(currentPassword)
                || !await userManager.CheckPasswordAsync(user, currentPassword))
            {
                controller.ModelState.AddModelError(currentPasswordKey, "Incorrect password.");
                return controller.ValidationProblem(controller.ModelState);
            }
            return null;
        }

        return recentAuth.TryConsume(controller.Request, controller.Response, user, action)
            ? null
            : controller.RecentAuthRequired();
    }

    internal static ObjectResult RecentAuthRequired(this ControllerBase controller) =>
        controller.StatusCode(StatusCodes.Status403Forbidden, new
        {
            error = "Recent authentication with an existing sign-in method is required.",
            requiresRecentAuth = true
        });
}