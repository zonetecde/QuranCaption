//! Ordre bidirectionnel, césure et mise en page des mots dans le repère du projet.
use super::{key, Cache, FontSizeLimit, Layout, Line, Run, Shaped, State, Upload, Word};
use icu_properties::{
    props::{LineBreak as LB, Script},
    CodePointMapData,
};
use std::sync::Arc;
use unicode_bidi::{bidi_class, BidiClass, BidiInfo, Level};

/// Sélectionne le sukūn courbe de QuranWBW sur la seule copie destinée au dessin.
fn indopak_sukun<'a>(text: &'a str, font: &str, s: &State<'_>) -> std::borrow::Cow<'a, str> {
    if font == "IndoPak"
        && (s.r.id == "arabic" || s.r.id.starts_with("arabic-echo-"))
        && s.string("mushaf-style") == "Indopak"
        && text.contains('\u{06e1}')
    {
        text.replace('\u{06e1}', "\u{0652}").into()
    } else {
        text.into()
    }
}

/// Préserve les avances arabes, même pour la basmala QPC1 codée en ASCII.
fn letter_spacing(text: &str, font: &str, requested: f32) -> f32 {
    if requested != 0.
        && (font.eq_ignore_ascii_case("QPC1BSML")
            || text.chars().any(|c| bidi_class(c) == BidiClass::AL))
    {
        0.
    } else {
        requested
    }
}

/// Repère les écritures chinoises et japonaises, même si les styles séparent les caractères.
fn is_cjk(c: char) -> bool {
    c >= '\u{2e80}'
        && matches!(
            CodePointMapData::<Script>::new().get(c),
            Script::Han | Script::Hiragana | Script::Katakana
        )
}

/// Autorise les coupures chinoises et japonaises sans isoler la ponctuation ni les petits kana.
fn cjk_break(left: char, right: char) -> bool {
    if left < '\u{2e80}' && right < '\u{2e80}' {
        return false;
    }
    let classes = CodePointMapData::<LB>::new();
    let a = classes.get(left);
    let b = classes.get(right);
    let ends = matches!(
        a,
        LB::Ideographic
            | LB::ConditionalJapaneseStarter
            | LB::Nonstarter
            | LB::ClosePunctuation
            | LB::CloseParenthesis
            | LB::Exclamation
            | LB::CombiningMark
    ) || matches!(left, '”' | '’');
    let starts = matches!(b, LB::Ideographic | LB::OpenPunctuation) || matches!(right, '“' | '‘');
    (ends && starts)
        || (ends && matches!(b, LB::Alphabetic | LB::Numeric))
        || (starts && matches!(a, LB::Alphabetic | LB::Numeric))
}

/// Conserve les coupures sans espace même lorsque deux caractères ont des styles distincts.
fn text_parts<'a>(
    mut text: &'a str,
    rtl: bool,
    cjk: bool,
    previous: &'a mut char,
) -> impl Iterator<Item = (&'a str, bool)> {
    std::iter::from_fn(move || {
        let first = text.chars().next()?;
        let soft = *previous == '-' || (cjk && cjk_break(*previous, first));
        for (i, c) in text.char_indices() {
            if i > 0
                && (matches!(*previous, ' ' | '\n' | '\t')
                    || (!rtl && *previous == '-')
                    || (cjk && cjk_break(*previous, c)))
            {
                let (part, rest) = text.split_at(i);
                text = rest;
                return Some((part, soft));
            }
            *previous = c;
        }
        Some((std::mem::take(&mut text), soft))
    })
}

impl Line {
    /// Indique si la ligne contient une prolongation retenue après filtrage des durées.
    pub(super) fn has_madd(&self, runs: &[Run]) -> bool {
        self.words.iter().any(|w| !runs[w.index].madds.is_empty())
    }

    /// Les fragments contigus (Tajweed, bidi) gardent un pivot commun après étirement.
    pub(super) fn group_bounds(&mut self) {
        for group in self.words.chunk_by_mut(|a, b| a.group == b.group) {
            let mut left = f32::MAX;
            let mut right = f32::MIN;
            for w in group.iter() {
                left = left.min(w.x);
                right = right.max(w.x + w.width);
            }
            for w in group {
                w.group_bounds = [left, right - left];
            }
        }
    }

    /// Étendue horizontale du texte, dans le repère local de la ligne.
    pub(super) fn left(&self) -> f32 {
        self.words.iter().map(|w| w.x).fold(f32::MAX, f32::min)
    }

    /// Réordonne les mots et les espaces après la césure. Les indices restent ceux des timings.
    fn reorder(&mut self, start: f32) {
        let mut levels = Vec::new();
        let mut widths = Vec::new();
        let mut previous = 0.;
        for (i, word) in self.words.iter().enumerate() {
            if i > 0 {
                levels.push(word.gap_level);
                widths.push(word.x - previous);
            }
            levels.push(word.level);
            widths.push(word.width);
            previous = word.x + word.width;
        }
        let mut x = start;
        for i in BidiInfo::reorder_visual(&levels) {
            if i % 2 == 0 {
                self.words[i / 2].x = x;
            }
            x += widths[i];
        }
        self.words.sort_by(|a, b| a.x.total_cmp(&b.x));
    }
}

