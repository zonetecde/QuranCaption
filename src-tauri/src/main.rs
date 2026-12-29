// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(desktop)]
    if std::env::args_os().nth(1).as_deref() != Some(std::ffi::OsStr::new("--qc-crash-monitor")) {
        let _ = fix_path_env::fix();
    }
    qurancaption_lib::run();
}
