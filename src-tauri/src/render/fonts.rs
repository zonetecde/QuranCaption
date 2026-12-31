use super::err;
use crate::quran_resources;
use rustybuzz::{
    ttf_parser::{colr, GlyphId, RgbaColor, Tag, Transform},
    Face,
};
use std::{
    collections::VecDeque,
    fs,
    io::Read,
    sync::{Arc, Mutex, OnceLock},
};

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
const LIMIT: usize = 64 * 1024 * 1024;

/// Donne au lecteur et à l'encodeur accès aux ressources de l’application.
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

type Entry = (String, u16, bool, Arc<Font>, usize);

/// Résout les familles CSS dans l'ordre sans mémoriser les pages absentes pendant une installation.
pub fn load(name: &str, weight: u16, italic: bool) -> Result<Arc<Font>, String> {
    static CACHE: Mutex<VecDeque<Entry>> = Mutex::new(VecDeque::new());
    let mut error = String::new();
    for family in name.split(',').map(|s| s.trim().trim_matches(['\'', '"'])) {
        let generation = quran_resources::GENERATION.load(std::sync::atomic::Ordering::Relaxed);
        let matches = |(n, w, i, _, g): &Entry| {
            *g == generation && n.eq_ignore_ascii_case(family) && *w == weight && *i == italic
        };
        let mut cache = CACHE.lock().map_err(err)?;
        if let Some(i) = cache.iter().position(matches) {
            let item = cache.remove(i).unwrap();
            let result = item.3.clone();
            cache.push_back(item);
            return Ok(result);
        }
        drop(cache);
        let font = match resolve(family, weight, italic) {
            Ok(font) => Arc::new(font),
            Err(e) => {
                error = e;
                continue;
            }
        };
        let mut cache = CACHE.lock().map_err(err)?;
        if let Some(entry) = cache.iter().find(|entry| matches(entry)) {
            return Ok(entry.3.clone());
        }
        cache.push_back((family.to_string(), weight, italic, font.clone(), generation));
        // Un seul TTC chinois peut dépasser 24 Mio. Garder aussi les petites polices
        // de la ligne évite de relire ce TTC à chaque caractère de repli.
        let mut size = 0;
        let mut largest = 0;
        let keep = cache
            .iter()
            .rev()
            .take(16)
            .take_while(|entry| {
                size += entry.3.bytes.len();
                largest = largest.max(entry.3.bytes.len());
                size <= (largest + 6 * 1024 * 1024).clamp(24 * 1024 * 1024, LIMIT)
            })
            .count()
            .max(1);
        let remove = cache.len() - keep;
        cache.drain(..remove);
        return Ok(font);
    }
    Err(error)
}

/// Accède aux fichiers statiques de la WebView, y compris dans l'APK.
pub(super) fn asset(path: &str) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "android")]
    if super::service::worker() {
        return super::service::host(super::service::Host::Asset(path.into()));
    }
    if let Some(asset) = APP
        .get()
        .and_then(|app| app.asset_resolver().get(path.to_owned()))
    {
        return Ok(asset.bytes);
    }
    // En développement Android, Vite sert les polices à la WebView mais le lecteur
    // natif ne peut pas ouvrir le répertoire static de la machine de développement.
    #[cfg(all(debug_assertions, target_os = "android"))]
    {
        macro_rules! debug_fonts {
            ($($name:literal),+ $(,)?) => {
                match path {
                    $($name => Ok(include_bytes!(concat!("../../../static/", $name)).to_vec()),)+
                    _ => Err(format!("asset: {path}")),
                }
            };
        }
        return debug_fonts!(
            "fonts/quran/Hafs.ttf",
            "fonts/quran/Lifta-Black.otf",
            "fonts/quran/Surahs.ttf",
            "fonts/quran/Surahs2.ttf",
            "fonts/scheherazade/ScheherazadeNew-Regular.ttf",
            "fonts/quran/IndoPak.ttf",
            "fonts/quran/Basmalah-1-to-122.ttf",
            "fonts/quran/Elgharib-istieadha.ttf",
            "fonts/quran/reciters.ttf",
            "fonts/quran/Elgharib-Quraa-Alharamayn.ttf",
            "fonts/quran/QPC1BSML.ttf",
            "fonts/quran/QPC2BSML.ttf",
            "fonts/zain/Zain-ExtraLight.ttf",
            "fonts/zain/Zain-Light.ttf",
            "fonts/zain/Zain-Regular.ttf",
            "fonts/zain/Zain-Bold.ttf",
            "fonts/zain/Zain-ExtraBold.ttf",
            "fonts/zain/Zain-Black.ttf",
        );
    }
    #[cfg(all(any(test, debug_assertions), not(target_os = "android")))]
    return fs::read(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../static")
            .join(path),
    )
    .map_err(err);
    #[cfg(all(not(debug_assertions), any(not(test), target_os = "android")))]
    Err(format!("asset: {path}"))
}

