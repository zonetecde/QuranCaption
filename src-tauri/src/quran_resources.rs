//! Stockage commun aux deux éditeurs et au moteur natif. Aucun chemin ou URL fourni par le projet.
use crate::utils::temp_file::atomic_write;
use futures_util::{stream, StreamExt, TryStreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::ipc::Channel;
use tempfile::NamedTempFile;

pub static GENERATION: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
pub(crate) const RELEASE: &str =
    "https://github.com/zonetecde/QuranCaption/releases/download/quran-resources";
pub(crate) const MIRROR: &str = "https://api.qurancaption.com/quran-resources";

/// Ne sollicite le miroir que si la lecture ou la validation depuis GitHub échoue.
async fn with_mirror<T, F>(load: impl Fn(&'static str) -> F) -> Result<T>
where
    F: std::future::Future<Output = Result<T>>,
{
    match load(RELEASE).await {
        Ok(value) => Ok(value),
        Err(error) if error.starts_with("write:") => Err(error),
        Err(_) => load(MIRROR).await,
    }
}

const TRANSLATIONS: &str = "https://api.qurancaption.com/translations";
const QC_CATALOG: &str = "qc-catalog.json";
const PACKS: [&str; 6] = ["qpc1", "qpc2", "qpc4", "riwayat", "wbw", "calligraphy"];
const COUNTS: [usize; 114] = [
    7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135,
    112, 78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89,
    59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30,
    52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15,
    21, 11, 8, 8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];
type Result<T> = std::result::Result<T, String>;

/// Réduit les erreurs techniques en messages diagnostiquables côté journal.
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// En cas de chemin Windows refusé, réessaie dans le même dossier avec le chemin absolu natif.
fn save(path: &Path, bytes: &[u8]) -> Result<()> {
    let result = atomic_write(path, bytes);
    #[cfg(windows)]
    if result.as_ref().is_err_and(|e| e.contains("(os error 161)")) {
        if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
            if let Ok(dir) = parent.canonicalize() {
                return atomic_write(&dir.join(name), bytes).map_err(|e| format!("write: {e}"));
            }
        }
    }
    result.map_err(|e| format!("write: {e}"))
}

/// Répertoire privé et persistant du profil Tauri.
fn root(app: &tauri::AppHandle) -> Result<PathBuf> {
    let dir = crate::storage::v4_dir(app)
        .map_err(err)?
        .join("quran-resources");
    fs::create_dir_all(&dir).map_err(|e| format!("write: {e}"))?;
    Ok(dir)
}

/// Sérialise uniquement les opérations concernant une même ressource.
async fn lock(key: &str) -> tokio::sync::OwnedMutexGuard<()> {
    type Locks = HashMap<String, Arc<tokio::sync::Mutex<()>>>;
    static LOCKS: OnceLock<Mutex<Locks>> = OnceLock::new();
    let mutex = LOCKS
        .get_or_init(Default::default)
        .lock()
        .unwrap()
        .entry(key.into())
        .or_default()
        .clone();
    mutex.lock_owned().await
}

/// Empreinte du contenu exact reçu, y compris les notes et les fins de ligne.
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

/// Partage la connexion HTTPS entre les pages et le téléchargement de secours.
fn http() -> &'static reqwest::Client {
    static HTTP: OnceLock<reqwest::Client> = OnceLock::new();
    HTTP.get_or_init(|| {
        reqwest::Client::builder()
            .https_only(true)
            .user_agent(concat!("QuranCaption/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(90))
            .connect_timeout(Duration::from_secs(12))
            .build()
            .unwrap()
    })
}

/// Conserve un motif stable sans transmettre les URL ou les détails réseau.
fn network_error(error: reqwest::Error) -> String {
    if let Some(status) = error.status() {
        format!("HTTP {}", status.as_u16())
    } else if error.is_timeout() {
        "timeout".into()
    } else {
        "network".into()
    }
}

/// Ne répète ni les erreurs locales ni les refus définitifs du serveur.
fn transient(message: &str) -> bool {
    matches!(message, "network" | "timeout" | "HTTP 408" | "HTTP 429") || message.starts_with("HTTP 5")
}

/// Réessaie uniquement les pannes temporaires. Une plage doit correspondre exactement au ZIP épinglé.
async fn fetch(
    client: &reqwest::Client,
    url: &str,
    max: usize,
    range: Option<(usize, usize)>,
    progress: impl Fn(usize),
) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    for attempt in 0..=2 {
        // Seuls les blocs du ZIP épinglé ont des bornes connues et une validation par page.
        if range.is_none() || bytes.len() == max {
            bytes.clear();
        }
        let result = async {
            let mut request = client.get(url);
            let bounds = range.map(|(start, total)| (start + bytes.len(), start + max - 1, total));
            if let Some((start, end, _)) = bounds {
                request = request.header("Range", format!("bytes={start}-{end}"));
            }
            let response = request
                .send()
                .await
                .and_then(reqwest::Response::error_for_status)
                .map_err(network_error)?;
            if let Some((start, end, total)) = bounds {
                let expected = format!("bytes {start}-{end}/{total}");
                if response.status() != reqwest::StatusCode::PARTIAL_CONTENT
                    || response
                        .headers()
                        .get("content-range")
                        .and_then(|h| h.to_str().ok())
                        != Some(expected.as_str())
                {
                    return Err("range".to_string());
                }
            }
            read_response(response, max, &progress, &mut bytes).await?;
            if range.is_some() && bytes.len() != max {
                return Err("network".into());
            }
            Ok(())
        }
        .await;
        if attempt == 2 || !matches!(&result, Err(e) if transient(e)) {
            return result.map(|()| bytes);
        }
        tokio::time::sleep(Duration::from_millis(400 << attempt)).await;
    }
    unreachable!()
}

/// Télécharge en HTTPS avec une limite stricte même sans longueur HTTP.
async fn get(url: &str, max: usize, progress: impl Fn(usize)) -> Result<Vec<u8>> {
    fetch(http(), url, max, None, progress).await
}

/// Borne également les réponses sans en-tête Content-Length.
async fn read_response(
    mut response: reqwest::Response,
    max: usize,
    progress: impl Fn(usize),
    bytes: &mut Vec<u8>,
) -> Result<()> {
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        if bytes.len() + chunk.len() > max {
            return Err("size".into());
        }
        bytes.extend_from_slice(&chunk);
        progress(bytes.len());
    }
    Ok(())
}

#[derive(Clone, Serialize, Deserialize)]
struct Fallback {
    size: usize,
    sha256: String,
    // Versions historiques approuvées qui diffèrent des pages du CDN.
    alternatives: HashMap<String, String>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Item {
    id: String,
    version: String,
    size: usize,
    #[serde(default)]
    sha256: String,
    #[serde(default)]
    fonts: usize,
    #[serde(default)]
    title: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    language: String,
    #[serde(default)]
    direction: String,
    #[serde(default)]
    source: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    fallback: Option<Fallback>,
}

#[derive(Serialize, Deserialize)]
pub struct Catalog {
    synced: u64,
    items: Vec<Item>,
}

/// Restreint les clés aux identifiants portables, sans séparateur de chemin.
fn valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_' || c == b'-')
}

/// Adapte les deux catalogues distants sans dédupliquer sur le nom de l'auteur.
fn editions(provider: &str, data: Value) -> Result<Vec<Item>> {
    let rows = data["translations"].as_array().ok_or("translations")?;
    let enc = provider == "enc";
    if enc && rows.is_empty() {
        return Err("empty".into());
    }
    let mut seen = HashSet::new();
    let parsed = rows.iter().map(|row| -> Result<Item> {
        let field = |key: &str| row[key].as_str().unwrap_or_default();
        let key = field("key");
        let title = field("title");
        let version = field("version");
        let language = field("language_iso_code");
        let direction = field("direction");
        if !valid(key)
            || title.trim().is_empty()
            || version.trim().is_empty()
            || !language
                .bytes()
                .all(|b| b.is_ascii_alphabetic() || b == b'-')
            || language.trim().is_empty()
            || !matches!(direction, "ltr" | "rtl")
        {
            return Err(format!("metadata: {key}"));
        }
        let (file, author, source, description, size) = if enc {
            let file = field("csv_url")
                .strip_prefix("https://quranenc.com/downloads/csv/")
                .ok_or("CSV")?;
            if !file.starts_with(&format!("{key}_v{version}-"))
                || file.contains(['/', '\\', '?', '#'])
                || !file.ends_with(".csv")
            {
                return Err("CSV".into());
            }
            (
                file,
                match key {
                    "english_saheeh" => "Saheeh International · Noor International Center",
                    "german_bubenheim" => "Frank Bubenheim & Nadim Elias",
                    _ => title
                        .split_once(" - ")
                        .map_or(field("description"), |(_, name)| name),
                },
                format!("https://quranenc.com/en/browse/{key}"),
                field("description"),
                &row["csv_size"],
            )
        } else {
            if field("sha256").len() != 64
                || !field("sha256").bytes().all(|c| c.is_ascii_hexdigit())
                || field("author").is_empty()
                || !field("source").starts_with("http")
            {
                return Err("metadata".into());
            }
            (
                "",
                field("author"),
                field("source").into(),
                field("rights"),
                &row["size"],
            )
        };
        let size = size
            .as_u64()
            .filter(|v| *v > 0 && *v <= 32 * 1024 * 1024)
            .ok_or("size")? as usize;
        Ok(Item {
            id: format!("{provider}-{key}"),
            version: version.into(),
            size,
            sha256: field("sha256").into(),
            fonts: 0,
            title: title.into(),
            author: author.into(),
            language: language.into(),
            direction: direction.into(),
            source,
            description: description.into(),
            file: file.into(),
            fallback: None,
        })
    });
    let mut items = Vec::new();
    for row in parsed {
        match row {
            Ok(item) if seen.insert(item.id.clone()) => items.push(item),
            Ok(_) if !enc => return Err("duplicate".into()),
            Err(error) if !enc => return Err(error),
            Err(error) => log::warn!("QuranEnc: {error}"),
            _ => {}
        }
    }
    if enc && items.is_empty() {
        return Err("empty".into());
    }
    Ok(items)
}

/// Vérifie le manifeste de données avant de remplacer sa dernière copie valide.
fn packs(data: Value) -> Result<Vec<Item>> {
    let mut items = Vec::new();
    for id in PACKS {
        let row = &data[id];
        // Un miroir encore en cours de synchronisation reste utilisable pour les autres packs.
        if id == "calligraphy" && row.is_null() {
            continue;
        }
        let version = row["version"]
            .as_u64()
            .filter(|n| *n > 0)
            .ok_or("version")?;
        let size = row["size"]
            .as_u64()
            .filter(|n| *n > 0 && *n <= 64 * 1024 * 1024)
            .ok_or("size")?;
        let sha = row["sha256"]
            .as_str()
            .filter(|s| s.len() == 64 && s.bytes().all(|c| c.is_ascii_hexdigit()))
            .ok_or("sha256")?;
        items.push(serde_json::from_value(json!({"id":id,"version":version.to_string(),"size":size,"sha256":sha,"fonts":row["fonts"],"fallback":row["fallback"]})).map_err(err)?);
    }
    Ok(items)
}

/// Le catalogue livré avec l'application fixe les versions et les octets des traductions.
fn pinned_editions(provider: &str) -> Result<&'static [Item]> {
    static ENC: OnceLock<Result<Vec<Item>>> = OnceLock::new();
    static QC: OnceLock<Result<Vec<Item>>> = OnceLock::new();
    let cache = match provider {
        "enc" => &ENC,
        "qc" => &QC,
        _ => return Err("provider".into()),
    };
    cache
        .get_or_init(|| {
            let mut data: Value =
                serde_json::from_str(include_str!("translation-catalog.json")).map_err(err)?;
            let rows = data[provider].take();
            let count = rows["translations"].as_array().ok_or("translations")?.len();
            let items = editions(provider, rows)?;
            if items.len() != count
                || items.iter().any(|i| {
                    i.sha256.len() != 64 || !i.sha256.bytes().all(|c| c.is_ascii_hexdigit())
                })
            {
                return Err("catalog".into());
            }
            Ok(items)
        })
        .as_deref()
        .map_err(Clone::clone)
}