/// Résout les niveaux sur le paragraphe entier. Les glyphes QPC privés ont la direction de l'arabe.
fn speech_levels(runs: &[Run], rtl: bool, translation: bool) -> (Vec<usize>, Vec<Level>) {
    let mut text = String::new();
    let mut offsets = Vec::new();
    let mut byte_map = Vec::new();
    for run in runs {
        offsets.push(byte_map.len());
        // Les codes ASCII QPC1 et les crochets ne sont pas du texte latin.
        // On préserve la longueur UTF-8 pour retrouver le niveau de chaque octet après résolution.
        let qpc = run
            .font
            .as_deref()
            .is_some_and(|name| name.starts_with("QPC"));
        for c in run.text.chars() {
            byte_map.extend(std::iter::repeat_n(text.len(), c.len_utf8()));
            // Un crochet de traduction suit la direction du paragraphe, y compris devant un numéro.
            if translation && !rtl && run.font.as_deref() == Some("QPC2BSML") {
                text.push('a');
            } else if (qpc && !c.is_whitespace()) || matches!(c, '\u{e000}'..='\u{f8ff}') {
                text.push('ا');
            } else {
                text.push(c);
            }
        }
        if run.line_break {
            text.push('\n');
        }
    }
    let bidi = BidiInfo::new(&text, Some(if rtl { Level::rtl() } else { Level::ltr() }));
    (
        offsets,
        byte_map.into_iter().map(|i| bidi.levels[i]).collect(),
    )
}

/// Ligne d'aide mesurée en em du mot arabe, avant l'ajustement à la boîte.
struct Guide {
    kind: usize,
    gap: f32,
    key: u64,
    shape: Arc<Shaped>,
    size: f32,
    left: f32,
    height: f32,
}

/// Choisit une police de texte indépendante des glyphes de page du mushaf.
fn guide_font(text: &str) -> &'static str {
    if text.contains(|c| ('\u{0900}'..='\u{09ff}').contains(&c)) {
        let bengali = text.contains(|c| ('\u{0980}'..='\u{09ff}').contains(&c));
        if cfg!(windows) {
            "Nirmala UI"
        } else if cfg!(target_os = "macos") {
            if bengali {
                "Bangla Sangam MN"
            } else {
                "Devanagari Sangam MN"
            }
        } else if bengali {
            "Noto Sans Bengali"
        } else {
            "Noto Sans Devanagari"
        }
    } else if text.contains(|c| bidi_class(c) == BidiClass::AL) {
        "Scheherazade New"
    } else {
        "sans-serif"
    }
}