/// Lit les polices de prévisualisation par empreinte sans les installer.
fn imported(id: &str) -> Result<Vec<u8>, String> {
    let dir = crate::storage::v4_dir(APP.get().ok_or("app")?).map_err(err)?;
    if let Some(hash) = id
        .strip_prefix("0-")
        .filter(|h| h.len() == 64 && h.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        for product in ["quran-caption-v4", "minbar-caption-v4"] {
            for ext in ["ttf", "otf"] {
                let path = dir
                    .join("preset-files")
                    .join(product)
                    .join(format!("{hash}.{ext}"));
                if path
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.len() <= LIMIT as u64)
                {
                    return fs::read(path).map_err(err);
                }
            }
        }
    }
    let dir = dir.join("imported-fonts");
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

/// Retrouve la page physique des glyphes, sans autoriser de chemin libre depuis le projet.
fn page_number(value: &str) -> Result<u16, String> {
    value
        .parse()
        .ok()
        .filter(|n| (1..=604).contains(n))
        .ok_or_else(|| format!("QPC: {value}"))
}

/// Reprend les familles déclarées dans app.css et les noms de pages des packs QPC.
pub(super) fn source(name: &str, weight: u16, italic: bool) -> Result<(Vec<u8>, u32), String> {
    #[cfg(target_os = "android")]
    if super::service::worker() {
        let mut bytes = super::service::host(super::service::Host::Font(name.into(), weight, italic))?;
        let len = bytes.len().checked_sub(4).ok_or("font index")?;
        let index = u32::from_le_bytes(bytes[len..].try_into().map_err(err)?);
        bytes.truncate(len);
        return Ok((bytes, index));
    }
    let lower = name.to_ascii_lowercase();
    let mut index = 0;
    let data = match lower.as_str() {
        "scheherazade new" => asset("fonts/scheherazade/ScheherazadeNew-Regular.ttf")?,
        "hafs" => asset("fonts/quran/Hafs.ttf")?,
        "lifta black" => asset("fonts/quran/Lifta-Black.otf")?,
        "indopak" => asset("fonts/quran/IndoPak.ttf")?,
        "basmalah" => asset("fonts/quran/Basmalah-1-to-122.ttf")?,
        "elgharib-istieadha" => asset("fonts/quran/Elgharib-istieadha.ttf")?,
        "reciters" => asset("fonts/quran/reciters.ttf")?,
        "haramayn" => asset("fonts/quran/Elgharib-Quraa-Alharamayn.ttf")?,
        "qc-surah-elgharib" => quran_resources::asset(
            APP.get().ok_or("app")?,
            "calligraphy",
            "qc-surah-elgharib.woff2",
        )?,
        "qc-surah-v1" | "qc-surah-v2" | "qc-surah-v4" | "qc-surah-color" | "qc-surah-header"
        | "qc-elgharib" | "qc-markers" => quran_resources::asset(
            APP.get().ok_or("app")?,
            "calligraphy",
            &format!("{lower}.ttf"),
        )?,
        "surahs" => asset("fonts/quran/Surahs.ttf")?,
        "surahs2" => asset("fonts/quran/Surahs2.ttf")?,
        "qpc1bsml" => asset("fonts/quran/QPC1BSML.ttf")?,
        "qpc2bsml" => asset("fonts/quran/QPC2BSML.ttf")?,
        "warsh10" | "qaloon10" | "shouba8" | "doori9" | "soosi9" | "bazzi7" | "qumbul7" => {
            let riwayah = lower.trim_end_matches(|c: char| c.is_ascii_digit());
            quran_resources::asset(
                APP.get().ok_or("app")?,
                "riwayat",
                &format!("{riwayah}/font.ttf"),
            )?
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
            quran_resources::page(APP.get().ok_or("app")?, &format!("qpc{version}"), page)?
        }
        q if q.starts_with('p') && q.ends_with("-v4") => {
            let page = page_number(&q[1..q.len() - 3])?;
            quran_resources::page(APP.get().ok_or("app")?, "qpc4", page)?
        }
        q if q.starts_with("qcimported-") => imported(&name[11..])?,
        _ => {
            let (bytes, i) = system(name, weight, italic)?;
            index = i;
            bytes
        }
    };
    Ok((data, index))
}

