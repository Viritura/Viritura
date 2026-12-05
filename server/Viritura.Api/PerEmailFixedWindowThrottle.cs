namespace Viritura.Api;

/// <summary>
/// Per-recipient hourly fixed-window cap shared by the outbound-email throttles.
/// Each public throttle owns an independent partition cache and rejects empty keys.
/// </summary>
internal sealed class PerEmailFixedWindowThrottle(int permitsPerHour) : IDisposable
{
    private readonly PerEmailRateLimit _limiter = new(
        permitsPerHour,
        TimeSpan.FromHours(1),
        TimeSpan.FromHours(2),
        rejectEmpty: true);

    public bool TryAcquire(string email) => _limiter.TryAcquire(email);

    public void Dispose() => _limiter.Dispose();
}