use std::{env, fs, path::Path};

/// Charge les credentials YouTube locaux lorsqu'ils ne viennent pas du CI.
fn load_youtube_credentials() {
    let path = Path::new("../.env");
    println!("cargo:rerun-if-changed={}", path.display());
    let Ok(content) = fs::read_to_string(path) else {
        return;
    };

    for line in content.lines() {
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        if matches!(key, "YOUTUBE_CLIENT_ID" | "YOUTUBE_CLIENT_SECRET")
            && env::var_os(key).is_none()
            && !value.trim().is_empty()
        {
            println!("cargo:rustc-env={key}={}", value.trim());
        }
    }
}

fn main() {
    load_youtube_credentials();
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
    }
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        println!(
            "cargo:rustc-link-search=native={}",
            env::var("OUT_DIR").unwrap()
        );
    }
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        println!("cargo:rerun-if-changed=src/media/ios.m");
        cc::Build::new()
            .file("src/media/ios.m")
            .flag("-fobjc-arc")
            .compile("qc_ios");
        for framework in ["AVFoundation", "Foundation", "CoreMedia", "CoreGraphics", "UIKit", "AVFAudio"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}
