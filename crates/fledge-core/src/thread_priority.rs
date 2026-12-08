//! Blocking-pool work (hashing, archive extraction, bulk writes) runs below normal
//! CPU priority so window moves and UI stay smooth while installs saturate cores.

/// Lowers the current thread to below-normal priority until dropped.
pub struct BelowNormalPriority {
    #[cfg(windows)]
    previous: i32,
}

impl BelowNormalPriority {
    pub fn enter() -> Self {
        #[cfg(windows)]
        {
            use windows::Win32::System::Threading::{
                GetCurrentThread, GetThreadPriority, SetThreadPriority,
                THREAD_PRIORITY_BELOW_NORMAL,
            };
            // SAFETY: GetCurrentThread returns a pseudo handle valid for this thread.
            unsafe {
                let thread = GetCurrentThread();
                let previous = GetThreadPriority(thread);
                let _ = SetThreadPriority(thread, THREAD_PRIORITY_BELOW_NORMAL);
                Self { previous }
            }
        }
        #[cfg(not(windows))]
        {
            Self {}
        }
    }
}

impl Drop for BelowNormalPriority {
    fn drop(&mut self) {
        #[cfg(windows)]
        {
            use windows::Win32::System::Threading::{
                GetCurrentThread, SetThreadPriority, THREAD_PRIORITY, THREAD_PRIORITY_NORMAL,
            };
            const THREAD_PRIORITY_ERROR_RETURN: i32 = 0x7FFF_FFFF;
            let restore = if self.previous == THREAD_PRIORITY_ERROR_RETURN {
                THREAD_PRIORITY_NORMAL
            } else {
                THREAD_PRIORITY(self.previous)
            };
            // SAFETY: same pseudo handle as `enter`; blocking-pool threads are reused,
            // so the original priority must be restored.
            unsafe {
                let _ = SetThreadPriority(GetCurrentThread(), restore);
            }
        }
    }
}
