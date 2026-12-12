use super::err;
use rustybuzz::{
    ttf_parser::{colr, GlyphId, RgbaColor, Tag, Transform},
    Face,
};
use std::{
    collections::VecDeque,
    fs,
    io::Read,
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};
use tauri::Manager;

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
const LIMIT: usize = 64 * 1024 * 1024;

/// Donne au lecteur et à l'encodeur accès aux mêmes ressources que la V3.
pub fn init(app: &tauri::AppHandle) {
    APP.get_or_init(|| app.clone());
}

#[derive(Debug)]
pub struct Font {
    bytes: Vec<u8>,
    index: u32,
    weight: u16,
    italic: bool,
    pub synthetic_bold: bool,
    pub synthetic_italic: bool,
}

impl Font {
    /// Ouvre une vue sur les octets déjà validés, sans recopier la police.
    pub fn face(&self) -> Face<'_> {
        let mut face = Face::from_slice(&self.bytes, self.index).expect("validated font");
        if face.is_variable() {
            face.set_variation(Tag::from_bytes(b"wght"), self.weight as f32);
            if self.italic {
                face.set_variation(Tag::from_bytes(b"ital"), 1.);
                face.set_variation(Tag::from_bytes(b"slnt"), -12.);
            }
        }
        face
    }
}

type Entry = (String, u16, bool, Result<Arc<Font>, String>);

/// Résout les familles CSS dans l'ordre et conserve aussi les échecs de résolution.
pub fn load(name: &str, weight: u16, italic: bool) -> Result<Arc<Font>, String> {
    static CACHE: Mutex<VecDeque<Entry>> = Mutex::new(VecDeque::new());
    let mut error = String::new();
    for family in name.split(',').map(|s| s.trim().trim_matches(['\'', '"'])) {
        let matches =
            |(n, w, i, _): &Entry| n.eq_ignore_ascii_case(family) && *w == weight && *i == italic;
        let mut cache = CACHE.lock().map_err(err)?;
        if let Some(i) = cache.iter().position(matches) {
            let item = cache.remove(i).unwrap();
            let result = item.3.clone();
            cache.push_back(item);
            match result {
                Ok(font) => return Ok(font),
                Err(e) => {
                    error = e;
                    continue;
                }
            }
        }
        // Les lectures disque et réseau ne bloquent pas les autres utilisateurs du cache.
        drop(cache);
        let mut result = resolve(family, weight, italic).map(Arc::new);
        if let Err(e) = &result {
            log::warn!("font family={family}, weight={weight}, italic={italic}: {e}");
        }
        let mut cache = CACHE.lock().map_err(err)?;
        // Un autre lecteur a pu charger la même police pendant la résolution.
        if let Some(i) = cache.iter().position(matches) {
            result = cache.remove(i).unwrap().3.or(result);
        }
        cache.push_back((family.to_string(), weight, italic, result.clone()));
        // Évite de conserver toutes les pages du mushaf ou plusieurs gros TTC sur mobile.
        let mut size = 0;
        let keep = cache
            .iter()
            .rev()
            .take(16)
            .take_while(|entry| {
                size += entry.3.as_ref().map_or(0, |f| f.bytes.len());
                size <= 24 * 1024 * 1024
            })
            .count()
            .max(1);
        let remove = cache.len() - keep;
        cache.drain(..remove);
        match result {
            Ok(font) => return Ok(font),
            Err(e) => error = e,
        }
    }
    Err(error)
}

/// Accède aux fichiers statiques de la WebView, y compris dans l'APK.
pub(super) fn asset(path: &str) -> Result<Vec<u8>, String> {
    if let Some(asset) = APP
        .get()
        .and_then(|app| app.asset_resolver().get(path.to_owned()))
    {
        return Ok(asset.bytes);
    }
    #[cfg(any(test, debug_assertions))]
    return fs::read(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../static")
            .join(path),
    )
    .map_err(err);
    #[cfg(not(any(test, debug_assertions)))]
    Err(format!("asset: {path}"))
}

