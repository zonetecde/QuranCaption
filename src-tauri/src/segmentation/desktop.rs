use std::{path::Path, process::Command};

pub(super) const ENGINE: &str = if cfg!(windows) {
    "qrtt_vad.exe"
} else {
    "qrtt_vad"
};
#[cfg(target_os = "linux")]
pub(super) static LINUX_BIN: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

const ORT: &str = if cfg!(windows) {
    "onnxruntime.dll"
} else if cfg!(target_os = "linux") {
    "libonnxruntime.so"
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
    // Le paquet Linux fournit le code natif. Seuls les modèles résident dans le dossier utilisateur.
    #[cfg(target_os = "linux")]
    let bin = LINUX_BIN.get().expect("QRTT Linux");
    #[cfg(not(target_os = "linux"))]
    let bin = root;
    let mut command = Command::new(bin.join(ENGINE));
    command
        .current_dir(root)
        .env("ORT_DYLIB_PATH", bin.join(ORT))
        .env("ONNX_NUM_THREADS", "1");
    command
}
