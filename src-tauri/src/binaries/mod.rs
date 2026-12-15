pub mod commands;
mod diagnostics;
#[cfg(windows)]
pub mod managed;
mod resolver;
#[cfg(windows)]
mod windows_probe;

pub use diagnostics::{BinaryResolutionAttempt, BinaryResolveError};
pub use resolver::{
    init_resource_dir, resolve_binary, resolve_binary_debug, resolve_binary_detailed,
};