impl Cache {
    /// Conserve le médaillon de la police si elle compose les chiffres en un seul signe.
    fn verse_number_font<'a>(
        &mut self,
        text: &str,
        name: &'a str,
        weight: u16,
        italic: bool,
    ) -> &'a str {
        if name.eq_ignore_ascii_case("Hafs") || !text.chars().all(|c| matches!(c, '٠'..='٩')) {
            return name;
        }
        // Un chiffre isolé ne permet pas de distinguer un chiffre nu d'un médaillon.
        let probe = if text.chars().count() == 1 {
            "٢٤"
        } else {
            text
        };
        if self
            .shape(probe, name, weight, italic, true, 0.)
            .is_ok_and(|(_, word)| word.paths.len() == 1)
        {
            name
        } else {
            "Hafs"
        }
    }

    /// Coupe aux espaces et réduit uniquement les mots indivisibles trop larges.
    fn guides(
        &mut self,
        texts: &[String; 2],
        width: f32,
        scales: [f32; 2],
        gaps: [f32; 2],
    ) -> Result<Vec<Guide>, String> {
        let mut lines = Vec::new();
        if width <= 0. {
            return Ok(lines);
        }
        for (kind, text) in texts.iter().enumerate() {
            let scale = scales[kind];
            let mut gap = gaps[kind];
            let font = guide_font(text);
            let mut line = String::new();
            let mut words = text.split_whitespace().peekable();
            while let Some(word) = words.next() {
                if !line.is_empty() {
                    line.push(' ');
                }
                line.push_str(word);
                let (key, shape) = self.shape(&line, font, 400, false, false, 0.)?;
                let mut left = 0_f32;
                let mut right = shape.advance;
                for (path, _) in &shape.paths {
                    left = left.min(path.bounds().left());
                    right = right.max(path.bounds().right());
                }
                let size = scale.min(width / (right - left).max(0.01));
                if let Some(next) = words.peek() {
                    let (_, candidate) =
                        self.shape(&format!("{line} {next}"), font, 400, false, false, 0.)?;
                    if candidate.advance * scale <= width {
                        continue;
                    }
                }
                lines.push(Guide {
                    kind,
                    gap,
                    key,
                    left: (width - (left + right) * size) * 0.5,
                    height: shape.height.max(1.2) * size,
                    size,
                    shape,
                });
                gap = 0.;
                line.clear();
            }
        }
        Ok(lines)
    }

    /// La largeur d'une ligne dépend des avances typographiques, jamais du nombre de pixels peints.
    pub(super) fn layout(
        &mut self,
        gpu: &Upload<'_>,
        s: &State<'_>,
        width: f32,
        density_limit: f32,
        peak_density: &mut f32,
    ) -> Result<Arc<Layout>, String> {
        let only = s.animations(11).any(|a| a.variant == 13);
        let camera = s.r.camera.as_ref().filter(|c| c.by_word());
        let planes = camera.filter(|c| !c.ensemble());
        let link_number = only
            || camera.is_some()
            || s.r.runs.iter().any(|r| r.verse_reveal.is_some())
            || s.animations(11)
                .any(|a| s.word_look(a).apply_to_verse_number);
        let varying = only || s.animations(11).any(|a| a.variant == 11);
        let reveal = if varying {
            s.r.runs
                .iter()
                .filter(|r| r.bold || r.italic || r.appearance.size.is_some())
                .map(|r| s.reveal(r) > 0.)
                .collect::<Vec<_>>()
        } else {
            vec![]
        };
        // Deux échantillons par axe à la taille affichée. Les paliers évitent de
        // recréer les masques à chaque image d'une animation de zoom.
        let pixels = s.scale().abs() * gpu.viewport_width / width;
        let density = if pixels > 1.5 {
            4.
        } else if pixels > 0.5 {
            2.
        } else if s.r.runs.len() == 1
            && matches!(
                s.r.runs[0].font.as_deref(),
                Some("Elgharib-istieadha" | "Basmalah")
            )
        {
            // Les petites calligraphies restent lisibles à leur taille finale.
            (2. * pixels).max(0.01)
        } else {
            1.
        };
        let speech = s.on("speech");
        let w = width * s.num("width", 100.) / 100.;
        let keep_number = s.r.id == "arabic"
            && !speech
            && s.on("verse-number-keep-with-word")
            && s.r.runs.iter().any(|run| run.verse);
        // Seule la composition à plat dépend de la position du texte. La caméra recadre
        // le mot avec son numéro après la projection de chaque plan.
        let edges = if keep_number && planes.is_none() {
            let scale = s.scale();
            let pivot = w * (s.num("anchor-x", 50.) / 100. - 0.5);
            let offset = s.num("horizontal-position", 0.) + (1. - scale) * pivot;
            let scale = scale.abs().max(0.001);
            [
                (width * 0.5 + offset) / scale,
                (width * 0.5 - offset) / scale,
            ]
        } else {
            [f32::INFINITY; 2]
        };
        let id = key((
            s.r.geometry,
            s.r.animated_layout
                .iter()
                .map(|name| (name, s.num(name, 0.).to_bits()))
                .collect::<Vec<_>>(),
            density.to_bits(),
            reveal,
            only,
            link_number,
            (keep_number, edges.map(f32::to_bits), planes.is_some()),
            if varying { s.active + 1 } else { 0 },
            s.r.id == "arabic",
        ));
        if let Some(prev) = self.layouts.get(&id) {
            return Ok(prev.clone());
        }
        let density = density.min(density_limit);
        *peak_density = peak_density.max(density);
        let rtl = s.rtl();
        let levels = (speech || s.r.styles.contains_key("custom-text-direction"))
            .then(|| speech_levels(&s.r.runs, rtl, s.r.id != "arabic"));
        let base_level = if rtl { Level::rtl() } else { Level::ltr() };
        let mut gap_level = base_level;
        let font_size = s.num("font-size", 60.).clamp(1., 1200.);
        let mut leading = s.num("line-height", 1.2).max(0.01);
        let mut parts = Vec::new();
        let mut space = false;
        let mut trailing = None;
        let mut previous = ' ';
        let cjk = s.r.runs.iter().any(|r| r.text.chars().any(is_cjk));
        let speech_brackets = speech
            && s.r
                .runs
                .iter()
                .any(|r| r.font.as_deref() == Some("QPC2BSML"));
        let mut newline = false;
        let mut has_break = false;
        for (i, r) in s.r.runs.iter().enumerate() {
            let ornament = s.on("show-decorative-brackets") && (i == 0 || i + 1 == s.r.runs.len());
            if only && !ornament && !r.words.contains(&s.active) {
                if r.text.chars().all(char::is_whitespace) {
                    space = true;
                }
                continue;
            }
            let show = s.reveal(r) > 0.;
            let inline = s.inline(r);
            let run_size = (inline.num("font-size", font_size)
                * if show {
                    r.appearance.size.unwrap_or(100.) / 100.
                } else {
                    1.
                })
            .clamp(1., 1200.);
            let ratio = run_size / font_size;
            // Le médaillon arabe forme un seul signe, même quand sa source contient plusieurs chiffres.
            let number = r.verse && (s.r.id == "arabic" || s.r.id.starts_with("arabic-echo-"));
            let requested = if number {
                0.
            } else {
                inline.num("letter-spacing", 0.)
            };
            let gap = inline.num("word-spacing", 0.);
            let weight = match inline.string("font-weight") {
                "bold" | "bolder" => 700,
                "lighter" => 100,
                _ => inline.num("font-weight", 400.) as u16,
            };
            let weight = if r.bold && show { 700 } else { weight };
            let italic = inline.on("enable-italic") || r.italic && show;
            let name = r
                .font
                .as_deref()
                .unwrap_or_else(|| inline.string("font-family"));
            // Une adresse ou un nombre peut changer de direction au milieu d'un mot.
            let mut cursor = 0;
            while cursor < r.text.len() {
                let mut end = r.text.len();
                let mut level = base_level;
                if let Some((offsets, levels)) = &levels {
                    let bytes = &levels[offsets[i]..offsets[i] + end];
                    level = bytes[cursor];
                    if let Some(change) = bytes[cursor..].iter().position(|v| *v != level) {
                        end = cursor + change;
                    }
                }
                let slice = &r.text[cursor..end];
                cursor = end;
                let text = match inline.string("text-transform") {
                    "uppercase" => slice.to_uppercase(),
                    "lowercase" => slice.to_lowercase(),
                    "capitalize" => slice
                        .split_inclusive(|c: char| {
                            c.is_whitespace()
                                || matches!(c, '-' | '–' | '—' | '«' | '“' | '"' | '(' | '[' | '/')
                        })
                        .map(|w| {
                            let mut chars = w.chars();
                            chars
                                .next()
                                .map(|c| c.to_uppercase().collect::<String>() + chars.as_str())
                                .unwrap_or_default()
                        })
                        .collect(),
                    _ => slice.to_owned(),
                };
                for (part, soft) in text_parts(&text, level.is_rtl(), cjk, &mut previous) {
                    let t = part.trim_end_matches([' ', '\n', '\t', '\r']);
                    if !t.is_empty() {
                        let name = if number {
                            self.verse_number_font(t, name, weight, italic)
                        } else {
                            name
                        };
                        let extra = letter_spacing(t, name, requested);
                        let (mut id, mut shaped) = self.shape_madd(
                            &indopak_sukun(t, name, &inline),
                            name,
                            weight,
                            italic,
                            level.is_rtl(),
                            extra / run_size,
                            &r.madds,
                        )?;
                        // Vérifier l'encre à taille fixe avant de mesurer la ligne pour que zoom
                        // et résolution de sortie ne changent pas la police en cours de lecture.
                        if !r.madds.is_empty()
                            && level.is_rtl()
                            && !name.eq_ignore_ascii_case("Hafs")
                            && !name.eq_ignore_ascii_case("Lifta Black")
                        {
                            let tiles = self.raster(gpu, id, &shaped, 96., 0., 1.)?;
                            if r.madds
                                .iter()
                                .any(|m| !tiles.iter().any(|t| t.bridge == Some(m.0)))
                            {
                                if let Ok((key, hafs)) =
                                    self.shape_madd(t, "Hafs", weight, italic, true, 0., &r.madds)
                                {
                                    let alt = self.raster(gpu, key, &hafs, 96., 0., 1.)?;
                                    if r.madds
                                        .iter()
                                        .all(|m| alt.iter().any(|t| t.bridge == Some(m.0)))
                                    {
                                        (id, shaped) = (key, hafs);
                                    }
                                }
                            }
                        }
                        leading = leading.max(s.num("line-height", 1.2) * ratio);
                        has_break |= newline;
                        // Sépare les deux crochets du texte par une espace.
                        let bracket =
                            s.on("show-decorative-brackets") && (i == 1 || i + 1 == s.r.runs.len());
                        parts.push((
                            i,
                            id,
                            shaped,
                            space || bracket,
                            newline,
                            trailing.take(),
                            soft,
                            ratio,
                            gap + extra,
                            level,
                            if space { gap_level } else { level },
                        ));
                        space = false;
                        newline = false;
                    }
                    if part.ends_with('\n') {
                        newline = true;
                    }
                    if part.ends_with([' ', '\t']) {
                        if !t.is_empty() {
                            trailing = parts.last().map(|p| p.2.space);
                        }
                        space = true;
                        gap_level = level;
                    }
                }
            }
            // Un saut manuel structure le sous-titre dès le début, même avant la révélation du mot.
            newline |= r.line_break;
        }
        // Sans espace de césure, le micro reste à gauche, lié au mot voisin.
        if s.on("show-microphone") && !parts.is_empty() {
            let at = if rtl { parts.len() } else { 0 };
            let run = parts[at.min(parts.len() - 1)].0;
            parts.insert(
                at,
                (
                    run,
                    key("show-microphone"),
                    Arc::new(Shaped::microphone()),
                    false,
                    false,
                    None,
                    false,
                    1.,
                    0.,
                    base_level,
                    base_level,
                ),
            );
        }
        let mut guides = std::collections::HashMap::new();
        let scales = ["word-phonetics-size", "word-translation-size"]
            .map(|key| s.num(key, 26.).clamp(10., 100.) / 100.);
        let gaps = ["word-phonetics-gap", "word-translation-gap"]
            .map(|key| s.num(key, 0.).clamp(0., 100.));
        for (i, part) in parts.iter().enumerate() {
            let Some(texts) = &s.r.runs[part.0].guides else {
                continue;
            };
            if i == 0 || parts[i - 1].0 != part.0 {
                guides.insert(i, self.guides(texts, part.2.advance, scales, gaps)?);
            }
        }
        // Réserver la hauteur du mot le plus annoté de chaque rang, y compris pendant le fitting.
        let guide_height = |line: &Line, size: f32| {
            if guides.is_empty() {
                return 0.;
            }
            line.words
                .iter()
                .filter_map(|word| {
                    let lines = guides.get(&word.index)?;
                    Some(
                        lines
                            .iter()
                            .map(|g| g.gap + g.height * parts[word.index].7 * size)
                            .sum::<f32>(),
                    )
                })
                .fold(0., f32::max)
        };
        // La boîte de fond est indépendante du paragraphe. Seul le padding du CSS
        // explicite réduit la largeur du texte dans le paragraphe de prévisualisation.
        let pad = if s.on("background-enable")
            && (!s.r.subtitle || s.string("custom-css").contains("padding"))
        {
            s.num("background-horizontal-padding", 0.)
        } else {
            0.
        };
        let bar = if s.on("line-background-enable") {
            2. * s.num("line-background-padding", 25.).max(0.)
        } else {
            0.
        };
        // Sans réserve, l'ajustement à la boîte peut remplir toute la ligne avant le premier madd.
        let available = (w - 2. * pad - bar).max(1.);
        let stretch = parts.iter().any(|part| !part.2.joins.is_empty());
        let max_width = if stretch { available * 0.8 } else { available };
        let height = s.num("max-height", 0.);
        let auto_fit = s.get("fit-text-to-box").as_bool();
        let fit = auto_fit.unwrap_or(height > 0.);
        let max_lines = if has_break {
            0
        } else {
            s.num("max-line", 0.) as usize
        };
        // Les anciens projets ignorent le fond de ligne pendant la mesure sans limite de lignes.
        let measure_width = if !stretch && max_lines == 0 && height > 0. && auto_fit.is_none() {
            (w - 2. * pad).max(1.)
        } else {
            max_width
        };
        let number_limit = match s.string("horizontal-text-alignment") {
            "left" => edges[1] + max_width * 0.5,
            "right" => edges[0] + max_width * 0.5,
            "justify" if rtl => edges[0] + max_width * 0.5,
            "justify" => edges[1] + max_width * 0.5,
            _ => 2. * edges[0].min(edges[1]),
        };
        // Sans ajustement, conserver les lignes communes aux décors et aux soulignements.
        // La caméra recadre toujours le numéro avec son mot, même dans ce cas.
        let planes = planes.filter(|_| fit || max_lines > 0);
        let starts_plane = |i: usize| {
            planes.is_some_and(|cam| {
                i > 0 && i < parts.len() && cam.group(parts[i - 1].0) != cam.group(parts[i].0)
            })
        };
        let same_plane =
            |_: &Line, next: &Line| !next.words.first().is_some_and(|w| starts_plane(w.index));
        let wrap = |size: f32, limit: f32| {
            let mut lines = vec![Line::default()];
            for (index, (_, _, v, sp, nl, trailing, soft, ratio, spacing, level, gap_level)) in
                parts.iter().enumerate()
            {
                if starts_plane(index) {
                    lines.push(Line::default());
                }
                let mut line = lines.last_mut().unwrap();
                let width = v.advance * (size * ratio);
                // Réserver aussi les signes attachés au caractère, même dans un autre run.
                let mut needed = width;
                if (cjk || speech_brackets) && (*soft || *sp) {
                    for (i, part) in parts.iter().enumerate().skip(index + 1) {
                        if part.3 || part.4 || part.6 || starts_plane(i) {
                            break;
                        }
                        needed += part.2.advance * (size * part.7);
                    }
                }
                let size = size * ratio;
                let gap = if *sp {
                    {
                        let r = &s.r.runs[parts[index].0];
                        // Les espaces des crochets prennent la police du verset et non celle des ornements.
                        let em = if s.on("show-decorative-brackets")
                            && r.font.as_deref() == Some("QPC2BSML")
                        {
                            parts.get(1).map_or(v.space, |item| item.2.space)
                        } else if r.verse && s.string("mushaf-style") == "Indopak" {
                            // Le signe d'arrêt déborde du dernier mot devant le suffixe en Hafs.
                            let prev = index.checked_sub(1).and_then(|i| parts.get(i));
                            prev.map_or(v.space, |item| {
                                let stop = s.r.runs[item.0]
                                    .text
                                    .trim_end()
                                    .ends_with(|c| matches!(c, '\u{06d6}'..='\u{06dc}'));
                                item.2.space
                                    + if stop {
                                        0.5 * (item.2.space + v.space)
                                    } else {
                                        0.
                                    }
                            })
                        } else {
                            trailing.unwrap_or(v.space)
                        };
                        // Certaines fontes réservent très peu de place avant le médaillon.
                        let em = if r.verse && s.r.id == "arabic" {
                            em.max(0.32)
                        } else {
                            em
                        };
                        em * size + spacing
                    }
                } else {
                    0.
                };
                let attached = keep_number && s.r.runs[parts[index].0].verse;
                let overflow = if attached {
                    !fit && line.width + gap + needed > number_limit + 0.01
                } else {
                    (*sp || *soft) && line.width + gap + needed > limit + 0.01
                };
                if !line.words.is_empty() && (*nl || overflow) {
                    let mut next = Line::default();
                    // Déplacer le groupe entier avant la projection, sans annuler les sauts
                    // explicites ni empêcher une césure si le groupe dépasse à lui seul la largeur.
                    if let Some(cam) = camera.filter(|_| planes.is_none() && !*nl && !attached) {
                        let group = cam.group(parts[index].0);
                        let first = line
                            .words
                            .iter()
                            .rposition(|word| cam.group(parts[word.index].0) != group)
                            .map_or(0, |i| i + 1);
                        if first > 0 && first < line.words.len() {
                            let x = line.words[first].x;
                            if line.width - x + gap + needed <= limit + 0.01 {
                                next.words = line.words.split_off(first);
                                for word in &mut next.words {
                                    word.x -= x;
                                }
                                next.width = line.width - x;
                                let prev = line.words.last().unwrap();
                                line.width = prev.x + prev.width;
                            }
                        }
                    }
                    // Garder le mot et le numéro ensemble si la paire tient sur la ligne suivante.
                    if next.words.is_empty()
                        && link_number
                        && !*nl
                        && !attached
                        && line.words.len() > 1
                    {
                        let last = line.words.last().unwrap();
                        let run = &s.r.runs[parts[index].0];
                        if last.width + gap + needed <= limit
                            && run.joins_number(&s.r.runs[parts[last.index].0])
                        {
                            let mut moved = line.words.pop().unwrap();
                            let end = line.words.last().unwrap();
                            line.width = end.x + end.width;
                            moved.x = 0.;
                            next.width = moved.width;
                            next.words.push(moved);
                        }
                    }
                    lines.push(next);
                    line = lines.last_mut().unwrap();
                }
                if !line.words.is_empty() {
                    line.width += gap;
                }
                line.words.push(Word {
                    tiles: vec![],
                    level: *level,
                    gap_level: *gap_level,
                    group: 0,
                    group_bounds: [0.; 2],
                    index,
                    height: (v.height * size).round(),
                    x: line.width,
                    width,
                });
                line.width += width;
            }
            lines
        };
        let plane_limit = |lines: &[Line], size: f32| {
            let count = lines.len();
            if max_lines > 0 && count > max_lines {
                return Some(FontSizeLimit::Lines(max_lines));
            }
            // L’ajustement mesure la ligne complète, numéro compris.
            if fit
                && lines.iter().any(|line| {
                    let attached = keep_number
                        && line
                            .words
                            .last()
                            .is_some_and(|word| s.r.runs[parts[word.index].0].verse);
                    let width = if attached {
                        max_width.min(number_limit)
                    } else {
                        measure_width
                    };
                    line.width > width + 0.01
                })
            {
                return Some(FontSizeLimit::Box);
            }
            if !fit || height <= 0. {
                return None;
            }
            // La boîte de ligne centrée peut laisser dépasser les descendantes du dernier
            // rang. Chromium arrondit la demi-interligne avant de mesurer scrollHeight.
            let line = leading * size;
            let glyph = lines
                .last()
                .unwrap()
                .words
                .iter()
                .map(|w| w.height)
                .fold(0., f32::max);
            let extra = ((line - glyph) * 0.5).floor() + glyph - line;
            let annotations = lines
                .iter()
                .map(|line| guide_height(line, size))
                .sum::<f32>();
            (((height + line * count as f32 + annotations) * 0.5 + extra.max(0.)).round() > height)
                .then_some(FontSizeLimit::Box)
        };
        // Une seule taille pour le sous-titre, limitée par son plan le plus encombrant.
        let limit = |lines: &[Line], size: f32| {
            lines
                .chunk_by(same_plane)
                .find_map(|p| plane_limit(p, size))
        };
        let mut size = font_size;
        let mut lines = wrap(size, measure_width);
        let mut font_size_limit = limit(&lines, size);
        if font_size_limit.is_some() {
            let mut lo = 1.;
            let mut hi = size;
            for _ in 0..8 {
                let m = (lo + hi) * 0.5;
                if let Some(reason) = limit(&wrap(m, measure_width), m) {
                    // The smallest rejected size identifies the binding constraint.
                    font_size_limit = Some(reason);
                    hi = m;
                } else {
                    lo = m;
                }
            }
            size = lo;
        }
        if size != font_size || measure_width != max_width {
            lines = wrap(size, max_width);
        }
        let line_h = leading * size;
        let text_h = lines
            .chunk_by(same_plane)
            .map(|p| line_h * p.len() as f32 + p.iter().map(|l| guide_height(l, size)).sum::<f32>())
            .fold(0., f32::max);
        let box_h = if fit && height > 0. { height } else { text_h };
        // Le fond rétabli après la mesure peut ajouter une ligne. Le débordement
        // reste alors sous le paragraphe, sans remonter le premier rang.
        let aligned_h = text_h.min(box_h);
        let y = match s.string("vertical-text-alignment") {
            "top" => -box_h * 0.5,
            "bottom" => box_h * 0.5 - aligned_h,
            _ => -aligned_h * 0.5,
        };
        let stroke = if s.on("outline-enable") {
            s.num("text-outline", 0.).clamp(0., 60.)
        } else {
            0.
        };
        let count = lines.len();
        let mut groups = 0;
        let mut guide_offset = 0.;
        let mut first_line = 0;
        for (i, line) in lines.iter_mut().enumerate() {
            let align = s.string("horizontal-text-alignment");
            let end_plane = line.words.last().is_some_and(|w| starts_plane(w.index + 1));
            // Justifier les espaces, sans écarter les spans contigus d'un même mot.
            let gaps = if align == "justify"
                && i + 1 < count
                && !end_plane
                && !parts[line.words.last().unwrap().index + 1].4
            {
                line.words
                    .iter()
                    .skip(1)
                    .filter(|word| parts[word.index].3)
                    .count()
            } else {
                0
            };
            let space = if gaps > 0 {
                (max_width - line.width).max(0.) / gaps as f32
            } else {
                0.
            };
            if gaps > 0 {
                line.width = line.width.max(max_width);
            }
            let x = match align {
                "left" => -max_width * 0.5,
                "right" => max_width * 0.5 - line.width,
                "justify" if rtl => max_width * 0.5 - line.width,
                "justify" => -max_width * 0.5,
                _ => -line.width * 0.5,
            };
            // Chromium aligne la ligne de base sur la grille logique avant la mise à l'échelle.
            let mid = y + line_h * ((i - first_line) as f32 + 0.5) + guide_offset;
            guide_offset += guide_height(line, size);
            if end_plane {
                first_line = i + 1;
                guide_offset = 0.;
            }
            line.y = if has_break && !rtl {
                mid.floor()
            } else {
                (mid + 0.5).floor()
            };
            let mut offset = 0.;
            for (j, word) in line.words.iter_mut().enumerate() {
                let (run, k, shaped, separated, _, _, _, ratio, ..) = &parts[word.index];
                let size = size * ratio;
                if j > 0 && *separated {
                    offset += space;
                }
                let look = &s.r.runs[*run].appearance;
                let stroke = if look.outline_color.is_some() {
                    look.outline_width.unwrap_or(2.).clamp(0., 60.)
                } else {
                    stroke
                };
                word.tiles = self.raster(gpu, *k, shaped, size, stroke, density)?;
                if let Some(source) = s.r.runs[*run].font.as_deref() {
                    if source.starts_with("QPC1_p") || source == "qaloon10" {
                        // La ligne de ces familles s'aligne sur la métrique inférieure de la fonte.
                        let dy =
                            (shaped.baseline * size).floor() - (shaped.baseline * size).round();
                        for tile in &mut word.tiles {
                            tile.origin[1] += dy;
                        }
                    } else if source.starts_with("QPC2_p") {
                        // La substitution de U+0020 élargit la boîte de ligne en mode QPC V2.
                        let dy = (size / 32.).round();
                        for tile in &mut word.tiles {
                            tile.origin[1] += dy;
                        }
                    } else if s.r.runs[*run].verse && s.string("mushaf-style") == "Indopak" {
                        if let Some(main) = parts.first() {
                            for tile in &mut word.tiles {
                                tile.origin[1] = (tile.origin[1]
                                    - (shaped.baseline * size).round())
                                    + (main.2.baseline * size).round();
                            }
                        }
                    }
                }
                if let Some(lines) = guides.get(&word.index) {
                    let mut top = line_h * 0.5;
                    for guide in lines {
                        top += guide.gap;
                        let h = guide.height * size;
                        let mut tiles = self.raster(
                            gpu,
                            guide.key,
                            &guide.shape,
                            guide.size * size,
                            0.,
                            density,
                        )?;
                        for tile in &mut tiles {
                            tile.guide = Some(guide.kind);
                            tile.origin[0] += guide.left * size;
                            tile.origin[1] += top + h * 0.5;
                        }
                        word.tiles.extend(tiles);
                        top += h;
                    }
                }
                // Certaines traductions séparent leurs unités alignées sans espace.
                if j == 0
                    || *separated
                    || (!s.r.runs[*run].words.is_empty()
                        && s.r.runs[*run].words != s.r.runs[parts[word.index - 1].0].words)
                {
                    groups += 1;
                }
                word.group = groups - 1;
                word.index = *run;
                word.x += offset;
                if levels.is_none() {
                    word.x = x + if rtl {
                        line.width - word.x - word.width
                    } else {
                        word.x
                    };
                }
            }
            if levels.is_some() {
                line.reorder(x);
            }
            line.group_bounds();
        }
        let result = Arc::new(Layout {
            font_size_limit,
            groups,
            lines,
            size,
            width: w,
            height: box_h,
        });
        if self.layouts.len() >= 256 {
            self.layouts.clear();
        }
        self.layouts.insert(id, result.clone());
        Ok(result)
    }
}

