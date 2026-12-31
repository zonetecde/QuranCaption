use super::*;
use minidump::Module;
use minidumper::{Client, LoopAction, Server, ServerHandler, SocketName};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, OnceLock,
};
use std::time::Duration;

static SESSION: OnceLock<PathBuf> = OnceLock::new();

/// Réserve un répertoire privé hors des projets et des sauvegardes.
pub(super) fn root() -> Option<PathBuf> {
    let path = dirs::cache_dir()?
        .join("com.qurancaption")
        .join("CrashReports");
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.recursive(true).create(&path).ok()?;
    Some(path)
}

/// Évite tout coût de collecte si le moniteur n'a pas démarré.
#[cfg(feature = "native-preview")]
pub(crate) fn monitoring() -> bool {
    SESSION.get().is_some()
}

/// Un instantané incomplet ne doit jamais remplacer le précédent.
#[cfg(feature = "native-preview")]
pub(crate) fn record_renders(json: &str) {
    if let Some(path) = SESSION.get() {
        let target = path.with_extension("renders");
        if json == "[]" {
            let _ = fs::remove_file(target);
        } else {
            let pending = path.with_extension("sampling");
            if fs::write(&pending, json).is_ok() {
                let _ = fs::rename(pending, target);
            }
        }
    }
}

/// Lit la dernière activité fraîche et relève la mémoire dans le processus du moniteur.
fn context(path: &Path) -> Value {
    let mut data = json!({"sampled_at": now()});
    let file = path.with_extension("renders");
    if let Ok(attr) = file.symlink_metadata() {
        if attr.is_file()
            && attr.len() <= 16384
            && attr
                .modified()
                .and_then(|time| time.elapsed().map_err(std::io::Error::other))
                .is_ok_and(|age| age <= Duration::from_secs(120))
        {
            if let Some(Value::Array(renders)) = fs::read(file)
                .ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            {
                data["renders"] = Value::Array(renders);
            }
        }
    }
    let mut system = sysinfo::System::new();
    system.refresh_memory();
    let total = system.total_memory() / 1_048_576;
    if total > 0 {
        let available = system.available_memory() / 1_048_576;
        data["total_ram_mb"] = json!(total);
        data["available_ram_mb"] = json!(available);
        data["memory_pressure"] = json!(match 100 * available / total {
            0..=5 => 2,
            6..=10 => 1,
            _ => 0,
        });
    }
    data
}

/// Mémorise uniquement le matériel et le moteur choisis, sans identifiant de projet.
#[cfg(feature = "native-preview")]
pub(crate) fn graphics(info: &wgpu::AdapterInfo, renderer: Option<String>) {
    if let Some(path) = SESSION.get() {
        let data = json!({
            "gpu": info.name.chars().take(96).collect::<String>(),
            "driver": info.driver_info.lines().next().unwrap_or("Unknown").chars().take(96).collect::<String>(),
            "backend": format!("{:?}", info.backend),
            "renderer": renderer
        });
        let _ = fs::write(path.with_extension("gpu"), data.to_string());
    }
}

/// Conserve cinq noms d'onglets au maximum, sans texte saisi.
pub(super) fn activity(tab: &str) {
    if let Some(path) = SESSION.get() {
        let file = path.with_extension("tabs");
        let old = fs::read_to_string(&file).unwrap_or_default();
        let mut tabs = old.lines().rev().take(4).collect::<Vec<_>>();
        tabs.reverse();
        tabs.push(tab);
        let _ = fs::write(file, tabs.join("\n"));
    }
}

struct Monitor {
    path: PathBuf,
    connected: Arc<AtomicBool>,
}

impl ServerHandler for Monitor {
    /// Le fichier temporaire n'est jamais proposé à l'utilisateur.
    fn create_minidump_file(&self) -> std::io::Result<(fs::File, PathBuf)> {
        let path = self.path.with_extension("partial");
        Ok((fs::File::create_new(&path)?, path))
    }

