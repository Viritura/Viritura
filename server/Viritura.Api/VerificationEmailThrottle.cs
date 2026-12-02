namespace Viritura.Api;

/// <summary>
/// Per-recipient cap on verification emails across registration and resend flows.
/// </summary>
public sealed class VerificationEmailThrottle : IDisposable
{
    public const int DefaultPermitsPerHour = 3;

    private static readonly TimeSpan PartitionIdleEviction = TimeSpan.FromHours(2);
    private readonly PerEmailRateLimit _limiter;

    public VerificationEmailThrottle(int permitsPerHour = DefaultPermitsPerHour)
    {
        _limiter = new PerEmailRateLimit(permitsPerHour, TimeSpan.FromHours(1), PartitionIdleEviction, rejectEmpty: true);
    }

    public bool TryAcquire(string email) => _limiter.TryAcquire(email);

    public void Dispose() => _limiter.Dispose();
}