//! Façonnage Rustybuzz, extraction des contours et rasterisation des masques de glyphes.
use super::{fonts, key, Cache, Shaped, Tile, Upload, SIDE};
use icu_normalizer::ComposingNormalizer;
use rustybuzz::{
    ttf_parser::{GlyphId, OutlineBuilder},
    UnicodeBuffer,
};
use std::sync::Arc;
use tiny_skia::{BlendMode, FillRule, LineJoin, Paint, PathBuilder, Pixmap, Stroke, Transform};
use unicode_bidi::{bidi_class, BidiClass};

/// Conserve les contours en unités de la police jusqu'à la rastérisation.
#[derive(Default)]
struct Outline(PathBuilder);

impl OutlineBuilder for Outline {
    /// Ouvre un contour.
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to(x, y)
    }
    /// Ajoute un segment droit.
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to(x, y)
    }
    /// Ajoute une courbe quadratique TrueType.
    fn quad_to(&mut self, x: f32, y: f32, u: f32, v: f32) {
        self.0.quad_to(x, y, u, v)
    }
    /// Ajoute une courbe cubique.
    fn curve_to(&mut self, x: f32, y: f32, u: f32, v: f32, a: f32, b: f32) {
        self.0.cubic_to(x, y, u, v, a, b)
    }
    /// Ferme le contour en cours.
    fn close(&mut self) {
        self.0.close()
    }
}

/// Vérifie les mots de Lifta et le repli sur les signes absents de sa table de caractères.
#[test]
fn lifta_glyphs() {
    let mut cache = Cache::default();
    let sample = "بِسمِ اللَّهِ الرَّحمـٰنِ الرَّحيمِ ۛ ۖ ۗ ۚ ۙ ۘ ۩ ۜ";
    for text in sample.split_whitespace() {
        let (_, word) = cache
            .shape(text, "Lifta Black", 400, false, true, 0.)
            .unwrap();
        assert!(!word.paths.is_empty(), "{text}");
    }
}

/// Conserve les deux jonctions d’Al-Fatiha avec le tracé propre à chaque police.
#[test]
fn madd_glyphs() {
    let mut cache = Cache::default();
    let madds = [(3, 0., 1000.), (6, 1100., 2000.)];
    for (font, text) in [
        ("Hafs", "ٱلضَّآلِّينَ"),
        ("Lifta Black", "الضّالّينَ"),
        ("Scheherazade New", "ٱلضَّآلِّينَ"),
    ] {
        let (_, word) = cache
            .shape_madd(text, font, 400, false, true, 0., &madds)
            .unwrap();
        assert_eq!(
            word.joins.iter().map(|j| j.0).collect::<Vec<_>>(),
            [6, 3],
            "{font}"
        );
        assert_eq!(word.max_join_height > 0.28, font == "Lifta Black");
        let (_, plain) = cache.shape(text, font, 400, false, true, 0.).unwrap();
        assert!(plain.joins.is_empty());
    }
}

/// Chaque numéro doit produire une seule calligraphie, même à deux chiffres.
#[test]
fn haramayn_glyphs() {
    let mut cache = Cache::default();
    for id in 1..=26 {
        let (_, word) = cache
            .shape(&id.to_string(), "Haramayn", 400, false, false, 0.)
            .unwrap();
        assert_eq!(word.paths.len(), 1, "{id}");
    }
}

/// Georgia ne couvre pas l'ourdou. Vérifie les lettres liées, la ponctuation et la salutation.
#[cfg(all(test, windows))]
#[test]
fn speech_urdu_fallback() {
    let mut cache = Cache::default();
    for text in ["کے", "ہے۔", "فضائل:", "فرمایا:", "ﷺ", "جنت”"] {
        let (_, word) = cache.shape(text, "Georgia", 400, false, true, 0.).unwrap();
        let (_, expected) = cache
            .shape(text, "Scheherazade New", 400, false, true, 0.)
            .unwrap();
        assert!(
            Arc::ptr_eq(&word, &expected) && !word.paths.is_empty(),
            "{text}"
        );
    }
}