/// L'administration pilote la visibilité et les crédits sans déplacer les indices des textes figés.
fn qc_editions(bytes: &[u8]) -> Result<Vec<Item>> {
    let mut items = editions("qc", serde_json::from_slice(bytes).map_err(err)?)?;
    if items.is_empty() {
        return Err("empty".into());
    }
    let pinned = pinned_editions("qc")?;
    for item in &mut items {
        if let Some(original) = pinned.iter().find(|p| p.id == item.id) {
            item.version.clone_from(&original.version);
            item.sha256.clone_from(&original.sha256);
            item.size = original.size;
        }
    }
    Ok(items)
}

/// Vérifie la liste dès le démarrage, sans condition lors d'une actualisation manuelle.
async fn qc_catalog(path: &Path, refresh: bool, force: bool) -> Result<Catalog> {
    let _guard = lock("qc").await;
    let cached = fs::read(path).unwrap_or_default();
    let local = qc_editions(&cached).ok();
    let valid_cache = local.is_some();
    let mut items = match local {
        Some(items) => items,
        None => pinned_editions("qc")?.to_vec(),
    };
    if refresh {
        let mut request = http()
            .get(TRANSLATIONS)
            .timeout(Duration::from_secs(10))
            .header("Cache-Control", "no-cache");
        if !force && valid_cache {
            request = request.header("If-None-Match", format!("W/\"{}\"", hash(&cached)));
        }
        let response = request
            .send()
            .await
            .map_err(err)?
            .error_for_status()
            .map_err(err)?;
        if response.status() == reqwest::StatusCode::OK {
            let mut bytes = Vec::new();
            read_response(response, 4 * 1024 * 1024, |_| {}, &mut bytes).await?;
            if !valid_cache || bytes != cached {
                items = qc_editions(&bytes)?;
                save(path, &bytes)?;
            }
        } else if !valid_cache || force || response.status() != reqwest::StatusCode::NOT_MODIFIED {
            return Err("catalog".into());
        }
    }
    let synced = fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .filter(|_| valid_cache || refresh)
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    Ok(Catalog { synced, items })
}

/// QuranEnc reste figé indépendamment du catalogue administré par Quran Caption.
#[tauri::command]
pub async fn resource_catalog(
    app: tauri::AppHandle,
    provider: String,
    refresh: bool,
    force: Option<bool>,
) -> Result<Catalog> {
    if provider == "qc" {
        return qc_catalog(
            &root(&app)?.join(QC_CATALOG),
            refresh,
            force.unwrap_or(false),
        )
        .await;
    }
    if provider != "packs" {
        return Ok(Catalog {
            synced: 0,
            items: pinned_editions(&provider)?.to_vec(),
        });
    }
    let path = root(&app)?.join(format!("{provider}.json"));
    if !refresh {
        return if path.exists() {
            serde_json::from_slice(&fs::read(path).map_err(err)?).map_err(err)
        } else {
            Ok(Catalog {
                synced: 0,
                items: vec![],
            })
        };
    }
    let _guard = lock(&provider).await;
    let items = with_mirror(|base| async move {
        let bytes = get(&format!("{base}/catalog.json"), 4 * 1024 * 1024, |_| {}).await?;
        packs(serde_json::from_slice(&bytes).map_err(err)?)
    })
    .await?;
    let catalog = Catalog {
        synced: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(err)?
            .as_millis() as u64,
        items,
    };
    save(&path, &serde_json::to_vec(&catalog).map_err(err)?)?;
    Ok(catalog)
}

#[derive(Deserialize, Serialize)]
struct Verse {
    sura: usize,
    aya: usize,
    translation: String,
    #[serde(default)]
    footnotes: String,
}

/// Retire les repères éditoriaux vérifiés, jamais les appels de notes ou les nombres du texte.
fn strip_verse_number(id: &str, aya: usize, text: &mut String) {
    static PREFIX: OnceLock<regex::Regex> = OnceLock::new();
    static UYGHUR: OnceLock<regex::Regex> = OnceLock::new();
    let prefix = PREFIX.get_or_init(|| {
        regex::Regex::new(r"^\s*([0-9૦-૯]{1,3})(?:[,-]\s*([0-9]{1,3}))?([.,:]|\s|$)\s*").unwrap()
    });
    if id == "enc-uyghur_saleh" {
        // Certains versets groupés comportent une borne manquante ou un tiret arabe.
        let number = UYGHUR.get_or_init(|| {
            regex::Regex::new(r"(^\(([0-9]+)\):?\s*)|(\s*\([ \u200D]*[ـ-]? *([0-9]+)(?:\s*[ـ-]\s*([0-9]*))?\s*\)\s*)([.؟!،]*(?: ئ)?)$").unwrap()
        });
        if let Some(m) = number.captures(text) {
            let start: Option<usize> = m
                .get(2)
                .or_else(|| m.get(4))
                .and_then(|n| n.as_str().parse().ok());
            let end = m.get(5).and_then(|n| n.as_str().parse().ok()).or(start);
            if let (Some(a), Some(b)) = (start, end) {
                if (a.min(b)..=a.max(b)).contains(&aya) {
                    let marker = m.get(1).or_else(|| m.get(3)).unwrap();
                    text.replace_range(marker.range(), "");
                }
            }
        }
        return;
    }
    // Une édition peule colle exceptionnellement le numéro au mot suivant.
    if id == "enc-fulani_rwwad" && aya == 31 && text.starts_with("31wii ") {
        text.drain(..2);
        return;
    }
    if !text
        .trim_start()
        .starts_with(|c: char| c.is_ascii_digit() || ('૦'..='૯').contains(&c))
    {
        return;
    }
    let Some(m) = prefix.captures(text) else {
        return;
    };
    let start = m[1].chars().fold(0usize, |n, c| {
        n * 10 + c as usize
            - if c.is_ascii_digit() {
                '0' as usize
            } else {
                '૦' as usize
            }
    });
    let end = m
        .get(2)
        .and_then(|n| n.as_str().parse().ok())
        .unwrap_or(start);
    if !(start..=end).contains(&aya) || end > 286 {
        return;
    }
    if m.get(2).is_some() && !matches!(id, "enc-tamil_baqavi" | "enc-turkish_shaban") {
        return;
    }
    let offset = m.get(0).unwrap().end();
    let rest = &text[offset..];
    if rest.is_empty() || rest.starts_with(|c: char| c.is_numeric()) {
        return;
    }
    // Les préfixes sans point sont isolés : ne pas confondre « 5 jours » et un numéro.
    let isolated = matches!(
        (id, aya),
        ("enc-spanish_garcia" | "qc-es-garcia-tanzil", 88)
            | ("enc-tamil_baqavi", 18 | 23)
            | ("enc-turkish_shaban", 92 | 93 | 218 | 219)
            | ("enc-dutch_center", 79)
            | ("enc-fulani_rwwad", 92)
            | ("enc-lingala_zakaria", 67)
            | ("enc-maguindanao_rwwad", 1)
            | ("enc-spanish_montada_eu" | "enc-spanish_montada_latin", 236)
            | ("enc-wolof" | "qc-wolof", 30)
    );
    if &m[3] == "." || isolated {
        text.drain(..offset);
    }
}

