//! Global allocator for the browser build: dlmalloc, the standard library's
//! wasm32 allocator, with geometric linear-memory growth.
//!
//! The standard allocator grows linear memory by exactly the pages each request
//! needs, usually one 64 KiB page. Browsers charge every `memory.grow` in
//! proportion to the memory already in use and can run a full garbage
//! collection for it, so filling the few hundred MiB a large score needs in
//! 64 KiB steps costs seconds and grows quadratically with the score. Growing by
//! a quarter of the current size keeps the number of grows logarithmic and
//! leaves at most a quarter of the heap unused.

/// 4 MiB of 64 KiB pages: small scores still grow in a handful of steps.
const MIN_GROWTH_PAGES: usize = 64;

/// Pages to request when the allocator needs `needed_pages` more and linear
/// memory currently holds `current_pages`.
fn growth_pages(needed_pages: usize, current_pages: usize) -> usize {
    needed_pages.max(MIN_GROWTH_PAGES).max(current_pages / 4)
}

/// Grows linear memory through `grow` (which returns the previous size in
/// pages, or `None` on failure) and returns `(first new page, pages obtained)`.
/// When the geometric step would pass the memory limit, falls back to exactly
/// the pages needed so large heaps can still use the last of the address space.
fn grow_geometrically(
    needed_pages: usize,
    current_pages: usize,
    mut grow: impl FnMut(usize) -> Option<usize>,
) -> Option<(usize, usize)> {
    let preferred = growth_pages(needed_pages, current_pages);
    if let Some(previous) = grow(preferred) {
        return Some((previous, preferred));
    }
    if preferred == needed_pages {
        return None;
    }
    grow(needed_pages).map(|previous| (previous, needed_pages))
}

#[cfg(target_arch = "wasm32")]
mod global {
    use super::grow_geometrically;
    use core::alloc::{GlobalAlloc, Layout};
    use core::arch::wasm32;
    use core::cell::UnsafeCell;
    use core::ptr;
    use dlmalloc::{Allocator, Dlmalloc};

    #[cfg(target_feature = "atomics")]
    compile_error!("heap_growth assumes a single-threaded wasm32 build");

    const PAGE_BYTES: usize = 64 * 1024;

    struct GeometricGrowth;

    // SAFETY: mirrors dlmalloc's own wasm32 system allocator, except that it
    // asks for more pages than requested and reports the size it obtained.
    unsafe impl Allocator for GeometricGrowth {
        fn alloc(&self, size: usize) -> (*mut u8, usize, u32) {
            let needed = size.div_ceil(PAGE_BYTES);
            let grown = grow_geometrically(needed, wasm32::memory_size(0), |pages| {
                let previous = wasm32::memory_grow(0, pages);
                (previous != usize::MAX).then_some(previous)
            });
            let Some((previous, pages)) = grown else {
                return (ptr::null_mut(), 0, 0);
            };
            let base = previous * PAGE_BYTES;
            let bytes = pages * PAGE_BYTES;
            // A region ending at the top of the address space would make its
            // end pointer wrap to 0; hide its last bytes, as dlmalloc does.
            let bytes = if base.wrapping_add(bytes) == 0 {
                bytes - 16
            } else {
                bytes
            };
            (base as *mut u8, bytes, 0)
        }

        fn remap(&self, _ptr: *mut u8, _old: usize, _new: usize, _can_move: bool) -> *mut u8 {
            ptr::null_mut()
        }

        fn free_part(&self, _ptr: *mut u8, _old: usize, _new: usize) -> bool {
            false
        }

        fn free(&self, _ptr: *mut u8, _size: usize) -> bool {
            false
        }

        fn can_release_part(&self, _flags: u32) -> bool {
            false
        }

        fn allocates_zeros(&self) -> bool {
            true
        }

        fn page_size(&self) -> usize {
            PAGE_BYTES
        }
    }

    struct GeometricDlmalloc(UnsafeCell<Dlmalloc<GeometricGrowth>>);

    // SAFETY: the browser build has no threads (see the `atomics` guard), so
    // the allocator is never entered concurrently.
    unsafe impl Sync for GeometricDlmalloc {}

    // SAFETY: each method forwards to dlmalloc, which upholds the `GlobalAlloc`
    // contract; access is exclusive because the build is single-threaded.
    unsafe impl GlobalAlloc for GeometricDlmalloc {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            (*self.0.get()).malloc(layout.size(), layout.align())
        }

        unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
            (*self.0.get()).free(ptr, layout.size(), layout.align());
        }

        unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
            (*self.0.get()).calloc(layout.size(), layout.align())
        }

        unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
            (*self.0.get()).realloc(ptr, layout.size(), layout.align(), new_size)
        }
    }

    #[global_allocator]
    static ALLOCATOR: GeometricDlmalloc = GeometricDlmalloc(UnsafeCell::new(
        Dlmalloc::new_with_allocator(GeometricGrowth),
    ));
}

#[cfg(test)]
mod tests {
    use super::{grow_geometrically, growth_pages};

    /// A linear memory of `current` pages that cannot pass `limit` pages.
    fn memory(current: &mut usize, limit: usize) -> impl FnMut(usize) -> Option<usize> + '_ {
        move |pages| {
            let previous = *current;
            (previous + pages <= limit).then(|| {
                *current += pages;
                previous
            })
        }
    }

    #[test]
    fn near_the_limit_grows_by_exactly_the_request() {
        let (mut current, limit) = (60_000, 65_536);
        let grown = grow_geometrically(10, current, memory(&mut current, limit));
        assert_eq!(grown, Some((60_000, 10)));
        assert_eq!(current, 60_010);
    }

    #[test]
    fn fails_only_when_the_request_itself_does_not_fit() {
        let (mut current, limit) = (65_530, 65_536);
        assert_eq!(
            grow_geometrically(10, current, memory(&mut current, limit)),
            None
        );
        assert_eq!(current, 65_530);
    }

    #[test]
    fn oversized_requests_get_at_least_what_they_need() {
        assert_eq!(growth_pages(4000, 6000), 4000);
    }

    #[test]
    fn filling_a_large_heap_takes_few_grows() {
        let mut pages = 17;
        let mut grows = 0;
        while pages < 7040 {
            pages += growth_pages(1, pages);
            grows += 1;
        }
        assert!(grows <= 20, "{grows} grows to reach 440 MiB");
    }
}
