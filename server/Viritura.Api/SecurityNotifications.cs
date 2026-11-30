using Viritura.Infrastructure;
using Viritura.Infrastructure.Email;

namespace Viritura.Api;

internal static class SecurityNotifications
{
    /// <summary>
    /// Sends a security-event notification to the user's mailbox only when it is confirmed. An
    /// unconfirmed address offers no proof anyone reads that inbox, and mailing it could leak the
    /// account's existence. Call after the action succeeds; the send is awaited inline so any
    /// sender exception still propagates to the caller.
    /// </summary>
    internal static async Task NotifyConfirmedMailboxAsync(
        this IVirituraEmailSender sender,
        AppUser user,
        Func<IVirituraEmailSender, string, Task> send)
    {
        if (string.IsNullOrEmpty(user.Email) || !user.EmailConfirmed) return;
        await send(sender, user.Email);
    }
}