/// Supprime les marqueurs de présentation sans toucher aux apostrophes de translittération.
fn clean_markup(text: &mut String) {
    static MARKS: OnceLock<regex::Regex> = OnceLock::new();
    if text.contains(['*', '_', '~', '#', '`']) {
        let marks = MARKS.get_or_init(|| {
            regex::Regex::new(r"(?m)^\s*#{1,6}[ \t]+|\*{2,}|_{2,}|~{2,}|`{3,}").unwrap()
        });
        if let std::borrow::Cow::Owned(clean) = marks.replace_all(text, "") {
            *text = clean;
        }
    }
}

/// Corrige les résidus d'OCR observés dans les CSV, avant le calcul des index.
fn clean_verse(id: &str, row: &mut Verse) {
    let text = &mut row.translation;
    strip_verse_number(id, row.aya, text);
    if id == "enc-uyghur_saleh" && (row.sura, row.aya) == (36, 56) && text.starts_with("1. ئۇلار")
    {
        text.drain(..3);
    }
    clean_markup(text);
    clean_markup(&mut row.footnotes);
    if !id.starts_with("enc-") {
        return;
    }
    match id {
        "enc-khmer_cambodia" if (row.sura, row.aya) == (2, 273) => {
            if let Some(at) = text.find(" ២៧៤-បណ្ដាអ្នកដែលបរិច្ចាគ")
            {
                text.truncate(at);
            }
        }
        "enc-bisayan_rwwad" => text.retain(|c| c != '\u{200b}'),
        "enc-malayalam_kunhi" if !row.footnotes.is_empty() => {
            // Le CSV malayalam emploie (n) dans le texte et n) en tête des notes.
            static NOTE: OnceLock<regex::Regex> = OnceLock::new();
            static CALL: OnceLock<regex::Regex> = OnceLock::new();
            let note =
                NOTE.get_or_init(|| regex::Regex::new(r"(?m)^ *\(?([0-9]+)\)?[. ]").unwrap());
            let call = CALL.get_or_init(|| regex::Regex::new(r"\(([0-9]+)\)").unwrap());
            row.footnotes = note.replace_all(&row.footnotes, "[$1] ").into_owned();
            *text = call
                .replace_all(text, |m: &regex::Captures| {
                    let label = format!("[{}]", &m[1]);
                    if row.footnotes.contains(&label) {
                        label
                    } else {
                        m[0].to_owned()
                    }
                })
                .into_owned();
        }
        "enc-japanese_saeedsato" => {
            // Les étoiles renvoient à un glossaire externe, les notes [n] restent disponibles.
            text.retain(|c| c != '*');
            row.footnotes.retain(|c| c != '*');
        }
        "enc-spanish_garcia" => {
            if matches!((row.sura, row.aya), (2, 223) | (10, 19) | (36, 19)) {
                *text = text.replace("1[1]", "[1]");
            }
        }
        "enc-oromo_ababor" if text.starts_with('|') => {
            text.remove(0);
        }
        "enc-hausa_gummi" if text.ends_with('_') => {
            text.pop();
        }
        "enc-tagalog_rwwad" => *text = text.replace("#magpahid", "magpahid"),
        "enc-kinyarwanda_assoc" => *text = text.replace("Jiziyat1 ", "Jiziyat[1] "),
        "enc-punjabi_arif" => *text = text.replace("ਸ?ਚੇ", "ਸੱਚੇ"),
        "enc-fulani_rwwad" if matches!(row.sura, 3 | 4) && text.contains('6') => {
            static OCR: OnceLock<regex::Regex> = OnceLock::new();
            let re = OCR.get_or_init(|| regex::Regex::new(r"6(6?)(\p{L})").unwrap());
            *text = re
                .replace_all(text, |m: &regex::Captures| {
                    format!("{}{}", if m[1].is_empty() { "ɓ" } else { "ɓɓ" }, &m[2])
                })
                .into_owned();
        }
        "enc-uyghur_saleh" | "enc-somali_yacob" | "enc-kurdish_bamoki" if text.contains('_') => {
            *text = text.replace('\u{ad}', "").replace('_', "–");
        }
        "enc-kyrgyz_hakimov" | "enc-tamil_baqavi" => text.retain(|c| c != '*'),
        "enc-lingala_zakaria" => {
            if (row.sura, row.aya) == (80, 30) && text.starts_with("ЗО. ") {
                text.drain(.."ЗО. ".len());
            }
            if text.contains('0') {
                *text = text.replace(" 0 ", " o ");
            }
            if text.contains(|c| ('\u{0400}'..='\u{04ff}').contains(&c)) {
                // Dans cette édition latine les glyphes italiques ont été lus en cyrillique.
                *text = text
                    .replace("В окота", "Bokoma")
                    .replace("шоке", "moke")
                    .replace("тоуі", "moyi")
                    .replace("тріо", "mpio")
                    .replace("ekokakiтропа", "ekokaki mpona")
                    .replace("binoтропа", "bino mpona")
                    .replace("bozongaтропа", "bozonga mpona")
                    .chars()
                    .map(|c| match c {
                        'М' => 'M',
                        'Т' => 'T',
                        'В' => 'B',
                        'А' => 'A',
                        'О' => 'O',
                        'о' => 'o',
                        'р' => 'p',
                        'к' => 'k',
                        'т' => 'm',
                        'е' => 'e',
                        'а' => 'a',
                        'п' => 'n',
                        'у' => 'y',
                        'і' | 'ї' => 'i',
                        _ => c,
                    })
                    .collect();
            }
        }
        _ => {}
    }
    if text.contains('?')
        && matches!(
            id,
            "enc-spanish_montada_eu"
                | "enc-turkish_rwwad"
                | "enc-turkish_shahin"
                | "enc-turkish_shaban"
                | "enc-fulani_rwwad"
                | "enc-punjabi_arif"
                | "enc-amharic_sadiq"
                | "enc-oromo_rwwad"
                | "enc-kinyarwanda_assoc"
                | "enc-somali_yacob"
        )
    {
        static JOINED: OnceLock<regex::Regex> = OnceLock::new();
        let re = JOINED.get_or_init(|| regex::Regex::new(r"\?(\p{L})").unwrap());
        if let std::borrow::Cow::Owned(clean) = re.replace_all(text, "? $1") {
            *text = clean;
        }
    }
    let trimmed =
        text.trim_matches(|c: char| c.is_whitespace() || c == '\u{200b}' || c == '\u{feff}');
    if trimmed.len() != text.len() {
        *text = trimmed.to_owned();
    }
}

/// L'en-tête de page du CSV occupe 26:87. L'édition imprimée reprend à 26:100 en page suivante.
fn restore_lingala(rows: &mut [Verse]) -> Result<()> {
    let Some(i) = rows.iter().position(|v| {
        v.sura == 26
            && v.aya == 87
            && v.translation
                .starts_with("Suratu Ach-Chu’arâ Eteni 19 Л 535")
    }) else {
        return Ok(());
    };
    let block = rows.get_mut(i..i + 14).ok_or("verses")?;
    if !block
        .iter()
        .enumerate()
        .all(|(n, v)| v.sura == 26 && v.aya == 87 + n && v.footnotes.is_empty())
        || !block[1].translation.starts_with("Mpe koyokisa ngai")
        || !block[13].translation.starts_with("Kasi ezali sé batomboki")
    {
        return Err("verses".into());
    }
    for n in 0..13 {
        block[n].translation = std::mem::take(&mut block[n + 1].translation);
    }
    block[13].translation = "Mpe (lelo), tozali na molobeli te,".into();
    Ok(())
}

/// Conserve le CSV original sur disque et restitue texte et notes séparément.
fn verses(item: &Item, bytes: &[u8]) -> Result<Vec<Verse>> {
    let mut rows: Vec<Verse> = if let Some(key) = item.id.strip_prefix("enc-") {
        let mut reader = csv::ReaderBuilder::new()
            .has_headers(false)
            .from_reader(bytes);
        let mut records = reader.records();
        let header = records.next().ok_or("header")?.map_err(err)?;
        let info = header.get(0).ok_or("info")?;
        if !info.contains(&format!("Translation ID: {key}"))
            || !info.contains(&format!("v{}-", item.version))
        {
            return Err("edition".into());
        }
        let fields = records.next().ok_or("fields")?.map_err(err)?;
        if !fields
            .iter()
            .eq(["id", "sura", "aya", "translation", "footnotes"])
        {
            return Err("columns".into());
        }
        records
            .map(|r| r.and_then(|r| r.deserialize(Some(&fields))).map_err(err))
            .collect::<Result<_>>()?
    } else {
        #[derive(Deserialize)]
        struct Document {
            key: String,
            version: String,
            verses: Vec<Verse>,
        }
        let doc: Document = serde_json::from_slice(bytes).map_err(err)?;
        if format!("qc-{}", doc.key) != item.id || doc.version != item.version {
            return Err("edition".into());
        }
        doc.verses
    };
    let mut seen = HashSet::new();
    if rows.len() != 6236
        || rows.iter().any(|r| {
            r.sura == 0
                || r.sura > 114
                || r.aya == 0
                || r.aya > COUNTS[r.sura - 1]
                || r.translation.trim().is_empty()
                || !seen.insert((r.sura, r.aya))
        })
    {
        return Err("verses".into());
    }
    if item.id == "enc-lingala_zakaria" {
        restore_lingala(&mut rows)?;
    }
    for row in &mut rows {
        clean_verse(&item.id, row);
        if row.translation.trim().is_empty() {
            return Err("verses".into());
        }
    }
    Ok(rows)
}