/// Conserve la salutation dans une traduction latine, y compris au contact de la ponctuation.
#[cfg(any(windows, target_os = "android"))]
#[test]
fn salawat_ltr_fallback() {
    let mut cache = Cache::default();
    let font = if cfg!(windows) {
        "Georgia"
    } else {
        "sans-serif"
    };
    let (_, sign) = cache
        .shape("ﷺ", "Scheherazade New", 400, false, true, 0.)
        .unwrap();
    let (_, word) = cache.shape("ﷺ", font, 400, false, false, 0.).unwrap();
    assert!(!word.paths.is_empty());
    assert_eq!(word.advance, sign.advance);
    let (_, latin) = cache.shape("Prophet", font, 400, false, false, 0.).unwrap();
    let (_, comma) = cache.shape(",", font, 400, false, false, 0.).unwrap();
    let (_, mixed) = cache
        .shape("Prophetﷺ,", font, 400, false, false, 0.)
        .unwrap();
    assert_eq!(mixed.advance, latin.advance + sign.advance + comma.advance);
    let (_, replacement) = cache
        .shape("�", "Scheherazade New", 400, false, false, 0.)
        .unwrap();
    let (_, unknown) = cache
        .shape("\u{10ffff}", font, 400, false, false, 0.)
        .unwrap();
    assert_eq!(unknown.paths, replacement.paths);
    let (_, rtl) = cache.shape("שלום", font, 400, false, true, 0.).unwrap();
    assert!(!rtl.paths.is_empty() && rtl.paths != replacement.paths);
    for text in ["हिन्दी", "বাংলা", "שלום", "𝄞", "😀", "A\u{10ffff}B"]
    {
        let (_, word) = cache.shape(text, font, 400, false, false, 0.).unwrap();
        assert!(
            word.advance > 0. && (!word.paths.is_empty() || !word.bitmaps.is_empty()),
            "{text}"
        );
    }
    #[cfg(target_os = "android")]
    {
        let (_, chinese) = cache.shape("中文", font, 400, false, false, 0.).unwrap();
        assert_eq!(chinese.paths.len(), 2);
        let (_, emoji) = cache.shape("😀", font, 400, false, false, 0.).unwrap();
        assert!(!emoji.bitmaps.is_empty() || emoji.paths.iter().any(|(_, ink)| ink.is_some()));
    }
}

/// Le mot ourdou de 45:22 et les formes de présentation A et B doivent rester lisibles.
#[test]
fn urdu_presentation_forms() {
    let mut cache = Cache::default();
    for font in ["Hafs", "Scheherazade New"] {
        for (text, plain) in [
            ("وا\u{fefb}", "والا"),
            ("وا\u{fefc}", "والا"),
            ("\u{fec7}لم", "ظلم"),
            ("\u{fb8e}\u{fefb}", "کلا"),
            ("\u{fef7}", "لأ"),
        ] {
            let (_, expected) = cache.shape(plain, font, 400, false, true, 0.).unwrap();
            let (_, word) = cache.shape(text, font, 400, false, true, 0.).unwrap();
            assert!(
                Arc::ptr_eq(&word, &expected) && !word.paths.is_empty(),
                "{font} {text}"
            );
        }
    }
}

/// Vérifie les deux blocs Unicode et préserve les ligatures déjà couvertes dans un mot mixte.
#[test]
fn arabic_presentation_coverage() {
    let mut cache = Cache::default();
    for name in ["Hafs", "Scheherazade New"] {
        let font = fonts::load(name, 400, false).unwrap();
        let face = font.face();
        for c in ('\u{fb50}'..='\u{fdff}').chain('\u{fe70}'..='\u{fefc}') {
            let text = c.to_string();
            let plain = ComposingNormalizer::new_nfkc().normalize(&text);
            if plain == text || face.glyph_index(c).is_some() {
                assert_eq!(expand_arabic_forms(&text, &face), None);
            } else {
                cache.shape(&text, name, 400, false, true, 0.).unwrap();
            }
        }
    }
    let font = fonts::load("Scheherazade New", 400, false).unwrap();
    assert_eq!(
        expand_arabic_forms("ﷺ \u{fec7}لم ²", &font.face()).as_deref(),
        Some("ﷺ ظلم ²")
    );
}