/// Décode et valide les octets dans le processus qui compose la scène.
fn resolve(name: &str, weight: u16, italic: bool) -> Result<Font, String> {
    let (data, index) = source(name, weight, italic)?;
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
#[cfg(desktop)]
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
    let families = [
        FamilyName::Title(family.to_string()),
        #[cfg(target_os = "linux")]
        match name {
            "monospace" | "Consolas" => FamilyName::Monospace,
            "serif" | "Times New Roman" => FamilyName::Serif,
            _ => FamilyName::SansSerif,
        },
    ];
    let handle = SystemSource::new()
        .select_best_match(&families, &style)
        .map_err(err)?;
    match handle {
        Handle::Path { path, font_index } => Ok((fs::read(path).map_err(err)?, font_index)),
        Handle::Memory { bytes, font_index } => Ok((Arc::unwrap_or_clone(bytes), font_index)),
    }
}

/// Partage l’index mobile entre les choix explicites et la recherche de glyphes.
#[cfg(mobile)]
fn mobile_sources() -> Result<&'static [crate::media::system_fonts::SystemFontSource], String> {
    use crate::media::system_fonts::{get_system_font_sources, get_system_fonts, SystemFontSource};
    static SOURCES: OnceLock<Result<Vec<SystemFontSource>, String>> = OnceLock::new();
    SOURCES
        .get_or_init(|| get_system_font_sources(get_system_fonts()?))
        .as_deref()
        .map_err(err)
}

