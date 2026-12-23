/// Types et constantes du domaine segmentation.
pub mod types;

mod audio_merge;
pub mod cloud;
pub mod hifz;
#[cfg(desktop)]
mod desktop;
pub mod local;
#[cfg(desktop)]
mod word_worker;
pub(crate) mod operation;
pub(crate) mod resources;