/// Exerce le façonnage même sur les VM sans périphérique Metal.
#[cfg(all(test, target_os = "macos"))]
#[test]
fn macos_glyphs() {
    let mut cache = Cache::default();
    for (font, text, rtl) in [
        ("Hafs", "الْحَمْدُ", true),
        ("Helvetica Neue", "Français", false),
    ] {
        fonts::load(font, 400, false).unwrap();
        let (_, word) = cache.shape(text, font, 400, false, rtl, 0.).unwrap();
        assert!(word.advance > 0. && !word.paths.is_empty(), "{font}");
    }
}

impl Shaped {
    /// Dessine le micro dans le même masque que le texte, sans dépendre des polices système.
    pub(super) fn microphone() -> Self {
        let mut p = PathBuilder::new();
        p.move_to(6., 5.);
        p.cubic_to(6., 0., 14., 0., 14., 5.);
        p.line_to(14., 10.);
        p.cubic_to(14., 15., 6., 15., 6., 10.);
        p.close();
        p.move_to(2., 10.);
        p.line_to(4., 10.);
        p.cubic_to(4., 18., 16., 18., 16., 10.);
        p.line_to(18., 10.);
        p.cubic_to(18., 14., 15., 17.5, 11., 18.);
        p.line_to(11., 21.);
        p.line_to(14., 21.);
        p.line_to(14., 23.);
        p.line_to(6., 23.);
        p.line_to(6., 21.);
        p.line_to(9., 21.);
        p.line_to(9., 18.);
        p.cubic_to(5., 17.5, 2., 14., 2., 10.);
        p.close();
        let path = p
            .finish()
            .unwrap()
            .transform(Transform::from_scale(1. / 24., 1. / 24.))
            .unwrap();
        Self {
            bitmaps: Vec::new(),
            advance: 1.,
            baseline: -0.5,
            height: 1.,
            space: 0.,
            synthetic: false,
            max_join_height: 0.,
            joins: vec![],
            paths: vec![(path, None)],
        }
    }
}

/// Décompose uniquement les formes arabes absentes dont la fonte sait tracer les caractères de base.
fn expand_arabic_forms(text: &str, face: &rustybuzz::Face<'_>) -> Option<String> {
    let mut expanded = String::new();
    let mut start = 0;
    for (at, c) in text.char_indices() {
        if !matches!(c, '\u{fb50}'..='\u{fdff}' | '\u{fe70}'..='\u{fefc}')
            || face.glyph_index(c).is_some()
        {
            continue;
        }
        let end = at + c.len_utf8();
        let form = &text[at..end];
        let plain = ComposingNormalizer::new_nfkc().normalize(form);
        if plain == form || !plain.chars().all(|ch| face.glyph_index(ch).is_some()) {
            continue;
        }
        expanded.push_str(&text[start..at]);
        expanded.push_str(&plain);
        start = end;
    }
    if start == 0 {
        return None;
    }
    expanded.push_str(&text[start..]);
    Some(expanded)
}

impl Cache {
    /// Extrait les contours en unités em une fois par texte et par face, quelle que soit la taille.
    pub(super) fn shape(
        &mut self,
        text: &str,
        name: &str,
        weight: u16,
        italic: bool,
        rtl: bool,
        spacing: f32,
    ) -> Result<(u64, Arc<Shaped>), String> {
        self.shape_madd(text, name, weight, italic, rtl, spacing, &[])
    }

    /// Ouvre seulement les ligatures situées à une jonction de madd.
    pub(super) fn shape_madd(
        &mut self,
        text: &str,
        name: &str,
        weight: u16,
        italic: bool,
        rtl: bool,
        spacing: f32,
        madds: &[(usize, f64, f64)],
    ) -> Result<(u64, Arc<Shaped>), String> {
        self.shape_run(text, name, weight, italic, rtl, spacing, madds, true)
    }

