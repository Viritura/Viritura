namespace Viritura.Api;

/// <summary>
/// Per-recipient cap on outbound 2FA-recovery emails. Without this, an attacker who has captured
/// the victim's 2FA-partial cookie (or can replay the password step) can flood the victim's inbox
/// with recovery-link emails — the endpoint response is intentionally identical whether the send
/// is allowed or suppressed, so there is no signal in front of the attacker to stop them; we must
/// gate the send itself.
///
/// 3 sends per hour per lowercased email is generous enough to absorb genuine retries caused by
/// network issues or spam filtering, while making a sustained flood useless. The quota is
/// configurable via <c>RateLimits:TwoFactorRecoveryEmailsPerEmailPerHour</c>. The partition table
/// is held in a <see cref="PerEmailFixedWindowThrottle"/> partition cache with sliding eviction so its memory footprint stays
/// bounded.
/// </summary>
public sealed class TwoFactorRecoveryEmailThrottle(int permitsPerHour = TwoFactorRecoveryEmailThrottle.DefaultPermitsPerHour) : IDisposable
{
    public const int DefaultPermitsPerHour = 3;

    private readonly PerEmailFixedWindowThrottle _throttle = new(permitsPerHour);

    public bool TryAcquire(string email) => _throttle.TryAcquire(email);

    public void Dispose() => _throttle.Dispose();
}