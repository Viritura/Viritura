namespace Viritura.Api;

/// <summary>
/// Per-email cap on outbound password-reset emails. Without this, an attacker who knows a
/// victim's address can spray <c>/auth/forgot-password</c> (or the duplicate-email branch of
/// <c>/auth/register</c>) at our SMTP path and turn Viritura into an email-bombing relay —
/// the responses are intentionally identical for known/unknown emails, so there's no error
/// signal in front of the sender to stop them.
///
/// 3 sends per hour per lowercased email is generous enough to absorb a user clicking
/// "resend" a few times in normal recovery flow, tight enough to make a sustained flood
/// useless. Like <see cref="EmailLoginRateLimiter"/> the partition table is held in a
/// <see cref="PerEmailFixedWindowThrottle"/> partition cache with sliding eviction so its memory footprint stays bounded.
/// </summary>
public sealed class PasswordResetEmailThrottle(int permitsPerHour = PasswordResetEmailThrottle.DefaultPermitsPerHour) : IDisposable
{
    public const int DefaultPermitsPerHour = 3;

    private readonly PerEmailFixedWindowThrottle _throttle = new(permitsPerHour);

    public bool TryAcquire(string email) => _throttle.TryAcquire(email);

    public void Dispose() => _throttle.Dispose();
}