    /// Ne publie que les captures terminées, y compris si l'application est déjà fermée.
    fn on_minidump_created(
        &self,
        result: Result<minidumper::MinidumpBinary, minidumper::Error>,
    ) -> LoopAction {
        if let Ok(dump) = result {
            let size = dump.file.metadata().map_or(0, |m| m.len());
            drop(dump.file);
            if size > 0 {
                if size <= MAX {
                    let _ = fs::rename(&dump.path, self.path.with_extension("dmp"));
                }
                let mut meta = json!({"version":env!("CARGO_PKG_VERSION"),"platform":std::env::consts::OS,"time":now()});
                if let Ok(data) = fs::read(self.path.with_extension("gpu")) {
                    if let Ok(Value::Object(fields)) = serde_json::from_slice::<Value>(&data) {
                        meta.as_object_mut().unwrap().extend(fields);
                    }
                }
                if let Ok(tabs) = fs::read_to_string(self.path.with_extension("tabs")) {
                    meta["actions"] = json!(tabs.lines().collect::<Vec<_>>());
                }
                if let Ok(snapshot) = std::panic::catch_unwind(|| context(&self.path)) {
                    meta["context"] = snapshot;
                }
                let _ = fs::write(self.path.with_extension("json"), meta.to_string());
            } else {
                let _ = fs::remove_file(dump.path);
            }
        }
        LoopAction::Exit
    }

    /// Aucun message libre ne fait partie du protocole de rapport.
    fn on_message(&self, _: u32, _: Vec<u8>) {}

    /// Désactive le délai de démarrage dès la connexion du processus principal.
    fn on_client_connected(&self, _: usize) -> LoopAction {
        self.connected.store(true, Ordering::Release);
        LoopAction::Continue
    }

    /// Arrête le moniteur quand l'application se ferme normalement.
    fn on_client_disconnected(&self, _: usize) -> LoopAction {
        LoopAction::Exit
    }
}

/// Utilise une adresse courte et imprévisible, même si le profil utilisateur est très long.
fn socket(id: &str) -> PathBuf {
    #[cfg(unix)]
    let tmp = PathBuf::from("/tmp");
    #[cfg(windows)]
    let tmp = std::env::temp_dir();
    tmp.join(format!("qc-{id}")).join("ipc")
}

/// Exécute uniquement le moniteur, sans lancer WebView ni prendre le verrou d'instance.
pub(crate) fn monitor_launch() -> bool {
    if std::env::args_os().nth(1).as_deref() != Some(std::ffi::OsStr::new("--qc-crash-monitor")) {
        return false;
    }
    if let Ok(id) = std::env::var("QC_CRASH_SESSION") {
        if valid(&id) {
            if let Some(path) = root() {
                let _ = monitor(&id, path.join(&id));
            }
        }
    }
    true
}

/// Borne la durée de vie du processus si le parent disparaît avant la connexion.
fn monitor(id: &str, path: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
    let sock = socket(id);
    let mut dir = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        dir.mode(0o700);
    }
    dir.recursive(false).create(sock.parent().unwrap())?;
    let connected = Arc::new(AtomicBool::new(false));
    let waiting = connected.clone();
    let stop = Arc::new(AtomicBool::new(false));
    let timeout = stop.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        if !waiting.load(Ordering::Acquire) {
            timeout.store(true, Ordering::Release);
        }
    });
    let mut server = Server::with_name(SocketName::Path(&sock))?;
    let result = server.run(
        Box::new(Monitor {
            path: path.clone(),
            connected,
        }),
        &stop,
        None,
    );
    drop(server);
    let _ = fs::remove_dir(sock.parent().unwrap());
    for ext in ["tabs", "gpu", "partial", "renders", "sampling"] {
        let _ = fs::remove_file(path.with_extension(ext));
    }
    Ok(result?)
}

/// Lance la capture hors du thread d'affichage. Une panne du moniteur ne bloque jamais l'éditeur.
pub(crate) fn start() {
    let _ = std::thread::Builder::new()
        .name("crash-monitor".into())
        .spawn(|| {
            let id = format!("{:032x}", rand::random::<u128>());
            let Some(dir) = root() else { return };
            let Ok(exe) = std::env::current_exe() else {
                return;
            };
            let mut command = std::process::Command::new(exe);
            command
                .arg("--qc-crash-monitor")
                .env("QC_CRASH_SESSION", &id);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                command.creation_flags(0x08000000);
            }
            let Ok(mut child) = command.spawn() else {
                return;
            };
            let sock = socket(&id);
            for _ in 0..100 {
                if let Ok(client) = Client::with_name(SocketName::Path(&sock)) {
                    if let Some(handler) = attach(client, child.id()) {
                        let _ = SESSION.set(dir.join(id));
                        let _ = child.wait();
                        drop(handler);
                    }
                    return;
                }
                if !matches!(child.try_wait(), Ok(None)) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
        });
}

