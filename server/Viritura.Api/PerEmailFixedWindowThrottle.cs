using System.Threading.RateLimiting;

using Microsoft.Extensions.Caching.Memory;

namespace Viritura.Api;

/// <summary>
/// Per-recipient hourly fixed-window cap shared by the outbound-email throttles. Each public
/// throttle type wraps its own instance so DI registrations and configuration keys stay independent.
/// Keys are trimmed and upper-cased invariantly; empty keys are always denied. The partition
/// table is a <see cref="MemoryCache"/> bounded to 50,000 entries with two-hour sliding eviction,
/// and evicted limiters are disposed.
/// </summary>
internal sealed class PerEmailFixedWindowThrottle : IDisposable
{
    private static readonly TimeSpan PartitionIdleEviction = TimeSpan.FromHours(2);
    private readonly int _permitsPerHour;
    private readonly MemoryCache _partitions = new(new MemoryCacheOptions { SizeLimit = 50_000 });

    public PerEmailFixedWindowThrottle(int permitsPerHour)
    {
        _permitsPerHour = permitsPerHour;
    }

    public bool TryAcquire(string email)
    {
        var key = (email ?? string.Empty).Trim().ToUpperInvariant();
        if (key.Length == 0) return false;
        var limiter = _partitions.GetOrCreate(key, entry =>
        {
            entry.SlidingExpiration = PartitionIdleEviction;
            entry.Size = 1;
            entry.RegisterPostEvictionCallback(static (_, value, _, _) =>
            {
                if (value is IDisposable disposable) disposable.Dispose();
            });
            return new FixedWindowRateLimiter(new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = _permitsPerHour,
                QueueLimit = 0,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                Window = TimeSpan.FromHours(1)
            });
        })!;
        using var lease = limiter.AttemptAcquire();
        return lease.IsAcquired;
    }

    public void Dispose() => _partitions.Dispose();
}