/// Résout le dossier activé sans interpréter de chemins provenant du projet.
fn active(base: &Path, id: &str) -> Result<(Item, PathBuf)> {
    if !valid(id) {
        return Err("id".into());
    }
    let dir = base.join(id);
    let mut item: Item =
        serde_json::from_slice(&fs::read(dir.join("current.json")).map_err(err)?).map_err(err)?;
    if item.id != id
        || item.sha256.len() != 64
        || !item.sha256.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("receipt".into());
    }
    if let Some((provider @ ("enc" | "qc"), _)) = id.split_once('-') {
        // Les éditions ajoutées depuis l'administration gardent leur reçu même après un retrait.
        if let Some(pinned) = pinned_editions(provider)?.iter().find(|p| p.id == id) {
            if item.sha256 != pinned.sha256 || item.version != pinned.version {
                return Err("integrity".into());
            }
            item = pinned.clone();
        } else if provider == "enc" {
            return Err("unknown".into());
        }
    }
    let path = dir.join(&item.sha256);
    Ok((item, path))
}

/// Retrouve la page locale pour le rendu natif, sans requête réseau.
pub fn page(app: &tauri::AppHandle, id: &str, n: u16) -> Result<Vec<u8>> {
    let (_, dir) = active(&root(app)?, id)?;
    let bytes = fs::read(dir.join(n.to_string())).map_err(err)?;
    #[cfg(feature = "native-preview")]
    if id == "qpc4" {
        let bytes = if bytes.starts_with(b"wOF2") {
            woff2_patched::convert_woff2_to_ttf(&mut &bytes[..]).map_err(err)?
        } else {
            bytes
        };
        return tajweed_page(bytes);
    }
    Ok(bytes)
}

/// Remplace uniquement l’encre de base QPC4 par currentColor dans la copie en mémoire.
#[cfg(feature = "native-preview")]
pub(crate) fn tajweed_page(mut bytes: Vec<u8>) -> Result<Vec<u8>> {
    use rustybuzz::ttf_parser::{RawFace, Tag};
    let record = RawFace::parse(&bytes, 0)
        .map_err(err)?
        .table_records
        .into_iter()
        .find(|r| r.tag == Tag::from_bytes(b"COLR"))
        .ok_or("COLR")?;
    let table = bytes
        .get_mut(record.offset as usize..)
        .and_then(|data| data.get_mut(..record.length as usize))
        .ok_or("COLR")?;
    // COLR v0 : offset et nombre de LayerRecords, chacun formé de deux u16.
    let header = table.get(..14).ok_or("COLR")?;
    if header[..2] == [0, 0] {
        let start = u32::from_be_bytes(header[8..12].try_into().unwrap()) as usize;
        let count = u16::from_be_bytes([header[12], header[13]]) as usize;
        let layers = table
            .get_mut(start..)
            .and_then(|data| data.get_mut(..count * 4))
            .ok_or("COLR")?;
        for layer in layers.chunks_exact_mut(4) {
            if layer[2..] == [0, 0] {
                layer[2..].fill(0xff);
            }
        }
    }
    Ok(bytes)
}

/// Ne décompresse que l'entrée demandée en mémoire, jamais de chemin d'archive sur disque.
fn entry(dir: &Path, name: &str) -> Result<Vec<u8>> {
    let file = fs::File::open(dir.join("data")).map_err(err)?;
    let mut archive = zip::ZipArchive::new(file).map_err(err)?;
    let mut member = archive.by_name(name).map_err(err)?;
    if member.size() > 16 * 1024 * 1024 {
        return Err("size".into());
    }
    let mut bytes = Vec::new();
    member
        .by_ref()
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    if bytes.len() > 16 * 1024 * 1024 {
        return Err("size".into());
    }
    Ok(bytes)
}

/// Lit une entrée de pack activé pour la prévisualisation et l'export.
pub fn asset(app: &tauri::AppHandle, id: &str, name: &str) -> Result<Vec<u8>> {
    let (_, dir) = active(&root(app)?, id)?;
    if id == "calligraphy" && CALLIGRAPHY_FONTS.contains(&name) {
        return fs::read(dir.join(name)).map_err(err);
    }
    entry(&dir, name)
}

const CALLIGRAPHY_FONTS: [&str; 6] = [
    "qc-surah-v1.ttf",
    "qc-surah-v2.ttf",
    "qc-surah-v4.ttf",
    "qc-surah-color.ttf",
    "qc-surah-header.ttf",
    "qc-surah-elgharib.woff2",
];

#[derive(Deserialize)]
struct CalligraphyFile {
    path: String,
    size: usize,
    sha256: String,
}

/// Aucune police distante ne peut remplacer la version approuvée sans contrôle de son contenu.
async fn font_download(
    url: &str,
    size: usize,
    digest: &str,
    progress: impl Fn(usize),
) -> Result<Vec<u8>> {
    let bytes = get(url, size, progress).await?;
    if bytes.len() != size || hash(&bytes) != digest {
        return Err("integrity".into());
    }
    Ok(bytes)
}

/// Conserve les fontes de titres à leur source, avec une empreinte par fichier.
async fn calligraphy_fonts(
    dir: &Path,
    previous: Option<&Path>,
    item: &Item,
    progress: &Channel<usize>,
) -> Result<()> {
    let files: HashMap<String, CalligraphyFile> =
        serde_json::from_slice(&entry(dir, "fonts.json").map_err(|e| format!("archive: {e}"))?)
            .map_err(|e| format!("archive: {e}"))?;
    if files.len() != CALLIGRAPHY_FONTS.len() {
        return Err("calligraphy".into());
    }
    let mut total = item.size;
    for (name, file) in files {
        if !CALLIGRAPHY_FONTS.contains(&name.as_str())
            || file.size > 16 * 1024 * 1024
            || file.path.contains("..")
            || file.path.starts_with('/')
        {
            return Err("calligraphy".into());
        }
        let path = dir.join(&name);
        if !fs::read(&path).is_ok_and(|bytes| hash(&bytes) == file.sha256) {
            // Les six titres externes peuvent déjà être présents dans le pack précédent.
            if let Some(bytes) = previous
                .filter(|old| *old != dir)
                .and_then(|old| fs::read(old.join(&name)).ok())
                .filter(|bytes| bytes.len() == file.size && hash(bytes) == file.sha256)
            {
                save(&path, &bytes)?;
                total += file.size;
                continue;
            }
            let base = if name.ends_with(".woff2") {
                "https://am9li9.com/fonts/"
            } else {
                "https://quranfonts.com/fonts/"
            };
            let url = format!("{base}{}", file.path);
            let bytes = font_download(&url, file.size, &file.sha256, |n| {
                let _ = progress.send(total + n);
            })
            .await
            .map_err(|e| format!("calligraphy: {e}"))?;
            save(&path, &bytes)?;
        }
        total += file.size;
    }
    if total != item.size + item.fonts
        || entry(dir, "qc-markers.ttf")?.is_empty()
        || (item.version == "3" && entry(dir, "qc-elgharib.ttf")?.is_empty())
    {
        return Err("calligraphy".into());
    }
    Ok(())
}

/// Renvoie des octets directement à la WebView pour éviter un tableau JSON par police.
#[tauri::command]
pub async fn resource_read(
    app: tauri::AppHandle,
    id: String,
    name: String,
) -> Result<tauri::ipc::Response> {
    let bytes = if let Ok(n) = name.parse::<u16>() {
        page(&app, &id, n)?
    } else {
        asset(&app, &id, &name)?
    };
    Ok(tauri::ipc::Response::new(bytes))
}

/// Authentifie la source locale avant de lire les versets.
#[tauri::command]
pub async fn resource_verses(app: tauri::AppHandle, id: String) -> Result<Value> {
    let _guard = lock(&id).await;
    let (item, dir) = active(&root(&app)?, &id)?;
    let bytes = fs::read(dir.join("data")).map_err(err)?;
    if hash(&bytes) != item.sha256 {
        return Err("checksum".into());
    }
    Ok(json!({"version":item.version,"verses":verses(&item,&bytes)?}))
}

/// Mesure les fichiers présents, y compris une installation interrompue.
fn disk(dir: &Path) -> u64 {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| {
            if e.file_type().is_ok_and(|t| t.is_dir()) {
                disk(&e.path())
            } else {
                e.metadata().map_or(0, |m| m.len())
            }
        })
        .sum()
}

/// Inventorie les installations et les transferts partiels sans accès distant.
#[tauri::command]
pub async fn resource_list(app: tauri::AppHandle) -> Result<Value> {
    let base = root(&app)?;
    let mut result = json!({});
    for dir in fs::read_dir(&base).map_err(err)?.flatten() {
        if !dir.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let id = dir.file_name().to_string_lossy().to_string();
        if !valid(&id) {
            continue;
        }
        let item = active(&base, &id)
            .ok()
            .filter(|(_, path)| path.join("data").is_file())
            .map(|(item, _)| item);
        result[&id] = json!({"bytes":disk(&dir.path()),"item":item});
    }
    Ok(result)
}

/// Supprime uniquement le dossier d'une ressource du profil.
#[tauri::command]
pub async fn resource_remove(app: tauri::AppHandle, id: String) -> Result<()> {
    if !valid(&id) || id == "qpc2" {
        return Err("id".into());
    }
    let _guard = lock(&id).await;
    fs::remove_dir_all(root(&app)?.join(id)).map_err(err)?;
    GENERATION.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    Ok(())
}

/// Accepte une page d'origine uniquement si son empreinte figure dans le manifeste vérifié.
fn valid_page(bytes: &[u8], sha: &str, n: usize, item: &Item) -> bool {
    let digest = hash(bytes);
    digest == sha
        || item
            .fallback
            .as_ref()
            .and_then(|f| f.alternatives.get(&n.to_string()))
            == Some(&digest)
}

