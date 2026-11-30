namespace Viritura.Api;

/// <summary>
/// Per-recipient cap on verification emails across registration and resend flows.
/// </summary>
public sealed class VerificationEmailThrottle(int permitsPerHour = VerificationEmailThrottle.DefaultPermitsPerHour) : IDisposable
{
    public const int DefaultPermitsPerHour = 3;

    private readonly PerEmailFixedWindowThrottle _throttle = new(permitsPerHour);

    public bool TryAcquire(string email) => _throttle.TryAcquire(email);

    public void Dispose() => _throttle.Dispose();
}