/// Lit exclusivement une entrée de la bibliothèque de polices importées de la V3.
fn imported(id: &str) -> Result<Vec<u8>, String> {
    let dir = APP
        .get()
        .ok_or("app")?
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("imported-fonts");
    let prefix = format!("{id}__");
    for entry in fs::read_dir(dir).map_err(err)?.flatten() {
        if entry.file_name().to_string_lossy().starts_with(&prefix)
            && entry.file_type().map_err(err)?.is_file()
            && entry.metadata().map_err(err)?.len() <= LIMIT as u64
        {
            return fs::read(entry.path()).map_err(err);
        }
    }
    Err(format!("QCImported-{id}"))
}

/// Récupère uniquement la page demandée depuis le CDN utilisé par QPCFontProvider.
fn tajweed(page: u16) -> Result<Vec<u8>, String> {
    let dir = APP
        .get()
        .and_then(|a| a.path().app_cache_dir().ok())
        .map(|p| p.join("tajweed-v4"));
    let file = format!("p{page}.ttf");
    if let Some(bytes) = dir.as_ref().and_then(|d| fs::read(d.join(&file)).ok()) {
        if Face::from_slice(&bytes, 0).is_some_and(|f| f.tables().colr.is_some()) {
            return Ok(bytes);
        }
    }
    let url = format!("https://cdn.jsdelivr.net/gh/quran/quran.com-frontend-next/public/fonts/quran/hafs/v4/colrv1/ttf/{file}");
    let bytes = tauri::async_runtime::block_on(async {
        let mut response = reqwest::Client::new()
            .get(url)
            .timeout(Duration::from_secs(8))
            .send()
            .await
            .map_err(err)?
            .error_for_status()
            .map_err(err)?;
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(err)? {
            if bytes.len() + chunk.len() > 2 * 1024 * 1024 {
                return Err("COLR size".to_owned());
            }
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    })?;
    if !Face::from_slice(&bytes, 0).is_some_and(|f| f.tables().colr.is_some()) {
        return Err(format!("COLR: {file}"));
    }
    if let Some(dir) = dir {
        let _ = fs::create_dir_all(&dir);
        let _ = fs::write(dir.join(file), &bytes);
    }
    Ok(bytes)
}

/// Retrouve la page physique des glyphes, sans autoriser de chemin libre depuis le projet.
fn page_number(value: &str) -> Result<u16, String> {
    value
        .parse()
        .ok()
        .filter(|n| (1..=604).contains(n))
        .ok_or_else(|| format!("QPC: {value}"))
}

/// Reprend les familles déclarées dans app.css et les noms de pages du fournisseur V3.
fn resolve(name: &str, weight: u16, italic: bool) -> Result<Font, String> {
    let lower = name.to_ascii_lowercase();
    let mut index = 0;
    let data = match lower.as_str() {
        "scheherazade new" => asset("ScheherazadeNew-Regular.ttf")?,
        "hafs" => asset("Hafs.ttf")?,
        "indopak" => asset("IndoPak.ttf")?,
        "basmalah" => asset("Basmalah-1-to-122.ttf")?,
        "elgharib-istieadha" => asset("Elgharib-istieadha.ttf")?,
        "reciters" => asset("reciters/reciters.ttf")?,
        "speakers" => asset("speakers/speakers.ttf")?,
        "surahs" => asset("Surahs.ttf")?,
        "surahs2" => asset("Surahs2.ttf")?,
        "qpc1bsml" => asset("QPC1/fonts/QPC1BSML.ttf")?,
        "qpc2bsml" => asset("QPC2/fonts/QPC2BSML.ttf")?,
        "warsh10" | "qaloon10" | "shouba8" | "doori9" | "soosi9" | "bazzi7" | "qumbul7" => {
            let riwayah = lower.trim_end_matches(|c: char| c.is_ascii_digit());
            asset(&format!("riwayat/{riwayah}/font.ttf"))?
        }
        "zain" => {
            let style = match weight {
                0..=299 => "ExtraLight",
                300..=399 => "Light",
                400..=500 => "Regular",
                501..=700 => "Bold",
                701..=800 => "ExtraBold",
                _ => "Black",
            };
            asset(&format!("fonts/zain/Zain-{style}.ttf"))?
        }
        q if q.starts_with("qpc1_p") || q.starts_with("qpc2_p") || q == "qpc1" || q == "qpc2" => {
            let version = &q[3..4];
            let page = page_number(q.get(6..).unwrap_or("1"))?;
            asset(&format!("QPC{version}/fonts/QPC{version}_p{page:03}.woff2"))?
        }
        q if q.starts_with('p') && q.ends_with("-v4") => {
            let page = page_number(&q[1..q.len() - 3])?;
            tajweed(page).or_else(|error| {
                log::warn!("p{page}-v4 -> QPC2: {error}");
                asset(&format!("QPC2/fonts/QPC2_p{page:03}.woff2"))
            })?
        }
        q if q.starts_with("qcimported-") => imported(&name[11..])?,
        _ => {
            let (bytes, i) = system(name, weight, italic)?;
            index = i;
            bytes
        }
    };
    let bytes = decode(data)?;
    let face = Face::from_slice(&bytes, index).ok_or_else(|| format!("font: {name}"))?;
    let mut synthetic_bold = weight >= 600 && !face.is_bold() && face.weight().to_number() < 600;
    let mut synthetic_italic = italic && !face.is_italic() && !face.is_oblique();
    for axis in face.variation_axes() {
        if axis.tag == Tag::from_bytes(b"wght") && axis.max_value >= 600. {
            synthetic_bold = false;
        }
        if axis.tag == Tag::from_bytes(b"ital") || axis.tag == Tag::from_bytes(b"slnt") {
            synthetic_italic = false;
        }
    }
    Ok(Font {
        bytes,
        index,
        weight,
        italic,
        synthetic_bold,
        synthetic_italic,
    })
}

/// Utilise DirectWrite via font-kit pour éviter de parcourir tout le dossier Fonts à chaque famille.
#[cfg(any(windows, target_os = "macos"))]
fn system(name: &str, weight: u16, italic: bool) -> Result<(Vec<u8>, u32), String> {
    use font_kit::{
        family_name::FamilyName,
        handle::Handle,
        properties::{Properties, Style, Weight},
        source::SystemSource,
    };
    let family = match name {
        "sans-serif" => "Arial",
        "serif" => "Times New Roman",
        #[cfg(target_os = "macos")]
        "monospace" | "Consolas" => "Menlo",
        #[cfg(target_os = "macos")]
        "system-ui" | "Segoe UI" | "Candara" => "Helvetica Neue",
        #[cfg(windows)]
        "monospace" => "Consolas",
        #[cfg(windows)]
        "system-ui" => "Segoe UI",
        other => other,
    };
    let mut style = Properties::new();
    style.weight(Weight(weight as f32));
    if italic {
        style.style(Style::Italic);
    }
    let handle = SystemSource::new()
        .select_best_match(&[FamilyName::Title(family.to_string())], &style)
        .map_err(err)?;
    match handle {
        Handle::Path { path, font_index } => Ok((fs::read(path).map_err(err)?, font_index)),
        Handle::Memory { bytes, font_index } => Ok((Arc::unwrap_or_clone(bytes), font_index)),
    }
}

/// Indexe une fois les métadonnées des polices Android via les commandes V3.
#[cfg(target_os = "android")]
fn system(name: &str, weight: u16, italic: bool) -> Result<(Vec<u8>, u32), String> {
    use crate::commands::media::{get_system_font_sources, get_system_fonts, SystemFontSource};
    static SOURCES: OnceLock<Result<Vec<SystemFontSource>, String>> = OnceLock::new();
    let sources = SOURCES
        .get_or_init(|| get_system_font_sources(get_system_fonts()?))
        .as_ref()
        .map_err(err)?;
    let family = match name {
        "sans-serif" | "system-ui" | "Arial" | "Candara" => "Roboto",
        "serif" => "Noto Serif",
        "monospace" => "Droid Sans Mono",
        other => other,
    };
    let source = sources
        .iter()
        .filter(|s| s.family.eq_ignore_ascii_case(family))
        .min_by_key(|s| {
            (
                (s.font_style != "normal") != italic,
                s.font_weight.abs_diff(weight),
            )
        })
        .ok_or_else(|| format!("font: {name}"))?;
    Ok((fs::read(&source.path).map_err(err)?, source.font_index))
}

/// Décompresse uniquement la face demandée et borne la taille déclarée des polices importées.
fn decode(data: Vec<u8>) -> Result<Vec<u8>, String> {
    if !data.starts_with(b"wOF2") && !data.starts_with(b"wOFF") {
        return Ok(data);
    }
    let size = u32::from_be_bytes(data.get(16..20).ok_or("WOFF")?.try_into().unwrap()) as usize;
    if size > LIMIT {
        return Err("WOFF size".into());
    }
    if data.starts_with(b"wOF2") {
        return woff2_patched::convert_woff2_to_ttf(&mut &data[..]).map_err(err);
    }
    // WOFF1 conserve le répertoire SFNT et compresse indépendamment chaque table en zlib.
    let count = u16::from_be_bytes([data[12], data[13]]);
    if !(1..4096).contains(&count)
        || size < 12 + count as usize * 16
        || data[14..16] != [0, 0]
        || u32::from_be_bytes(data[8..12].try_into().unwrap()) as usize != data.len()
    {
        return Err("WOFF tables".into());
    }
    let mut sfnt = vec![0; size];
    sfnt[..4].copy_from_slice(&data[4..8]);
    sfnt[4..6].copy_from_slice(&count.to_be_bytes());
    let selector = count.ilog2() as u16;
    let range = 16u16 << selector;
    sfnt[6..8].copy_from_slice(&range.to_be_bytes());
    sfnt[8..10].copy_from_slice(&selector.to_be_bytes());
    sfnt[10..12].copy_from_slice(&(count * 16 - range).to_be_bytes());
    let mut offset = 12 + count as usize * 16;
    for i in 0..count as usize {
        let record = data.get(44 + 20 * i..64 + 20 * i).ok_or("WOFF record")?;
        let source = u32::from_be_bytes(record[4..8].try_into().unwrap()) as usize;
        let length = u32::from_be_bytes(record[8..12].try_into().unwrap()) as usize;
        let original = u32::from_be_bytes(record[12..16].try_into().unwrap()) as usize;
        if length > original || source % 4 != 0 || source < 44 + count as usize * 20 {
            return Err("WOFF size".into());
        }
        let table = data
            .get(source..)
            .and_then(|b| b.get(..length))
            .ok_or("WOFF offset")?;
        let entry = &mut sfnt[12 + 16 * i..28 + 16 * i];
        entry[..4].copy_from_slice(&record[..4]);
        entry[4..8].copy_from_slice(&record[16..20]);
        entry[8..12].copy_from_slice(&(offset as u32).to_be_bytes());
        entry[12..].copy_from_slice(&record[12..16]);
        let dst = sfnt
            .get_mut(offset..)
            .and_then(|b| b.get_mut(..original))
            .ok_or("WOFF length")?;
        if length == original {
            dst.copy_from_slice(table);
        } else {
            let mut reader = flate2::read::ZlibDecoder::new(table);
            reader.read_exact(dst).map_err(err)?;
            if reader.read(&mut [0]).map_err(err)? != 0 {
                return Err("WOFF zlib".into());
            }
        }
        offset += original.next_multiple_of(4);
    }
    if offset != size {
        return Err("WOFF length".into());
    }
    Ok(sfnt)
}

type Layer = (GlyphId, Option<[u8; 4]>);

struct Palette {
    glyph: GlyphId,
    layers: Vec<Layer>,
}

/// Distingue currentColor des véritables noirs de la palette CPAL.
const CURRENT: RgbaColor = RgbaColor {
    red: 1,
    green: 2,
    blue: 3,
    alpha: 0,
};

impl<'a> colr::Painter<'a> for Palette {
    /// Retient le contour auquel s'applique la prochaine couleur.
    fn outline_glyph(&mut self, glyph: GlyphId) {
        self.glyph = glyph;
    }
    /// Conserve l'ordre de superposition défini par la police.
    fn paint(&mut self, paint: colr::Paint<'a>) {
        if let colr::Paint::Solid(c) = paint {
            let rgba = (c != CURRENT).then_some([c.red, c.green, c.blue, c.alpha]);
            self.layers.push((self.glyph, rgba));
        }
    }
    /// Inutilisé par les tables COLR v0.
    fn push_clip(&mut self) {}
    /// Inutilisé par les tables COLR v0.
    fn push_clip_box(&mut self, _: colr::ClipBox) {}
    /// Inutilisé par les tables COLR v0.
    fn pop_clip(&mut self) {}
    /// Inutilisé par les tables COLR v0.
    fn push_layer(&mut self, _: colr::CompositeMode) {}
    /// Inutilisé par les tables COLR v0.
    fn pop_layer(&mut self) {}
    /// Inutilisé par les tables COLR v0.
    fn push_transform(&mut self, _: Transform) {}
    /// Inutilisé par les tables COLR v0.
    fn pop_transform(&mut self) {}
}

/// Décompose les glyphes de tajwid selon la palette par défaut du navigateur.
pub fn layers(face: &Face<'_>, glyph: GlyphId) -> Vec<Layer> {
    if face.tables().colr.is_some_and(|table| table.is_simple()) {
        let mut palette = Palette {
            glyph,
            layers: Vec::new(),
        };
        if face
            .paint_color_glyph(glyph, 0, CURRENT, &mut palette)
            .is_some()
            && !palette.layers.is_empty()
        {
            return palette.layers;
        }
    }
    vec![(glyph, None)]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Contrôle les deux extrémités du mushaf et toutes les familles embarquées.
    #[test]
    fn embedded_families() {
        for name in [
            "Hafs",
            "IndoPak",
            "warsh10",
            "qaloon10",
            "shouba8",
            "doori9",
            "soosi9",
            "bazzi7",
            "qumbul7",
            "QPC1_p001",
            "QPC2_p001",
            "QPC1_p604",
            "QPC2_p604",
            "QPC1BSML",
            "QPC2BSML",
            "Reciters",
            "Surahs",
            "Surahs2",
            "Basmalah",
            "Elgharib-istieadha",
            "Zain",
        ] {
            let regular = load(name, 400, false).unwrap();
            assert!(regular.face().number_of_glyphs() > 1, "{name}");
            assert!(Arc::ptr_eq(&regular, &load(name, 400, false).unwrap()));
        }
        assert!(!load("Zain", 700, true).unwrap().synthetic_bold);
        assert!(load("QPC2_p605", 400, false).is_err());
    }

    /// Vérifie la présence de glyphes réellement multicolores sur la première page en ligne.
    #[test]
    #[ignore = "CDN QPC"]
    fn tajweed_palette() {
        let font = load("p1-v4", 400, false).unwrap();
        let face = font.face();
        assert!((0..face.number_of_glyphs()).any(|i| layers(&face, GlyphId(i)).len() > 1));
    }
}
