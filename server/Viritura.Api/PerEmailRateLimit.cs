using System.Threading.RateLimiting;

using Microsoft.Extensions.Caching.Memory;

namespace Viritura.Api;

internal sealed class PerEmailRateLimit(
    int permits,
    TimeSpan window,
    TimeSpan idleEviction,
    bool rejectEmpty) : IDisposable
{
    private readonly MemoryCache _partitions = new(new MemoryCacheOptions { SizeLimit = 50_000 });

    public bool TryAcquire(string email)
    {
        var key = (email ?? string.Empty).Trim().ToUpperInvariant();
        if (rejectEmpty && key.Length == 0) return false;
        var limiter = _partitions.GetOrCreate(key, entry =>
        {
            entry.SlidingExpiration = idleEviction;
            entry.Size = 1;
            entry.RegisterPostEvictionCallback(static (_, value, _, _) =>
            {
                if (value is IDisposable disposable) disposable.Dispose();
            });
            return new FixedWindowRateLimiter(new FixedWindowRateLimiterOptions
            {
                AutoReplenishment = true,
                PermitLimit = permits,
                QueueLimit = 0,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
                Window = window
            });
        })!;
        using var lease = limiter.AttemptAcquire();
        return lease.IsAcquired;
    }

    public void Dispose() => _partitions.Dispose();
}