/// Les mêmes coupures s'appliquent aux phrases entières et aux traductions synchronisées.
#[test]
fn cjk_line_breaks() {
    for (text, expected) in [
        (
            "海中桅帆高舉，狀如山巒。",
            "海|中|桅|帆|高|舉，|狀|如|山|巒。",
        ),
        ("海「きょう、船です。」", "海|「きょ|う、|船|で|す。」"),
        ("コーヒーとABC123杯", "コー|ヒー|と|ABC123|杯"),
        ("漢か\u{3099}字", "漢|か\u{3099}|字"),
        ("海（山）水", "海|（山）|水"),
        ("繁體中文与简体中文", "繁|體|中|文|与|简|体|中|文"),
        ("これはit’sです", "こ|れ|は|it’s|で|す"),
    ] {
        let cjk = text.chars().any(is_cjk);
        let parts = text_parts(text, false, cjk, &mut ' ')
            .map(|(part, _)| part)
            .collect::<Vec<_>>()
            .join("|");
        assert_eq!(parts, expected);
        let mut previous = ' ';
        let mut split = String::new();
        for c in text.chars() {
            for (part, soft) in text_parts(&c.to_string(), false, cjk, &mut previous) {
                if soft {
                    split.push('|');
                }
                split.push_str(part);
            }
        }
        assert_eq!(split, expected);
    }
    assert_eq!(
        text_parts("one two-three\nfour", false, false, &mut ' ').collect::<Vec<_>>(),
        [
            ("one ", false),
            ("two-", false),
            ("three\n", true),
            ("four", false)
        ]
    );
}

