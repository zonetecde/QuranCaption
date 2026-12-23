pub mod commands;
mod diagnostics;
#[cfg(windows)]
pub mod managed;
mod resolver;
#[cfg(windows)]
mod windows_probe;

pub use diagnostics::BinaryResolutionAttempt;
#[cfg(not(target_os = "android"))]
pub use diagnostics::BinaryResolveError;
pub use resolver::{init_resource_dir, resolve_binary, resolve_binary_debug};
#[cfg(not(target_os = "android"))]
pub use resolver::resolve_binary_detailed;