    /// Les fragments de repli sont façonnés une seule fois, sans boucle entre familles.
    fn shape_run(
        &mut self,
        text: &str,
        name: &str,
        weight: u16,
        italic: bool,
        rtl: bool,
        spacing: f32,
        madds: &[(usize, f64, f64)],
        fallback: bool,
    ) -> Result<(u64, Arc<Shaped>), String> {
        let mut boundaries = Vec::new();
        if rtl && !madds.is_empty() {
            let mut letters = text
                .char_indices()
                .filter(|(_, c)| matches!(c, 'ء'..='غ' | 'ف'..='ي' | 'ٱ'))
                .enumerate()
                .peekable();
            while let Some((i, (at, c))) = letters.next() {
                if let Some(&(_, (next, _))) = letters.peek() {
                    if matches!(c, 'ب'|'ت'..='خ'|'س'..='غ'|'ف'..='ه'|'ي'|'ئ')
                        && madds.iter().any(|m| m.0 == i + 1)
                    {
                        boundaries.push((i + 1, at, next));
                    }
                }
            }
        }
        let id = key((
            text,
            name,
            weight,
            italic,
            rtl,
            spacing.to_bits(),
            &boundaries,
        ));
        if let Some(word) = self.paths.get(&id) {
            return Ok((id, word.clone()));
        }
        let font = fonts::load(name, weight, italic).or_else(|e| {
            if name.starts_with("qc-surah-")
                || name == "qc-markers"
                || name == "qc-elgharib"
                || name.starts_with("QPC")
                || name.starts_with("p") && name.contains("-v4")
            {
                return Err(e);
            }
            log::warn!("font {name}: {e}");
            fonts::load("Zain", weight, italic)
        })?;
        let face = font.face();
        let em = 1. / face.units_per_em() as f32;
        let mut input = UnicodeBuffer::new();
        input.push_str(text);
        input.guess_segment_properties();
        // Ces polices définissent les ligatures de chiffres dans la table latn.
        if matches!(name, "Surahs" | "Surahs2" | "Basmalah" | "Haramayn") {
            input.set_script(rustybuzz::script::LATIN);
        }
        if rtl && text.chars().any(|c| ('\u{e000}'..='\u{f8ff}').contains(&c)) {
            input.set_direction(rustybuzz::Direction::RightToLeft);
        }
        let lifta = name.eq_ignore_ascii_case("Lifta Black");
        let features = boundaries
            .iter()
            .map(|&(_, start, end)| {
                // Lifta classe ces liaisons (dont yā-nūn) dans rlig. Préserver le lām-alif.
                let tag = if lifta && text[end..].starts_with(['ي', 'ى', 'ئ', 'ن', 'ر', 'ز'])
                {
                    b"rlig"
                } else {
                    b"liga"
                };
                rustybuzz::Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(tag), 0, start..end)
            })
            .collect::<Vec<_>>();
        let reverse = input.direction() == rustybuzz::Direction::RightToLeft;
        let glyphs = rustybuzz::shape(&face, &features, input);
        let mut advance = 0.;
        let mut bitmaps = Vec::new();
        let mut paths = Vec::new();
        let mut joins = Vec::new();
        let mut previous = text.len();
        for (g, p) in glyphs.glyph_infos().iter().zip(glyphs.glyph_positions()) {
            if g.glyph_id == 0 {
                let missing = text
                    .get(g.cluster as usize..)
                    .and_then(|v| v.chars().next())
                    .unwrap_or_default();
                if missing.is_whitespace() {
                    advance += 0.25;
                    continue;
                }
                if !matches!(missing,'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
                {
                    // Les codes des pages et des médaillons n’ont de sens que dans leur propre police.
                    if !fallback
                        || name.starts_with("QPC")
                        || name.starts_with('p') && name.ends_with("-v4")
                        || name.starts_with("qc-")
                    {
                        return Err(format!("{name} U+{:04X}", missing as u32));
                    }
                    if let Some(expanded) = expand_arabic_forms(text, &face) {
                        let (_, word) =
                            self.shape_madd(&expanded, name, weight, italic, rtl, spacing, madds)?;
                        self.paths.insert(id, word.clone());
                        return Ok((id, word));
                    }
                    if rtl
                        && !name.eq_ignore_ascii_case("Hafs")
                        && !text
                            .chars()
                            .any(|c| matches!(bidi_class(c), BidiClass::L | BidiClass::R))
                        && !text.chars().any(|c| matches!(c, '\u{e000}'..='\u{f8ff}'))
                        && (matches!(missing, '\u{0600}'..='\u{06ff}' | '\u{08a0}'..='\u{08ff}')
                            || text.chars().any(|c| bidi_class(c) == BidiClass::AL))
                    {
                        // Refaçonner le mot entier pour lier les lettres ourdoues et garder la
                        // ponctuation. Hafs reste le dernier recours pour les signes coraniques.
                        let family = if name.eq_ignore_ascii_case("Scheherazade New")
                            || (!boundaries.is_empty() && !lifta)
                        {
                            "Hafs"
                        } else {
                            "Scheherazade New"
                        };
                        let (_, word) =
                            self.shape_madd(text, family, weight, italic, rtl, spacing, madds)?;
                        self.paths.insert(id, word.clone());
                        return Ok((id, word));
                    }
                    // Les clusters de Rustybuzz gardent ensemble base, accents et séquences emoji.
                    let mut clusters = Vec::new();
                    for group in glyphs.glyph_infos().chunk_by(|a, b| a.cluster == b.cluster) {
                        clusters.push((
                            group[0].cluster as usize,
                            group.iter().any(|g| g.glyph_id == 0),
                        ));
                    }
                    if reverse {
                        clusters.reverse();
                    }
                    clusters.push((text.len(), false));
                    let mut runs: Vec<(usize, usize, Option<String>)> = Vec::new();
                    for pair in clusters.windows(2) {
                        let ((start, absent), (end, _)) = (pair[0], pair[1]);
                        let part = &text[start..end];
                        let family = if absent {
                            fonts::fallback(part, name, weight, italic)
                        } else {
                            Some(name.to_owned())
                        };
                        if let Some(last) = runs
                            .last_mut()
                            .filter(|r| family.is_some() && r.2 == family)
                        {
                            last.1 = end;
                        } else {
                            runs.push((start, end, family));
                        }
                    }
                    if reverse {
                        runs.reverse();
                    }
                    paths.clear();
                    bitmaps.clear();
                    advance = 0.;
                    joins.clear();
                    for (start, end, family) in runs {
                        let part = &text[start..end];
                        let shaped = family.and_then(|family| {
                            self.shape_run(part, &family, weight, italic, rtl, spacing, &[], false)
                                .ok()
                                .filter(|(_, w)| {
                                    family == name || !w.paths.is_empty() || !w.bitmaps.is_empty()
                                })
                        });
                        let (_, w) = match shaped {
                            Some(w) => w,
                            None => {
                                // Aucun dessin disponible : conserver le reste de la vidéo.
                                log::warn!(
                                    "font {name}: missing U+{:04X}",
                                    part.chars().next().unwrap_or_default() as u32
                                );
                                self.shape_run(
                                    "�",
                                    "Scheherazade New",
                                    weight,
                                    italic,
                                    rtl,
                                    spacing,
                                    &[],
                                    false,
                                )?
                            }
                        };
                        for (path, ink) in &w.paths {
                            paths.push((
                                path.clone()
                                    .transform(Transform::from_translate(advance, 0.))
                                    .ok_or("glyph")?,
                                *ink,
                            ));
                        }
                        for mut image in w.bitmaps.iter().cloned() {
                            image.origin[0] += advance;
                            bitmaps.push(image);
                        }
                        advance += w.advance;
                    }
                    break;
                }
                continue;
            }
            if !boundaries.is_empty() && (g.cluster as usize) < previous {
                if let Some(&(letter, _, _)) = boundaries.iter().find(|b| b.2 == previous) {
                    joins.push((letter, paths.len(), advance));
                }
                previous = g.cluster as usize;
            }
            for (glyph, ink, layer) in fonts::layers(&face, GlyphId(g.glyph_id as u16)) {
                let mut outline = Outline::default();
                face.outline_glyph(glyph, &mut outline);
                if let Some(path) = outline.0.finish() {
                    let tr = Transform::from_row(
                        em,
                        0.,
                        if font.synthetic_italic { em * 0.25 } else { 0. },
                        -em,
                        advance + p.x_offset as f32 * em,
                        -(p.y_offset as f32) * em,
                    );
                    let tr = tr.pre_concat(Transform::from_row(
                        layer.a, layer.b, layer.c, layer.d, layer.e, layer.f,
                    ));
                    paths.push((
                        path.transform(tr).ok_or("glyph")?,
                        ink.map(|v| v.map(|b| b as f32 / 255.)),
                    ));
                } else if let Some(strike) = face.glyph_raster_image(glyph, 128) {
                    // Les emoji Android utilisent CBDT. Borner le décodage des polices importées.
                    if strike.format == rustybuzz::ttf_parser::RasterImageFormat::PNG
                        && strike.pixels_per_em > 0
                    {
                        let mut reader = image::io::Reader::with_format(
                            std::io::Cursor::new(strike.data),
                            image::ImageFormat::Png,
                        );
                        let mut limits = image::io::Limits::default();
                        limits.max_image_width = Some(512);
                        limits.max_image_height = Some(512);
                        reader.limits(limits);
                        if let Ok(image) = reader.decode() {
                            let ppem = strike.pixels_per_em as f32;
                            bitmaps.push(super::BitmapGlyph {
                                origin: [
                                    advance + p.x_offset as f32 * em + strike.x as f32 / ppem,
                                    -(p.y_offset as f32) * em
                                        - (strike.y as f32 + image.height() as f32) / ppem,
                                ],
                                ppem,
                                image: Arc::new(image.into_rgba8()),
                            });
                        }
                    }
                }
            }
            if p.x_advance != 0 {
                advance += p.x_advance as f32 * em + spacing;
            }
        }
        let space = face
            .glyph_index(' ')
            .and_then(|g| face.glyph_hor_advance(g))
            .map_or(0.25, |v| v as f32 * em);
        // Les polices système Microsoft réservent l'interligne dans leurs métriques Windows.
        let mut baseline = (face.ascender() as f32 + face.descender() as f32) * em * 0.5;
        if face.line_gap() > 0 && !rtl && !matches!(name, "Surahs" | "Surahs2" | "Reciters") {
            if let Some(os2) = face.tables().os2 {
                baseline =
                    (os2.windows_ascender() as f32 + os2.windows_descender() as f32) * em * 0.5;
            }
        }
        let entry = Arc::new(Shaped {
            bitmaps,
            advance,
            joins,
            // Le trait de Lifta Black mesure environ 0,28 em.
            max_join_height: if lifta { 0.32 } else { 0.16 },
            space,
            height: face.height() as f32 * em,
            synthetic: font.synthetic_bold,
            baseline,
            paths,
        });
        if self.paths.len() >= 1024 {
            self.paths.clear();
        }
        self.paths.insert(id, entry.clone());
        Ok((id, entry))
    }