/// Reprend les pages manquantes depuis l'archive GitHub sans charger 98 Mo en mémoire sur mobile.
async fn backup_pages(
    dir: &Path,
    item: &Item,
    list: &[(usize, String)],
    progress: &Channel<usize>,
) -> Result<()> {
    let backup = item.fallback.as_ref().ok_or("fallback")?;
    if item.id != "qpc2" || backup.size == 0 || backup.size > 128 * 1024 * 1024 {
        return Err("size".into());
    }
    let name = format!("qpc2-fonts-{}.zip", item.version);
    let url = format!("{RELEASE}/{name}");
    let mirror = format!("{MIRROR}/{name}");
    let file = stream_archive(http(), &url, Some(&mirror), dir, backup, |received| {
        let _ = progress
            .send(item.size + (item.fonts as u64 * received as u64 / backup.size as u64) as usize);
    }).await?;
    let mut zip = zip::ZipArchive::new(file.as_file()).map_err(err)?;
    for (i, (_, sha)) in list.iter().enumerate() {
        let n = i + 1;
        let path = dir.join(n.to_string());
        if fs::read(&path).is_ok_and(|bytes| valid_page(&bytes, sha, n, item)) {
            continue;
        }
        let mut bytes = Vec::new();
        zip.by_name(&n.to_string())
            .map_err(err)?
            .take(2 * 1024 * 1024 + 1)
            .read_to_end(&mut bytes)
            .map_err(err)?;
        if bytes.len() > 2 * 1024 * 1024 || !valid_page(&bytes, sha, n, item) {
            return Err("integrity".into());
        }
        save(&path, &bytes)?;
    }
    Ok(())
}

/// Reprend le ZIP de secours interrompu en conservant le préfixe et son empreinte en mémoire constante.
async fn stream_archive(
    client: &reqwest::Client,
    primary: &str,
    mirror: Option<&str>,
    dir: &Path,
    backup: &Fallback,
    progress: impl Fn(usize),
) -> Result<NamedTempFile> {
    use std::io::Seek;
    let write = |e| format!("write: {e}");
    let mut file = NamedTempFile::new_in(dir).map_err(write)?;
    let mut received = 0;
    let mut digest = Sha256::new();
    let mut url = primary;
    let mut mirror = mirror;
    let mut attempt = 0;
    loop {
        let result: Result<()> = async {
            let mut request = client.get(url).timeout(Duration::from_secs(900));
            if received > 0 {
                request = request.header("Range", format!("bytes={received}-"));
            }
            let mut response = request
                .send()
                .await
                .and_then(reqwest::Response::error_for_status)
                .map_err(network_error)?;
            if response.status() == reqwest::StatusCode::PARTIAL_CONTENT {
                let expected = format!("bytes {received}-{}/{}", backup.size - 1, backup.size);
                if response
                    .headers()
                    .get("content-range")
                    .and_then(|h| h.to_str().ok())
                    != Some(&expected)
                {
                    return Err("range".into());
                }
            } else if received > 0 {
                // Une passerelle sans Range renvoie le fichier entier.
                file.rewind().map_err(write)?;
                digest = Sha256::new();
                received = 0;
            }
            while let Some(chunk) = response.chunk().await.map_err(network_error)? {
                if chunk.len() > backup.size - received {
                    return Err("size".into());
                }
                file.write_all(&chunk).map_err(write)?;
                digest.update(&chunk);
                received += chunk.len();
                progress(received);
            }
            if received != backup.size {
                return Err("network".into());
            }
            if format!("{:x}", digest.finalize_reset()) != backup.sha256 {
                return Err("integrity".into());
            }
            Ok(())
        }
        .await;
        match result {
            Ok(()) => return Ok(file),
            Err(e) if e.starts_with("write:") => return Err(e),
            Err(e) if attempt < 2 && transient(&e) && received < backup.size => {
                tokio::time::sleep(Duration::from_millis(400 << attempt)).await;
                attempt += 1;
            }
            Err(e) => {
                let Some(next) = mirror.take() else { return Err(e) };
                url = next;
                attempt = 0;
                // Le miroir sert le même ZIP. Ne conserver que les préfixes interrompus.
                if !transient(&e) || received >= backup.size {
                    file.rewind().map_err(write)?;
                    received = 0;
                    digest = Sha256::new();
                }
            }
        }
    }
}

/// Le reçu est écrit après validation des 604 polices. Une modification déclenche le contrôle complet.
fn pages_unchanged(dir: &Path, receipt: &Path) -> bool {
    let Ok(stamp) = fs::metadata(receipt).and_then(|m| m.modified()) else {
        return false;
    };
    let Ok(files) = fs::read_dir(dir) else {
        return false;
    };
    let mut found = [false; 604];
    for file in files.flatten() {
        let name = file.file_name();
        let Some(n @ 1..=604) = name.to_str().and_then(|s| s.parse::<usize>().ok()) else {
            continue;
        };
        if name != std::ffi::OsStr::new(&n.to_string())
            || !file.metadata().is_ok_and(|m| {
                m.is_file() && m.len() > 0 && m.modified().is_ok_and(|date| date < stamp)
            })
        {
            return false;
        }
        found[n - 1] = true;
    }
    found.into_iter().all(|present| present)
}