/// Le gestionnaire d'exception se limite à transmettre le contexte au moniteur local.
fn attach(client: Client, _pid: u32) -> Option<crash_handler::CrashHandler> {
    let event = unsafe {
        crash_handler::make_crash_event(move |context: &crash_handler::CrashContext| {
            crash_handler::CrashEventResult::Handled(client.request_dump(context).is_ok())
        })
    };
    let handler = crash_handler::CrashHandler::attach(event).ok()?;
    #[cfg(target_os = "linux")]
    handler.set_ptracer(Some(_pid));
    Some(handler)
}

/// Analyse locale sans téléchargement de symboles. Ne conserve ni chemins ni adresses absolues.
pub(super) async fn describe(data: &[u8], meta: &mut Value) -> Option<()> {
    let dump = minidump::Minidump::read(data).ok()?;
    let symbols = minidump_unwind::Symbolizer::new(minidump_unwind::simple_symbol_supplier(vec![]));
    let state = minidump_processor::process_minidump(&dump, &symbols)
        .await
        .ok()?;
    meta["os"] = json!(state.system_info.os_version);
    meta["arch"] = json!(state.system_info.cpu.to_string());
    meta["reason"] = json!(state
        .exception_info?
        .reason
        .to_string()
        .chars()
        .take(160)
        .collect::<String>());
    let frames = &state.threads.get(state.requesting_thread?)?.frames;
    let mut stack = Vec::new();
    for (index, frame) in frames.iter().take(32).enumerate() {
        let Some(module) = &frame.module else {
            continue;
        };
        let file = module.code_file();
        let name = file
            .rsplit(['/', '\\'])
            .next()?
            .chars()
            .take(96)
            .collect::<String>();
        let offset = format!(
            "0x{:x}",
            frame.instruction.saturating_sub(module.base_address())
        );
        if index == 0 {
            meta["module"] = json!(name);
            meta["offset"] = json!(offset);
        }
        stack.push(format!("{name}+{offset}"));
    }
    meta["stack"] = json!(stack);
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Simule une exception dans un processus de test, sans réseau ni dossier de production.
    #[test]
    #[ignore = "Utilise un processus natif et le gestionnaire d'exception"]
    fn capture_roundtrip() {
        const KEY: &str = "QC_DUMP_TEST";
        if let Ok(id) = std::env::var(KEY) {
            assert!(valid(&id));
            monitor(&id, std::env::current_dir().unwrap().join(id.as_str())).unwrap();
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let id = format!("{:032x}", rand::random::<u128>());
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--ignored",
                "--exact",
                "app::crashes::desktop::tests::capture_roundtrip",
            ])
            .current_dir(dir.path())
            .env(KEY, &id)
            .spawn()
            .unwrap();
        let sock = socket(&id);
        let client = (0..150)
            .find_map(|_| {
                std::thread::sleep(Duration::from_millis(40));
                Client::with_name(SocketName::Path(&sock)).ok()
            })
            .expect("monitor");
        let handler = attach(client, child.id()).unwrap();
        let path = dir.path().join(&id);
        fs::write(
            path.with_extension("renders"),
            r#"[{"kind":"export","encoder":"libx264"}]"#,
        )
        .unwrap();
        #[cfg(target_os = "linux")]
        handler.simulate_signal(libc::SIGALRM as _);
        #[cfg(windows)]
        handler.simulate_exception(None);
        // Sans contexte Mach, le dump simulé ne contient pas de flux d’exception.
        #[cfg(target_os = "macos")]
        assert!(
            handler.simulate_exception(Some(crash_context::ExceptionInfo {
                kind: 1,
                code: 1,
                subcode: Some(0),
            }))
        );
        drop(handler);
        assert!(child.wait().unwrap().success());
        let reports = list(dir.path());
        assert_eq!(reports.len(), 1);
        assert_eq!(reports[0]["id"], id);
        let report: Value =
            serde_json::from_slice(&fs::read(path.with_extension("json")).unwrap()).unwrap();
        assert_eq!(report["context"]["renders"][0]["encoder"], "libx264");
        assert!(report["context"]["sampled_at"].is_number());
        assert!(!path.with_extension("renders").exists());
        let bytes = fs::read(path.with_extension("dmp")).unwrap();
        let mut meta = json!({});
        tokio::runtime::Runtime::new()
            .unwrap()
            .block_on(describe(&bytes, &mut meta))
            .unwrap();
        assert!(meta["reason"].is_string());
        assert!(meta["stack"].is_array());
        discard(&path);
        assert!(list(dir.path()).is_empty());
        assert!(!path.with_extension("dmp").exists());
    }
}