/// Évite que ٢٤ soit dessiné ٤٢ sans cadre par une police à chiffres séparés.
#[test]
fn verse_number_medallions() {
    let mut cache = Cache::default();
    for font in ["Lifta Black", "Scheherazade New", "Hafs"] {
        for text in ["٧", "٢٤", "٤٢", "١٢٣", "٢٨٦"] {
            let name = cache.verse_number_font(text, font, 400, false);
            assert_eq!(name, "Hafs", "{font} {text}");
            let (_, word) = cache.shape(text, name, 400, false, true, 0.).unwrap();
            assert_eq!(word.paths.len(), 1, "{font} {text}");
        }
    }
    for (font, text) in [("qc-markers", "\u{e017}"), ("QPC1_p1", "A")] {
        assert_eq!(cache.verse_number_font(text, font, 400, false), font);
    }
}

/// Les aides restent dans la colonne du mot même si un terme est plus large que celle-ci.
#[test]
fn word_guides_fit() {
    let mut cache = Cache::default();
    let lines = cache
        .guides(
            &["bis'mi".into(), "In the name of the Most Merciful".into()],
            1.,
            [0.2, 0.32],
            [3., 7.],
        )
        .unwrap();
    assert!(lines.len() > 2);
    assert_eq!(lines[0].size, 0.2);
    assert_eq!(lines[1].size, 0.32);
    assert_eq!(lines[0].gap, 3.);
    assert_eq!(lines[1].gap, 7.);
    assert!(lines[2..].iter().all(|g| g.gap == 0.));
    let translation = cache
        .guides(&[String::new(), "name".into()], 2., [0.2, 0.32], [3., 7.])
        .unwrap();
    assert_eq!(translation[0].kind, 1);
    assert_eq!(translation[0].gap, 7.);
    for guide in lines {
        assert!(guide.height > 0.);
        for (path, _) in &guide.shape.paths {
            assert!(guide.left + path.bounds().left() * guide.size >= -0.001);
            assert!(guide.left + path.bounds().right() * guide.size <= 1.001);
        }
    }
}

