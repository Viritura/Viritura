using Microsoft.AspNetCore.Identity;

using Viritura.Infrastructure;

namespace Viritura.Api.Controllers;

internal static class AuthenticatorCodeVerification
{
    /// <summary>
    /// Verifies a TOTP code against the user's authenticator key. Spaces are stripped (ordinal)
    /// because authenticator apps often render codes as "123 456".
    /// </summary>
    internal static Task<bool> VerifyAuthenticatorCodeAsync(
        this UserManager<AppUser> userManager,
        AppUser user,
        string code) =>
        userManager.VerifyTwoFactorTokenAsync(
            user,
            userManager.Options.Tokens.AuthenticatorTokenProvider,
            code.Replace(" ", string.Empty, StringComparison.Ordinal));
}