    /// Range le masque de remplissage et de contour dans une texture persistante à deux canaux.
    pub(super) fn raster(
        &mut self,
        gpu: &Upload<'_>,
        id: u64,
        word: &Shaped,
        size: f32,
        stroke: f32,
        density: f32,
    ) -> Result<Vec<Tile>, String> {
        let cuts = &word.joins;
        let k = (id, size.to_bits(), stroke.to_bits(), density.to_bits());
        if let Some(v) = self.masks.get(&k) {
            return Ok(v.clone());
        }
        let mut tiles = Vec::new();
        let mut first = 0;
        while first < word.paths.len() {
            let ink = word.paths[first].1;
            let mut end = first + 1;
            while end < word.paths.len()
                && word.paths[end].1 == ink
                && !cuts.iter().any(|j| j.1 == end)
            {
                end += 1;
            }
            let paths = &word.paths[first..end];
            let mut bounds = [f32::MAX, f32::MAX, f32::MIN, f32::MIN];
            for (path, _) in paths {
                let b = path.bounds();
                bounds[0] = bounds[0].min(b.left() * size);
                bounds[1] = bounds[1].min(b.top() * size);
                bounds[2] = bounds[2].max(b.right() * size);
                bounds[3] = bounds[3].max(b.bottom() * size);
            }
            let bold = if word.synthetic { size * 0.025 } else { 0. };
            // Arrondir dans le repère du projet pour garder la même géométrie pendant un zoom.
            let pad = (stroke + bold).ceil();
            let left = bounds[0].floor() - pad;
            let top = bounds[1].floor() - pad;
            let width = bounds[2].ceil() - left + pad;
            let height = bounds[3].ceil() - top + pad;
            // Limiter chaque masque à l'atlas en gardant deux pixels de garde par côté.
            let scale = density.min(((SIDE as f32 - 4.) / width.max(height)).floor().max(1.));
            let (stroke, bold) = (stroke * scale, bold * scale);
            let (left, top) = (left * scale - 2., top * scale - 2.);
            let width = (width * scale).ceil() as u32 + 4;
            let height = (height * scale).ceil() as u32 + 4;
            if width > SIDE || height > SIDE {
                return Err(format!("mask {width}x{height}"));
            }
            let mut mask = Pixmap::new(width, height).ok_or("pixmap")?;
            let mut paint = Paint {
                blend_mode: BlendMode::Plus,
                ..Default::default()
            };
            let tr = Transform::from_row(size * scale, 0., 0., size * scale, -left, -top);
            for (path, _) in paths {
                let path = path.clone().transform(tr).ok_or("glyph")?;
                for (w, red, green) in [(stroke * 2. + bold, 0, 255), (bold, 255, 0)] {
                    if w <= 0. || green == 255 && stroke == 0. {
                        continue;
                    }
                    paint.set_color_rgba8(red, green, 0, 255);
                    mask.stroke_path(
                        &path,
                        &paint,
                        &Stroke {
                            width: w,
                            line_join: LineJoin::Round,
                            ..Default::default()
                        },
                        Transform::identity(),
                        None,
                    );
                }
                paint.set_color_rgba8(255, 0, 0, 255);
                mask.fill_path(
                    &path,
                    &paint,
                    FillRule::Winding,
                    Transform::identity(),
                    None,
                );
            }
            let area = self.store_pixels(gpu, width, height, mask.data())?;
            let origin = [left / scale, top / scale + (word.baseline * size).round()];
            let after = cuts.iter().find(|j| j.1 >= end).map_or(0, |j| j.0);
            // Répéter une seule colonne d'encre à la jonction, jamais les points ni les voyelles.
            if let Some(&(letter, _, x)) = cuts.iter().find(|j| j.1 == first) {
                let col = (x * size * scale - left).round() as i32;
                if col >= 0 && col < width as i32 {
                    let ink =
                        |y: &i32| mask.data()[((*y as u32 * width + col as u32) * 4) as usize] > 64;
                    if let Some(mid) = (0..height as i32)
                        .filter(ink)
                        .min_by_key(|y| (*y + top as i32).abs())
                    {
                        let lo = (0..mid).rev().find(|y| !ink(y)).unwrap_or(0);
                        let hi = (mid + 1..height as i32)
                            .find(|y| !ink(y))
                            .unwrap_or(height as i32 - 1);
                        if (mid as f32 + top).abs() < size * scale * 0.18
                            && (hi - lo - 1) as f32 <= (size * scale * word.max_join_height).max(3.)
                        {
                            let pad = stroke.ceil() as i32;
                            let y = (lo - pad).max(0);
                            let h = (hi + pad + 1).min(height as i32) - y;
                            tiles.push(Tile {
                                bitmap: false,
                                guide: None,
                                after,
                                bridge: Some(letter),
                                width: 0.,
                                reveal: 1.,
                                remaining: 0.,
                                area: [area[0] + col as f32, area[1] + y as f32, 1., h as f32],
                                mask_scale: scale,
                                origin: [x * size, origin[1] + y as f32 / scale],
                                color: word.paths[first].1,
                            });
                        }
                    }
                }
            }
            tiles.push(Tile {
                bitmap: false,
                guide: None,
                after,
                bridge: None,
                width: area[2] / scale,
                reveal: 1.,
                remaining: 0.,
                area,
                mask_scale: scale,
                origin,
                color: ink,
            });
            first = end;
        }
        for glyph in &word.bitmaps {
            let image = &glyph.image;
            let area = self.store_pixels(gpu, image.width(), image.height(), image.as_raw())?;
            tiles.push(Tile {
                bitmap: true,
                guide: None,
                after: 0,
                bridge: None,
                width: area[2] * size / glyph.ppem,
                reveal: 1.,
                remaining: 0.,
                area,
                mask_scale: glyph.ppem / size,
                origin: [
                    glyph.origin[0] * size,
                    (glyph.origin[1] + word.baseline) * size,
                ],
                color: None,
            });
        }
        self.masks.insert(k, tiles.clone());
        Ok(tiles)
    }
}
