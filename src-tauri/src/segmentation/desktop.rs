use std::{path::Path, process::Command};

pub(super) const ENGINE: &str = if cfg!(windows) {
    "qrtt_vad.exe"
} else {
    "qrtt_vad"
};
const ORT: &str = if cfg!(windows) {
    "onnxruntime.dll"
} else {
    "libonnxruntime.dylib"
};

/// Utilise les fichiers vérifiés de l'application, même depuis un répertoire de travail différent.
pub(super) fn command(root: &Path, audio: &Path, output: &Path) -> Command {
    let mut command = engine(root);
    command
        .arg("--audio")
        .arg(audio)
        .arg("--export-dir")
        .arg(output)
        .arg("--data-dir")
        .arg(root)
        .args([
            "--model",
            "vad.onnx",
            "--zip-model",
            "zip.onnx",
            "--tokens",
            "tokens.txt",
            "--progress",
        ]);
    command
}

/// Prépare le même environnement pour la segmentation longue et les extraits.
pub(super) fn engine(root: &Path) -> Command {
    let mut command = Command::new(root.join(ENGINE));
    command
        .current_dir(root)
        .env("ORT_DYLIB_PATH", root.join(ORT))
        .env("ONNX_NUM_THREADS", "1");
    command
}