/// Le sukūn de 114:1 et 13:2 change de tracé sans toucher aux autres signes ni à la source.
#[test]
fn indopak_sukun_rendering() {
    let row: super::Row = serde_json::from_value(serde_json::json!({
        "id": "arabic",
        "styles": {"mushaf-style": "Indopak", "other:mushaf-style": "Uthmani"},
        "runs": [{"text": "قُلۡ الۡاَمۡرَ رَبِّكُمۡ"}, {"part": "other:"}]
    }))
    .unwrap();
    let s = State::new(&row, 0., 1.);
    let source = row.runs[0].text.as_str();
    let display = indopak_sukun(source, "IndoPak", &s);
    assert_eq!(display, "قُلْ الْاَمْرَ رَبِّكُمْ");
    let other_marks = "\u{0652}\u{06df}\u{06e0}\u{06d9}";
    assert_eq!(indopak_sukun(other_marks, "IndoPak", &s), other_marks);
    assert_eq!(indopak_sukun(source, "Hafs", &s), source);
    let echo = super::Row {
        id: "arabic-echo-1-2".into(),
        styles: row.styles.clone(),
        ..Default::default()
    };
    assert_eq!(
        indopak_sukun(source, "IndoPak", &State::new(&echo, 0., 1.)),
        display
    );
    assert_eq!(
        indopak_sukun(source, "IndoPak", &s.inline(&row.runs[1])),
        source
    );
    let mut cache = Cache::default();
    let (_, original) = cache
        .shape(source, "IndoPak", 400, false, true, 0.)
        .unwrap();
    let (_, drawn) = cache
        .shape(&display, "IndoPak", 400, false, true, 0.)
        .unwrap();
    assert_eq!(original.advance, drawn.advance);
    assert_ne!(original.paths, drawn.paths);
}

