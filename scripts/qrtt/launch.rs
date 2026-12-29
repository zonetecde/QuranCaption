#[path = "../../src-tauri/src/segmentation/desktop.rs"]
mod desktop;

/// Exerce le lanceur de production sans dépendre d'une fenêtre Tauri.
fn main() {
    let root = std::env::current_dir().unwrap();
    let output = root.join(std::env::args().nth(1).unwrap());
    assert!(desktop::command(&root, &root.join("input.mp3"), &output, false, false)
        .status()
        .unwrap()
        .success());
}