/// Choisit la variante disponible la plus proche sur mobile.
#[cfg(mobile)]
fn system(name: &str, weight: u16, italic: bool) -> Result<(Vec<u8>, u32), String> {
    let sources = mobile_sources()?;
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

/// Essaie d’abord les familles demandées, puis les polices embarquées et celles de l’appareil.
/// L’index des blocs Unicode est rempli à la demande sans garder les fichiers en mémoire.
pub(super) fn fallback(text: &str, name: &str, weight: u16, italic: bool) -> Option<String> {
    let covers = |face: &Face<'_>| {
        text.chars().all(|c| {
            matches!(c, '\u{200c}' | '\u{200d}' | '\u{fe00}'..='\u{fe0f}' | '\u{e0100}'..='\u{e01ef}')
                || face.glyph_index(c).is_some_and(|id| id.0 != 0)
        })
    };
    let arabic = text
        .chars()
        .any(|c| unicode_bidi::bidi_class(c) == unicode_bidi::BidiClass::AL);
    let preferred = if arabic {
        ["Scheherazade New", "Hafs", "Zain", "sans-serif"]
    } else {
        ["sans-serif", "Zain", "Scheherazade New", "Hafs"]
    };
    for family in name.split(',').skip(1).chain(preferred) {
        if family != name && load(family, weight, italic).is_ok_and(|f| covers(&f.face())) {
            return Some(family.to_owned());
        }
    }

    // Une entrée par tranche de 256 points de code. Évite de relire des centaines de
    // polices pour chaque nouvelle lettre d’une traduction.
    static SYSTEM: OnceLock<Vec<(String, OnceLock<[u64; 68]>)>> = OnceLock::new();
    let families = SYSTEM.get_or_init(|| {
        #[cfg(mobile)]
        let mut names: Vec<_> = mobile_sources()
            .unwrap_or_default()
            .iter()
            .map(|s| s.family.clone())
            .collect();
        #[cfg(desktop)]
        let mut names = crate::media::system_fonts::get_system_fonts().unwrap_or_default();
        names.dedup();
        names.sort_by_key(|n| match n.as_str() {
            "Segoe UI Emoji" | "Noto Color Emoji" | "Apple Color Emoji" => 0,
            "Segoe UI Symbol" | "Noto Sans Symbols" | "Symbol" => 1,
            "Nirmala UI" | "Segoe UI" | "Noto Sans CJK SC" => 2,
            _ => 3,
        });
        names.into_iter().map(|n| (n, OnceLock::new())).collect()
    });
    let block = text.chars().next()? as usize >> 8;
    for (family, blocks) in families {
        if family == name
            || blocks
                .get()
                .is_some_and(|b| b[block / 64] & (1 << (block % 64)) == 0)
        {
            continue;
        }
        let Ok(font) = load(family, weight, italic) else {
            continue;
        };
        let face = font.face();
        blocks.get_or_init(|| {
            let mut bits = [0; 68];
            if let Some(cmap) = face.tables().cmap {
                for table in cmap.subtables.into_iter().filter(|t| t.is_unicode()) {
                    table.codepoints(|c| {
                        if c <= 0x10ffff {
                            bits[(c >> 14) as usize] |= 1 << ((c >> 8) % 64);
                        }
                    });
                }
            }
            bits
        });
        if covers(&face) {
            return Some(family.clone());
        }
    }
    None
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

type Layer = (GlyphId, Option<[u8; 4]>, Transform);

struct Palette {
    glyph: GlyphId,
    layers: Vec<Layer>,
    transforms: Vec<Transform>,
    outline: Transform,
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
        self.outline = self.transforms.last().copied().unwrap_or_default();
    }
    /// Conserve l'ordre de superposition défini par la police.
    fn paint(&mut self, paint: colr::Paint<'a>) {
        // Les masques de texte ont une couleur par couche. Pour les dégradés COLR v1,
        // retenir la première teinte visible plutôt que perdre tout le contour.
        let visible = |s: &colr::ColorStop| s.color.alpha > 0;
        let color = match paint {
            colr::Paint::Solid(c) => Some(c),
            colr::Paint::LinearGradient(g) => g.stops(0, &[]).find(visible).map(|s| s.color),
            colr::Paint::RadialGradient(g) => g.stops(0, &[]).find(visible).map(|s| s.color),
            colr::Paint::SweepGradient(g) => g.stops(0, &[]).find(visible).map(|s| s.color),
        };
        if let Some(c) = color {
            let rgba = (c != CURRENT).then_some([c.red, c.green, c.blue, c.alpha]);
            self.layers.push((self.glyph, rgba, self.outline));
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
    /// Accumule les transformations des composants d’un emoji COLR v1.
    fn push_transform(&mut self, transform: Transform) {
        let parent = self.transforms.last().copied().unwrap_or_default();
        self.transforms.push(Transform::combine(parent, transform));
    }
    /// Rétablit le repère du composant parent.
    fn pop_transform(&mut self) {
        self.transforms.pop();
    }
}

/// Décompose les glyphes de tajwid selon la palette par défaut du navigateur.
pub fn layers(face: &Face<'_>, glyph: GlyphId) -> Vec<Layer> {
    if face.is_color_glyph(glyph) {
        let mut palette = Palette {
            glyph,
            layers: Vec::new(),
            transforms: Vec::new(),
            outline: Transform::default(),
        };
        if face
            .paint_color_glyph(glyph, 0, CURRENT, &mut palette)
            .is_some()
            && !palette.layers.is_empty()
        {
            return palette.layers;
        }
    }
    vec![(glyph, None, Transform::default())]
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Contrôle les familles embarquées.
    #[test]
    fn embedded_families() {
        for name in [
            "Hafs",
            "Lifta Black",
            "IndoPak",
            "QPC1BSML",
            "QPC2BSML",
            "Reciters",
            "Haramayn",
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

    /// La face COLR synthétique distingue currentColor du noir opaque, dans l'ordre de peinture.
    #[test]
    fn tajweed_palette() {
        let bytes = include_bytes!("../../tests/fixtures/palette.ttc");
        let plain = Face::from_slice(bytes, 0).unwrap();
        let face = Face::from_slice(bytes, 1).unwrap();
        let glyph = face.glyph_index('A').unwrap();
        let identity = Transform::default();
        assert_eq!(layers(&plain, glyph), vec![(glyph, None, identity)]);
        assert_eq!(
            layers(&face, glyph),
            vec![
                (GlyphId(2), None, identity),
                (GlyphId(3), Some([0, 0, 0, 255]), identity),
                (GlyphId(4), Some([255, 0, 0, 255]), identity),
            ]
        );
    }

    /// Vérifie une page QPC4 réelle sans application Tauri ni cache global.
    #[test]
    #[ignore = "QC_QPC4_PAGE doit pointer vers la première page TTF du pack QPC4"]
    fn tajweed_palette_qpc4() {
        let path = std::env::var_os("QC_QPC4_PAGE").expect("QC_QPC4_PAGE");
        let bytes = fs::read(path).unwrap();
        let original = Face::from_slice(&bytes, 0).expect("QPC4");
        let styled = quran_resources::tajweed_page(bytes.clone()).unwrap();
        let face = Face::from_slice(&styled, 0).expect("QPC4");
        let mut inherited = false;
        let mut colored = false;
        for i in 0..face.number_of_glyphs() {
            let before = layers(&original, GlyphId(i));
            let after = layers(&face, GlyphId(i));
            assert_eq!(before.len(), after.len());
            for ((glyph, ink, tr), (new_glyph, new_ink, new_tr)) in before.into_iter().zip(after) {
                assert_eq!(tr, new_tr);
                assert_eq!(glyph, new_glyph);
                if ink == Some([0, 0, 0, 255]) && new_ink.is_none() {
                    inherited = true;
                } else {
                    assert_eq!(ink, new_ink);
                    colored |= ink.is_some();
                }
            }
        }
        assert!(inherited && colored);
    }
}