/// Les deux basmalas gardent leur largeur naturelle sans affecter la ponctuation latine.
#[test]
fn arabic_letter_spacing() {
    for spacing in [-10., 10.] {
        for (text, font) in [
            ("#\"!", "QPC1BSML"),
            ("ﭑﭒﭓ", "QPC2BSML"),
            ("ﭑ", "QPC1_p1"),
            ("ﱁ", "QPC2_p1"),
            ("الْحَمْدُ", "Hafs"),
        ] {
            assert_eq!(letter_spacing(text, font, spacing), 0.);
        }
        for text in ["#\"!", "English", "123"] {
            assert_eq!(letter_spacing(text, "Georgia", spacing), spacing);
        }
    }
}

/// Les mots arabes et les glyphes QPC changent d’ordre au milieu d’une phrase latine.
#[test]
fn speech_bidi_levels_and_order() {
    let runs = ["Hello ", "ﺍ ", "\u{e00f}", " world"].map(|v| Run {
        text: v.into(),
        ..Run::default()
    });
    let (offsets, levels) = speech_levels(&runs, false, false);
    assert_eq!(
        BidiInfo::reorder_visual(&offsets.iter().map(|&i| levels[i]).collect::<Vec<_>>()),
        vec![0, 2, 1, 3]
    );
    let translated = ["L", "102:1 ", "Text", "M"].map(|v| Run {
        text: v.into(),
        font: (v.len() == 1).then(|| "QPC2BSML".into()),
        ..Run::default()
    });
    let (_, levels) = speech_levels(&translated, false, true);
    assert!(levels.iter().all(Level::is_ltr));
}