/// Conserve les pages inchangées même si le ZIP des tables a changé d'empreinte.
fn reuse_page(
    dir: &Path,
    previous: Option<&Path>,
    item: &Item,
    n: usize,
    sha: &str,
) -> Result<bool> {
    let path = dir.join(n.to_string());
    if fs::read(&path).is_ok_and(|bytes| valid_page(&bytes, sha, n, item)) {
        return Ok(true);
    }
    if let Some(old) = previous.filter(|old| *old != dir) {
        if let Ok(bytes) = fs::read(old.join(n.to_string())) {
            if valid_page(&bytes, sha, n, item) {
                save(&path, &bytes)?;
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// Groupe les pages contiguës du ZIP non compressé, sans redemander les pages déjà validées.
async fn archive_pages(
    dir: &Path,
    item: &Item,
    list: &[(usize, String)],
    missing: &[usize],
    progress: &Channel<usize>,
    mut done: usize,
) -> Result<()> {
    let backup = item.fallback.as_ref().ok_or("fallback")?;
    let ranges: Vec<(usize, usize)> =
        serde_json::from_slice(&entry(dir, "ranges.json")?).map_err(err)?;
    if ranges.len() != 604
        || backup.size > 128 * 1024 * 1024
        || ranges.iter().any(|&(start, len)| {
            len == 0
                || len > 2 * 1024 * 1024
                || start > backup.size.saturating_sub(len)
                || len > backup.size
        })
        || ranges.windows(2).any(|w| w[0].0 + w[0].1 > w[1].0)
    {
        return Err("range".into());
    }
    let mut pending = missing;
    while let Some(&first) = pending.first() {
        let start = ranges[first - 1].0;
        let mut count = 1;
        while let Some(&next) = pending.get(count) {
            let (offset, len) = ranges[next - 1];
            if next != first + count || offset + len - start > 4 * 1024 * 1024 {
                break;
            }
            count += 1;
        }
        let (last, len) = ranges[first + count - 2];
        let size = last + len - start;
        let batch = &pending[..count];
        let ranges_ref = &ranges;
        let bytes = with_mirror(|base| async move {
            let url = format!("{base}/qpc2-fonts-{}.zip", item.version);
            let bytes = fetch(http(), &url, size, Some((start, backup.size)), |_| {}).await?;
            for &n in batch {
                let (offset, len) = ranges_ref[n - 1];
                if !valid_page(
                    &bytes[offset - start..offset - start + len],
                    &list[n - 1].1,
                    n,
                    item,
                ) {
                    return Err("integrity".into());
                }
            }
            Ok(bytes)
        })
        .await?;
        for &n in batch {
            let (offset, len) = ranges[n - 1];
            save(
                &dir.join(n.to_string()),
                &bytes[offset - start..offset - start + len],
            )?;
            done += list[n - 1].0;
        }
        let _ = progress.send(done);
        pending = &pending[count..];
    }
    Ok(())
}

/// Vérifie les pages déjà reçues et reprend uniquement les fichiers manquants ou altérés.
async fn pages(
    dir: &Path,
    previous: Option<&Path>,
    item: &Item,
    progress: &Channel<usize>,
) -> Result<()> {
    let list: Vec<(usize, String)> =
        serde_json::from_slice(&entry(dir, "pages.json").map_err(|e| format!("archive: {e}"))?)
            .map_err(|e| format!("archive: {e}"))?;
    if list.len() != 604
        || list
            .iter()
            .any(|(size, _)| *size == 0 || *size > 2 * 1024 * 1024)
        || list.iter().map(|p| p.0).sum::<usize>() != item.fonts
    {
        return Err("pages".into());
    }
    let alternate: Vec<(usize, String)> = if matches!(item.id.as_str(), "qpc1" | "qpc4")
        && item.version.parse::<u64>().unwrap_or_default() >= 3
    {
        serde_json::from_slice(&entry(dir, "alternate.json")?).map_err(err)?
    } else {
        Vec::new()
    };
    if !alternate.is_empty()
        && (alternate.len() != 604
            || alternate
                .iter()
                .any(|(size, _)| *size == 0 || *size > 2 * 1024 * 1024))
    {
        return Err("pages".into());
    }
    let mut missing = Vec::new();
    let mut done = item.size;
    for (index, (size, sha)) in list.iter().enumerate() {
        let n = index + 1;
        let reused = reuse_page(dir, previous, item, n, sha)?;
        let alternate_ready = if let Some((_, digest)) = alternate.get(index).filter(|_| !reused) {
            reuse_page(dir, previous, item, n, digest)?
        } else {
            false
        };
        if reused || alternate_ready {
            done += size;
        } else {
            missing.push(n);
        }
    }
    let _ = progress.send(done);
    if missing.is_empty() {
        return Ok(());
    }
    if item.id == "qpc2" && item.fallback.is_some() && item.version != "1" {
        match archive_pages(dir, item, &list, &missing, progress, done).await {
            Ok(()) => return Ok(()),
            Err(error) if error.starts_with("write:") => return Err(error),
            // Certaines passerelles ignorent Range. Les blocs déjà reçus restent sur disque.
            Err(_) => {}
        }
    }
    let load = |n: usize| {
        let (size, sha) = &list[n - 1];
        let other = alternate.get(n - 1);
        async move {
            if item.id == "qpc2" && reuse_page(dir, None, item, n, sha)? {
                return Ok(*size);
            }
            let relative = if item.id == "qpc4" {
                format!("v4/colrv1/ttf/p{n}.ttf")
            } else {
                format!("v{}/woff2/p{n}.woff2", &item.id[3..])
            };
            let url = format!("https://verses.quran.foundation/fonts/quran/hafs/{relative}");
            let bytes = match font_download(&url, *size, sha, |_| {}).await {
                Ok(bytes) => bytes,
                Err(_) if item.id == "qpc2" && item.fallback.is_some() => return Err("cdn".into()),
                Err(e) => {
                    let Some((length, digest)) = other else {
                        return Err(format!("cdn: {e}"));
                    };
                    let backup = if item.id == "qpc4" {
                        url.replace("/ttf/", "/woff2/").replace(".ttf", ".woff2")
                    } else {
                        url.replace("/woff2/", "/ttf/").replace(".woff2", ".ttf")
                    };
                    font_download(&backup, *length, digest, |_| {})
                        .await
                        .map_err(|e| format!("cdn: {e}"))?
                }
            };
            save(&dir.join(n.to_string()), &bytes)?;
            Ok::<_, String>(*size)
        }
    };
    let mut pending = Box::pin(stream::iter(missing).map(load).buffer_unordered(5));
    loop {
        match pending.try_next().await {
            Ok(Some(size)) => {
                done += size;
                let _ = progress.send(done);
            }
            Ok(None) => return Ok(()),
            Err(error) if error == "cdn" => {
                drop(pending);
                return backup_pages(dir, item, &list, progress)
                    .await
                    .map_err(|e| if e.starts_with("write:") { e } else { format!("backup: {e}") });
            }
            Err(error) => return Err(error),
        }
    }
}

/// Retrouve uniquement une ressource du catalogue validé sur disque.
fn catalog_item(base: &Path, provider: &str, id: &str) -> Result<Item> {
    if provider == "qc" {
        if let Ok(bytes) = fs::read(base.join(QC_CATALOG)) {
            if let Ok(items) = qc_editions(&bytes) {
                return items
                    .into_iter()
                    .find(|i| i.id == id)
                    .ok_or("unknown".into());
            }
        }
    }
    if provider != "packs" {
        return pinned_editions(provider)?
            .iter()
            .find(|i| i.id == id)
            .cloned()
            .ok_or("unknown".into());
    }
    let bytes = fs::read(base.join(format!("{provider}.json"))).map_err(err)?;
    let catalog: Catalog = serde_json::from_slice(&bytes).map_err(err)?;
    catalog
        .items
        .into_iter()
        .find(|i| i.id == id)
        .ok_or("unknown".into())
}

/// Les nouvelles éditions sont publiées par clé et vérifiées par empreinte avant usage.
fn edition_url(item: &Item) -> String {
    if let Some(key) = item.id.strip_prefix("qc-") {
        if pinned_editions("qc").is_ok_and(|items| !items.iter().any(|p| p.id == item.id)) {
            return format!("{TRANSLATIONS}/{key}");
        }
    }
    format!("{MIRROR}/translations/{}", item.sha256)
}

/// Applique les mêmes limites et contrôles pour l'aperçu et l'installation.
async fn checked_download(
    item: &Item,
    url: String,
    progress: Option<&Channel<usize>>,
) -> Result<(Vec<u8>, String)> {
    let bytes = get(&url, item.size.min(64 * 1024 * 1024), |n| {
        if let Some(channel) = progress {
            let _ = channel.send(n);
        }
    })
    .await?;
    let sha = hash(&bytes);
    if bytes.len() != item.size || (!item.sha256.is_empty() && item.sha256 != sha) {
        return Err("integrity".into());
    }
    Ok((bytes, sha))
}

/// Lit en mémoire une édition distante sans créer de fichier ni changer l'inventaire.
#[tauri::command]
pub async fn resource_preview(app: tauri::AppHandle, id: String) -> Result<Value> {
    if !valid(&id) {
        return Err("id".into());
    }
    let provider = if id.starts_with("enc-") { "enc" } else { "qc" };
    let item = catalog_item(&root(&app)?, provider, &id)?;
    let (bytes, _) = checked_download(&item, edition_url(&item), None).await?;
    Ok(json!({"version":item.version,"verses":verses(&item,&bytes)?}))
}

/// Installe depuis le catalogue de confiance. La copie précédente reste active jusqu'à validation complète.
#[tauri::command]
pub async fn resource_install(
    app: tauri::AppHandle,
    id: String,
    force: bool,
    progress: Channel<usize>,
) -> Result<Item> {
    if !valid(&id) {
        return Err("id".into());
    }
    let _guard = lock(&id).await;
    let base = root(&app)?;
    // Résoudre le chemin avant de créer les sous-dossiers longs (empreinte SHA-256).
    #[cfg(windows)]
    let base = base.canonicalize().unwrap_or(base);
    let pack = PACKS.contains(&id.as_str());
    let provider = if pack {
        "packs"
    } else if id.starts_with("enc-") {
        "enc"
    } else {
        "qc"
    };
    let mut item = catalog_item(&base, provider, &id).map_err(|e| format!("catalog: {e}"))?;
    let previous = active(&base, &id).ok();
    // Une mise à jour inachevée ne doit pas rendre le dernier pack valide inutilisable hors ligne.
    if pack && !force {
        if let Some((old, _)) = &previous {
            if old.sha256 != item.sha256 {
                item = old.clone();
            }
        }
    }
    if let Some((old, path)) = &previous {
        if !pack && old.sha256 != item.sha256 {
            return Err("integrity".into());
        }
        if !pack
            && !force
            && old.version == item.version
            && old.file == item.file
            && (item.sha256.is_empty() || item.sha256 == old.sha256)
            && fs::read(path.join("data")).is_ok_and(|bytes| hash(&bytes) == old.sha256)
        {
            return Ok(old.clone());
        }
    }
    let file = if pack {
        if item.version.parse::<u64>().is_err()
            || item.sha256.len() != 64
            || !item.sha256.bytes().all(|c| c.is_ascii_hexdigit())
        {
            return Err("pack".into());
        }
        format!("{id}-{}.zip", item.version)
    } else {
        edition_url(&item)
    };
    let folder = base.join(&id);
    let cached = pack
        && fs::read(folder.join(&item.sha256).join("data")).is_ok_and(|b| hash(&b) == item.sha256);
    if cached && !force && id.starts_with("qpc") {
        if let Some((old, path)) = &previous {
            if old.sha256 == item.sha256 && pages_unchanged(path, &folder.join("current.json")) {
                return Ok(old.clone());
            }
        }
    }
    if !cached {
        let download = |url: String| checked_download(&item, url, Some(&progress));
        let (bytes, sha) = if pack {
            with_mirror(|base| download(format!("{base}/{file}")))
                .await
                .map_err(|e| format!("download: {e}"))?
        } else {
            download(file).await?
        };
        if !pack {
            verses(&item, &bytes)?;
        }
        item.sha256 = sha;
        let dir = folder.join(&item.sha256);
        fs::create_dir_all(&dir).map_err(|e| format!("write: {e}"))?;
        save(&dir.join("data"), &bytes)?;
    }
    let dir = folder.join(&item.sha256);
    if id == "calligraphy" {
        calligraphy_fonts(
            &dir,
            previous.as_ref().map(|(_, path)| path.as_path()),
            &item,
            &progress,
        )
        .await?;
    }
    if id.starts_with("qpc") {
        pages(
            &dir,
            previous.as_ref().map(|(_, path)| path.as_path()),
            &item,
            &progress,
        )
        .await?
    }
    save(
        &folder.join("current.json"),
        &serde_json::to_vec(&item).map_err(err)?,
    )?;
    if force
        || previous
            .as_ref()
            .map_or(true, |(old, _)| old.sha256 != item.sha256)
    {
        GENERATION.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }
    if let Some((_, old)) = previous {
        if old != dir {
            let _ = fs::remove_dir_all(old);
        }
    }
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Rejoue l'installation isolée d'un instantané publié, y compris une reprise après interruption.
    #[tokio::test]
    #[ignore = "QC_PACK_FIXTURE pointe vers un catalogue et ses ZIP de test"]
    async fn published_font_packs() {
        let fixtures = PathBuf::from(std::env::var_os("QC_PACK_FIXTURE").unwrap());
        let catalog = packs(
            serde_json::from_slice(&fs::read(fixtures.join("catalog.json")).unwrap()).unwrap(),
        )
        .unwrap();
        for item in catalog.iter().filter(|p| p.id.starts_with("qpc")) {
            let temp = tempfile::tempdir().unwrap();
            let dir = temp.path();
            let data =
                fs::read(fixtures.join(format!("{}-{}.zip", item.id, item.version))).unwrap();
            assert_eq!(hash(&data), item.sha256);
            fs::write(dir.join("data"), data).unwrap();
            let channel = Channel::new(|_| Ok(()));
            if item.id == "qpc2" {
                pages(dir, None, item, &channel).await.unwrap();
                let first = fs::metadata(dir.join("1")).unwrap().modified().unwrap();
                fs::remove_file(dir.join("5")).unwrap();
                fs::write(dir.join("604"), b"corrupt").unwrap();
                let list: Vec<(usize, String)> =
                    serde_json::from_slice(&entry(dir, "pages.json").unwrap()).unwrap();
                archive_pages(dir, item, &list, &[5, 604], &channel, 0)
                    .await
                    .unwrap();
                assert_eq!(
                    fs::metadata(dir.join("1")).unwrap().modified().unwrap(),
                    first
                );
                for (i, (_, sha)) in list.iter().enumerate() {
                    let bytes = fs::read(dir.join((i + 1).to_string())).unwrap();
                    assert!(valid_page(&bytes, sha, i + 1, item));
                }
            } else {
                let list: Vec<(usize, String)> =
                    serde_json::from_slice(&entry(dir, "alternate.json").unwrap()).unwrap();
                assert_eq!(list.len(), 604);
                for n in [1, 155, 254, 565, 595, 604] {
                    let rel = if item.id == "qpc4" {
                        format!("v4/colrv1/woff2/p{n}.woff2")
                    } else {
                        format!("v1/ttf/p{n}.ttf")
                    };
                    let (len, digest) = &list[n - 1];
                    let bytes = font_download(
                        &format!("https://verses.quran.foundation/fonts/quran/hafs/{rel}"),
                        *len,
                        digest,
                        |_| {},
                    )
                    .await
                    .unwrap();
                    #[cfg(feature = "native-preview")]
                    if item.id == "qpc4" {
                        tajweed_page(woff2_patched::convert_woff2_to_ttf(&mut &bytes[..]).unwrap())
                            .unwrap();
                    } else {
                        rustybuzz::Face::from_slice(&bytes, 0).unwrap();
                    }
                }
            }
            eprintln!("{} verified", item.id);
        }
        let item = catalog.iter().find(|p| p.id == "calligraphy").unwrap();
        let data = checked_download(
            item,
            format!("{RELEASE}/calligraphy-{}.zip", item.version),
            None,
        )
        .await
        .unwrap()
        .0;
        let temp = tempfile::tempdir().unwrap();
        save(&temp.path().join("data"), &data).unwrap();
        calligraphy_fonts(temp.path(), None, item, &Channel::new(|_| Ok(())))
            .await
            .unwrap();
    }

    /// Une empreinte alternative ne valide ni une autre page ni des données altérées.
    #[test]
    fn fallback_only_for_approved_page() {
        let item:Item=serde_json::from_value(json!({"id":"qpc2","version":"2","size":1,"fallback":{"size":9,"sha256":"a".repeat(64),"alternatives":{"5":hash(b"original")}}})).unwrap();
        let digest = hash(b"current");
        assert!(valid_page(b"original", &digest, 5, &item));
        assert!(valid_page(b"current", &digest, 5, &item));
        assert!(!valid_page(b"original", &digest, 6, &item));
        assert!(!valid_page(b"changed", &digest, 5, &item));
    }

    /// Vérifie les deux listes embarquées sans catalogue local ni connexion.
    #[test]
    fn pinned_translation_catalog() {
        for (provider, count) in [("enc", 78), ("qc", 238)] {
            let items = pinned_editions(provider).unwrap();
            assert_eq!(items.len(), count);
            for item in items {
                let found = catalog_item(Path::new(""), provider, &item.id).unwrap();
                assert_eq!(
                    edition_url(&found),
                    format!("{MIRROR}/translations/{}", item.sha256)
                );
            }
        }
    }

    /// Une publication modifie les crédits, conserve les textes connus et valide les ajouts.
    #[test]
    fn qc_catalog_hotfix() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join(QC_CATALOG);
        let mut row = json!({
            "key":"fr-test", "title":"Test", "author":"Auteur", "source":"https://example.org",
            "language_iso_code":"fr", "version":"2", "direction":"ltr", "size":500, "sha256":"a".repeat(64)
        });
        let mut known = row.clone();
        known["key"] = json!("fr-hamidullah");
        let bytes = serde_json::to_vec(&json!({"translations":[known, row]})).unwrap();
        save(&path, &bytes).unwrap();
        let original = catalog_item(Path::new(""), "qc", "qc-fr-hamidullah").unwrap();
        let updated = catalog_item(root.path(), "qc", &original.id).unwrap();
        assert_eq!(updated.author, "Auteur");
        assert_eq!(updated.sha256, original.sha256);
        assert_eq!(updated.version, original.version);
        let new = catalog_item(root.path(), "qc", "qc-fr-test").unwrap();
        assert_eq!(edition_url(&new), format!("{TRANSLATIONS}/fr-test"));
        assert!(catalog_item(root.path(), "qc", "qc-tur-diyanetisleri").is_err());
        row["sha256"] = json!("z".repeat(64));
        assert!(qc_editions(&serde_json::to_vec(&json!({"translations":[row]})).unwrap()).is_err());
    }

    /// Le crédit corrigé s'applique à l'installation existante, sans accepter un autre texte.
    #[test]
    fn installed_turkish_credit() {
        let root = tempfile::tempdir().unwrap();
        let id = "qc-tur-diyanetisleri";
        let dir = root.path().join(id);
        fs::create_dir(&dir).unwrap();
        let receipt = dir.join("current.json");
        let mut item = catalog_item(root.path(), "qc", id).unwrap();
        item.author = "Diyanet Isleri".into();
        save(&receipt, &serde_json::to_vec(&item).unwrap()).unwrap();
        let (current, path) = active(root.path(), id).unwrap();
        assert_eq!(current.author, "Diyanet İşleri (Eski)");
        assert_eq!(path, dir.join(&item.sha256));
        item.sha256 = "0".repeat(64);
        save(&receipt, &serde_json::to_vec(&item).unwrap()).unwrap();
        assert!(active(root.path(), id).is_err());
    }

    /// Le serveur peut accepter la reprise, ignorer Range ou renvoyer un contenu altéré.
    #[tokio::test]
    async fn backup_resume() {
        let temp = tempfile::tempdir().unwrap();
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        let backup = Fallback {
            size: 6,
            sha256: hash(b"abcdef"),
            alternatives: HashMap::new(),
        };
        for (status, body, valid) in [
            (
                "206 Partial Content\r\nContent-Range: bytes 3-5/6",
                "def",
                true,
            ),
            ("200 OK", "abcdef", true),
            (
                "206 Partial Content\r\nContent-Range: bytes 2-4/6",
                "def",
                false,
            ),
            ("200 OK", "abcdeX", false),
        ] {
            let (url, requests) = crate::segmentation::resources::tests::server(vec![
                ("200 OK", b"abc".to_vec()),
                (status, body.as_bytes().to_vec()),
            ])
            .await;
            let file = stream_archive(&http, &url, None, temp.path(), &backup, |_| {}).await;
            assert_eq!(file.is_ok(), valid);
            if let Ok(file) = file {
                assert_eq!(fs::read(file.path()).unwrap(), b"abcdef");
            }
            assert!(requests.await.unwrap()[1]
                .to_lowercase()
                .contains("range: bytes=3-"));
        }
    }

    /// Une coupure au milieu d'un bloc ne doit pas faire redemander son préfixe.
    #[tokio::test]
    async fn resume_page_range() {
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        for (status, valid) in [
            ("206 Partial Content\r\nContent-Range: bytes 13-15/20", true),
            ("206 Partial Content\r\nContent-Range: bytes 12-14/20", false),
        ] {
            let (url, requests) = crate::segmentation::resources::tests::server(vec![
                ("206 Partial Content\r\nContent-Range: bytes 10-15/20", b"abc".to_vec()),
                (status, b"def".to_vec()),
            ])
            .await;
            let block = fetch(&http, &url, 6, Some((10, 20)), |_| {}).await;
            if valid {
                assert_eq!(block.unwrap(), b"abcdef");
            } else {
                assert_eq!(block.unwrap_err(), "range");
            }
            let calls = requests.await.unwrap();
            assert!(calls[0].to_lowercase().contains("range: bytes=10-15"));
            assert!(calls[1].to_lowercase().contains("range: bytes=13-15"));
        }
    }

    /// Le miroir reprend le ZIP incomplet mais remplace un ZIP dont l'empreinte est fausse.
    #[tokio::test]
    async fn mirror_resumes_interrupted_archive() {
        use crate::segmentation::resources::tests::server;
        let temp = tempfile::tempdir().unwrap();
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        let backup = Fallback {
            size: 6,
            sha256: hash(b"abcdef"),
            alternatives: HashMap::new(),
        };
        for interrupted in [true, false] {
            let responses = if interrupted {
                vec![("200 OK", b"abc".to_vec()), ("503 Busy", vec![]), ("503 Busy", vec![])]
            } else {
                vec![("200 OK", b"wrong!".to_vec())]
            };
            let (url, primary) = server(responses).await;
            let (mirror, requests) = server(vec![if interrupted {
                ("206 Partial Content\r\nContent-Range: bytes 3-5/6", b"def".to_vec())
            } else {
                ("200 OK", b"abcdef".to_vec())
            }])
            .await;
            let file = stream_archive(&http, &url, Some(&mirror), temp.path(), &backup, |_| {})
                .await
                .unwrap();
            assert_eq!(fs::read(file.path()).unwrap(), b"abcdef");
            primary.await.unwrap();
            assert_eq!(requests.await.unwrap()[0].to_lowercase().contains("range: bytes=3-"), interrupted);
        }
    }

    /// Vérifie que le miroir ne reçoit aucune requête lorsque GitHub répond correctement.
    #[tokio::test]
    async fn mirror_only_after_failure() {
        for failure in [false, true] {
            let calls = std::cell::RefCell::new(Vec::new());
            let result = with_mirror(|base| {
                calls.borrow_mut().push(base);
                std::future::ready(if failure && base == RELEASE {
                    Err("integrity".into())
                } else {
                    Ok(base)
                })
            })
            .await
            .unwrap();
            assert_eq!(result, if failure { MIRROR } else { RELEASE });
            assert_eq!(calls.borrow().len(), if failure { 2 } else { 1 });
        }
    }

    /// Une nouvelle table ne doit pas invalider une page compatible ni réutiliser une page altérée.
    #[test]
    fn updated_pack_reuses_matching_pages() {
        let old = tempfile::tempdir().unwrap();
        let new = tempfile::tempdir().unwrap();
        let item: Item =
            serde_json::from_value(json!({"id":"qpc2","version":"2","size":1})).unwrap();
        let sha = hash(b"font");
        fs::write(old.path().join("1"), b"font").unwrap();
        fs::write(old.path().join("2"), b"oops").unwrap();
        assert!(reuse_page(new.path(), Some(old.path()), &item, 1, &sha).unwrap());
        assert_eq!(fs::read(new.path().join("1")).unwrap(), b"font");
        assert!(!reuse_page(new.path(), Some(old.path()), &item, 2, &sha).unwrap());
        assert!(!new.path().join("2").exists());
    }

    /// Le démarrage réutilise un pack complet et détecte une suppression ou une réécriture.
    #[test]
    fn cached_pages_follow_receipt() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path();
        let receipt = path.join("current.json");
        for n in 1..=604 {
            fs::write(path.join(n.to_string()), b"font").unwrap();
        }
        assert!(!pages_unchanged(path, &receipt));
        let stamp = SystemTime::now() + Duration::from_secs(60);
        fs::File::create(&receipt)
            .unwrap()
            .set_modified(stamp)
            .unwrap();
        assert!(pages_unchanged(path, &receipt));
        let page = path.join("42");
        fs::write(&page, b"oops").unwrap();
        fs::File::options()
            .write(true)
            .open(&page)
            .unwrap()
            .set_modified(stamp)
            .unwrap();
        assert!(!pages_unchanged(path, &receipt));
        fs::remove_file(page).unwrap();
        assert!(!pages_unchanged(path, &receipt));
    }

    /// Vérifie les marqueurs relevés dans les deux catalogues et les références à conserver.
    #[test]
    fn edition_numbering() {
        for (id, aya, raw, expected) in [
            ("enc-french_montada", 5, "5. Nous[5]", "Nous[5]"),
            ("enc-gujarati_omari", 12, "૧૨. શબ્દ", "શબ્દ"),
            ("enc-indonesian_sabiq", 1, "1.Dengan", "Dengan"),
            ("qc-es-garcia-tanzil", 88, "88, Coman", "Coman"),
            ("enc-turkish_shaban", 93, "92-93: Rabbine", "Rabbine"),
            ("enc-tamil_baqavi", 38, "37, 38. உரை", "உரை"),
            ("enc-uyghur_saleh", 161, "سۆز(160ـ161).", "سۆز."),
            ("enc-uyghur_saleh", 29, "سۆز(30 ـ 29).", "سۆز."),
            ("enc-uyghur_saleh", 2, "(2)(سۆز)", "(سۆز)"),
            ("enc-swahili_barawani", 5, "Moto. [5]", "Moto. [5]"),
            ("enc-other", 5, "5.12 kg", "5.12 kg"),
            ("enc-other", 5, "6. Autre (5)", "6. Autre (5)"),
            ("enc-other", 5, "5 jours", "5 jours"),
        ] {
            let mut text = raw.to_owned();
            strip_verse_number(id, aya, &mut text);
            assert_eq!(text, expected, "{id}");
        }
    }

    /// Conserve les mots, les chiffres significatifs et les renvois de notes.
    #[test]
    fn translation_markup() {
        for (id, raw, expected) in [
            ("qc-test", "  Texte [2]  ", "  Texte [2]  "),
            (
                "enc-other",
                "**Texte** __fort__ ~~mot~~ [2]",
                "Texte fort mot [2]",
            ),
            (
                "enc-other",
                "Chapitre 5, 300 ans et 9 jours",
                "Chapitre 5, 300 ans et 9 jours",
            ),
            ("enc-other", "Al-Qur`ān![1]", "Al-Qur`ān![1]"),
            (
                "enc-japanese_saeedsato",
                "使徒** アッラー*[1]",
                "使徒 アッラー[1]",
            ),
            (
                "enc-lingala_zakaria",
                "Мре тропа 0 kati",
                "Mpe mpona o kati",
            ),
            ("enc-fulani_rwwad", "ema66e 6e 16", "emaɓɓe ɓe 16"),
            ("enc-spanish_montada_eu", "¿Qué?Esto", "¿Qué? Esto"),
            ("enc-punjabi_arif", "ਸ?ਚੇ", "ਸੱਚੇ"),
            ("enc-oromo_ababor", "| Yeroo", "Yeroo"),
        ] {
            let mut row = Verse {
                sura: 3,
                aya: 19,
                translation: raw.into(),
                footnotes: String::new(),
            };
            clean_verse(id, &mut row);
            assert_eq!(row.translation, expected, "{id}");
        }
    }

    /// Vérifie une vraie édition en local lorsque le fichier d'audit est fourni.
    #[test]
    fn original_csv() {
        let Some(dir) = std::env::var_os("QC_RESOURCE_FIXTURES") else {
            return;
        };
        let dir = PathBuf::from(dir);
        let all = editions(
            "enc",
            serde_json::from_slice(&fs::read(dir.join("enc.json")).unwrap()).unwrap(),
        )
        .unwrap();
        for row in all {
            let path = dir.join(format!("{}.csv", &row.id[4..]));
            let raw = fs::read(path).unwrap();
            assert_eq!(raw.len(), row.size);
            let parsed = verses(&row, &raw).unwrap();
            for v in &parsed {
                assert!(
                    !v.translation.contains("**")
                        && !v.translation.contains('�')
                        && !v
                            .translation
                            .trim_start()
                            .starts_with(|c: char| c.is_ascii_digit() || ('૦'..='૯').contains(&c)),
                    "{} {}:{}",
                    row.id,
                    v.sura,
                    v.aya
                );
                if row.id == "enc-lingala_zakaria" && v.sura == 26 {
                    match v.aya {
                        87 => assert!(v.translation.starts_with("Mpe koyokisa")),
                        99 => assert!(v.translation.starts_with("Kasi ezali")),
                        100 => assert!(v.translation.contains("molobeli")),
                        101 => assert!(v.translation.starts_with("Ata moninga")),
                        _ => {}
                    }
                }
            }
            let mut reader = csv::ReaderBuilder::new()
                .has_headers(false)
                .from_reader(raw.as_slice());
            let changes = reader
                .records()
                .skip(2)
                .zip(&parsed)
                .filter(|(r, v)| r.as_ref().unwrap()[3] != v.translation)
                .count();
            if changes > 0 {
                println!("{}: {}", row.id, changes);
            }
            assert!(parsed.iter().all(|v| !v.translation.trim().is_empty()));
            if row.id == "enc-english_saheeh" {
                assert!(parsed[0].translation.contains("Allāh,[2]"));
                assert!(parsed[0].footnotes.contains("[3]"));
            }
            assert!(verses(&row, &raw[..raw.len() / 2]).is_err());
        }
    }

    /// Contrôle les fichiers JSON du catalogue Quran Caption lorsqu'ils sont disponibles localement.
    #[test]
    fn original_json() {
        let Some(dir) = std::env::var_os("QC_RESOURCE_FIXTURES") else {
            return;
        };
        let dir = PathBuf::from(dir);
        if !dir.join("qc.json").exists() {
            return;
        }
        let catalog = serde_json::from_slice(&fs::read(dir.join("qc.json")).unwrap()).unwrap();
        for row in editions("qc", catalog).unwrap() {
            let raw = fs::read(dir.join(format!("{}.qc", &row.id[3..]))).unwrap();
            assert_eq!(hash(&raw), row.sha256);
            let parsed = verses(&row, &raw).unwrap();
            assert!(parsed.iter().all(|v| !v.translation.trim().is_empty()));
            if row.id == "qc-es-garcia-tanzil" {
                assert!(parsed
                    .iter()
                    .find(|v| v.sura == 5 && v.aya == 88)
                    .unwrap()
                    .translation
                    .starts_with("Coman"));
            }
        }
    }

    /// Contrôle les 114 sourates, les références uniques et la ponctuation sans accès réseau.
    #[test]
    fn complete_edition() {
        let mut rows = Vec::new();
        let text = "  À, « … » [2]  ";
        for (i, count) in COUNTS.iter().enumerate() {
            for aya in 1..=*count {
                rows.push(json!({"sura":i+1,"aya":aya,"translation":text}));
            }
        }
        let item: Item =
            serde_json::from_value(json!({"id":"qc-test","version":"1","size":0})).unwrap();
        let mut doc = json!({"key":"test","version":"1","verses":rows});
        assert_eq!(
            verses(&item, &serde_json::to_vec(&doc).unwrap()).unwrap()[0].translation,
            text
        );
        doc["verses"][0]["aya"] = json!(2);
        assert!(verses(&item, &serde_json::to_vec(&doc).unwrap()).is_err());
    }

    /// Une édition sans CSV ne doit pas masquer les éditions valides qui la suivent.
    #[test]
    fn incomplete_editions() {
        let mut row = json!({"key":"fr","title":"French","version":"1","direction":"ltr",
            "language_iso_code":"fr","csv_size":123,"csv_url":"https://quranenc.com/downloads/csv/fr_v1-csv.1.csv"});
        let good = row.clone();
        row["csv_url"] = Value::Null;
        let items = editions("enc", json!({"translations":[{},row,good,good]})).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "enc-fr");
        assert!(editions("enc", json!({"translations":[row]})).is_err());
        assert!(editions("enc", json!({"translations":{}})).is_err());
    }

    /// Une archive ou une clé de catalogue incorrecte ne doit pas être activée.
    #[test]
    fn validation() {
        assert!(!valid("../bad"));
        assert!(!valid("c:/"));
        assert!(editions("enc", json!({"translations":[]})).is_err());
        assert!(editions("qc", json!({"translations":[]})).is_ok());
        assert!(packs(json!({})).is_err());
        let dir = tempfile::tempdir().unwrap();
        save(&dir.path().join("data"), b"corrupt").unwrap();
        assert!(entry(dir.path(), "pages.json").is_err());
    }
}
