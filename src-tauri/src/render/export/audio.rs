//! Mixage PCM selon les gains du lecteur et raccordement à l'encodeur.
use super::{Job, Output, Range, Temp};
use crate::render::{err, media, platform, time};
use std::io::{BufWriter, Read, Write};
use std::path::PathBuf;

const SAMPLE_RATE: u64 = 48_000;
const CHANNELS: usize = 2;

struct AudioSpan<'a> {
    clip: &'a media::Clip,
    start: u64,
    end: u64,
    offset: f64,
}

struct AudioDecoder<'a> {
    span: AudioSpan<'a>,
    input: Box<dyn Read>,
    pipe: platform::Pipe,
}
impl<'a> AudioDecoder<'a> {
    /// Ouvre uniquement la portion utilisée d'un clip et produit exactement ses échantillons.
    fn open(span: AudioSpan<'a>, _job: &Job) -> Result<Self, String> {
        #[cfg(target_os = "android")]
        let reader = |args| platform::Pipe::audio_reader(args, _job.cancel.clone());
        #[cfg(not(target_os = "android"))]
        let reader = platform::Pipe::reader;
        let (pipe, input) = reader(
            [
                "-v",
                "error",
                "-nostdin",
                "-ss",
                &format!("{:.8}", span.offset),
                "-threads",
                "1",
                "-i",
                &span.clip.path,
                "-map",
                "0:a:0",
                "-vn",
                "-filter_threads",
                "1",
                "-af",
                &format!(
                    "aresample={SAMPLE_RATE},apad,atrim=end_sample={}",
                    span.end - span.start
                ),
                "-ac",
                "2",
                "-ar",
                "48000",
                "-f",
                "f32le",
                "pipe:1",
            ]
            .map(String::from)
            .to_vec(),
        )?;
        Ok(Self {
            span,
            input: Box::new(input),
            pipe,
        })
    }
}

/// Convertit la grille temporelle du montage en une grille PCM à 48 kHz.
fn audio_sample(us: u64) -> u64 {
    ((u128::from(us) * u128::from(SAMPLE_RATE) + 500_000) / 1_000_000) as u64
}

/// Projette les intersections clip/plage sur l'horloge de sortie, en conservant les trous.
fn audio_spans<'a>(media: &'a media::ProjectMedia, ranges: &[Range]) -> Vec<AudioSpan<'a>> {
    let mut spans = Vec::new();
    let mut elapsed = 0;
    for range in ranges {
        let from = time::from_ms(range.start);
        let to = time::from_ms(range.end);
        for clip in &media.audios {
            let at = time::from_seconds(clip.start).max(from);
            let stop = time::from_seconds(clip.end).min(to);
            if at >= stop || clip.silent() {
                continue;
            }
            let start = audio_sample(elapsed + (at - from));
            let end = audio_sample(elapsed + (stop - from));
            if end > start {
                spans.push(AudioSpan {
                    clip,
                    start,
                    end,
                    offset: clip.offset + (time::seconds(at) - clip.start).max(0.),
                });
            }
        }
        elapsed += range.duration_us();
    }
    spans.sort_by_key(|span| span.start);
    spans
}

/// Prépare un seul flux PCM à encoder. Les décodeurs sont ouverts et libérés au fil du montage.
pub(super) fn mix(
    path: PathBuf,
    media: &media::ProjectMedia,
    ranges: &[Range],
    total_us: u64,
    job: &Job,
) -> Result<Option<Temp>, String> {
    let spans = audio_spans(media, ranges);
    if spans.is_empty() {
        return Ok(None);
    }
    // Le PCM stéréo occupe exactement huit octets par trame, silences compris.
    super::publication::check_space(&path, audio_sample(total_us) * CHANNELS as u64 * 4)?;
    let file = std::fs::File::create_new(&path).map_err(err)?;
    let temp = Temp(path);
    write_mix(file, spans, total_us, job)?;
    Ok(Some(temp))
}

/// Envoie les mêmes blocs PCM au fichier d’export ou directement au convertisseur.
fn write_mix(
    output: impl Write,
    spans: Vec<AudioSpan<'_>>,
    total_us: u64,
    job: &Job,
) -> Result<(), String> {
    let mut file = BufWriter::new(output);
    let mut pending = spans.into_iter().peekable();
    let mut active = Vec::new();
    const BLOCK: u64 = 4_096;
    let limit = if cfg!(target_os = "android") { 16 } else { 64 };
    let channels_per_block = BLOCK as usize * CHANNELS;
    let mut input = vec![0; channels_per_block * 4];
    let mut mix = vec![0f32; channels_per_block];
    let total = audio_sample(total_us);
    let mut start = 0;
    while start < total {
        job.pause.wait(&job.cancel)?;
        // Un bloc s'arrête aux changements d'ensemble actif, pour borner les décodeurs
        // au nombre réel de sources simultanées, même dans un projet à coupes rapprochées.
        while pending.peek().is_some_and(|span| span.start <= start) {
            if active.len() == limit {
                log::error!("Audio compositor: more than {limit} simultaneous sources");
                return Err("MULTITRACK_RESOURCE_LIMIT".into());
            }
            active.push(AudioDecoder::open(pending.next().unwrap(), job)?);
        }
        let next_end = active
            .iter()
            .map(|decoder| decoder.span.end)
            .min()
            .unwrap_or(total);
        let next_start = pending.peek().map_or(total, |span| span.start);
        let end = (start + BLOCK).min(next_start).min(next_end).min(total);
        let count = (end - start) as usize * CHANNELS;
        mix[..count].fill(0.);
        for decoder in &mut active {
            let bytes = &mut input[..count * 4];
            if let Err(e) = decoder.input.read_exact(bytes) {
                #[cfg(target_os = "android")]
                if e.kind() == std::io::ErrorKind::TimedOut {
                    // Le décodeur ne répond plus. Drop annule la session sans attendre le muxage.
                    return Err(err(e));
                }
                decoder.pipe.finish()?;
                return Err(format!(
                    "Audio compositor: {} · {e}",
                    decoder.span.clip.path
                ));
            }
            let span = &decoder.span;
            let local =
                span.offset - span.clip.offset + (start - span.start) as f64 / SAMPLE_RATE as f64;
            for (i, (frame, raw)) in mix[..count]
                .chunks_exact_mut(2)
                .zip(bytes.chunks_exact(8))
                .enumerate()
            {
                let gains = span.clip.gains(local + i as f64 / SAMPLE_RATE as f64);
                for (channel, sample) in raw.chunks_exact(4).enumerate() {
                    frame[channel] +=
                        f32::from_le_bytes(sample.try_into().unwrap()) * gains[channel];
                }
            }
        }
        let bytes = &mut input[..count * 4];
        for (raw, sample) in bytes.chunks_exact_mut(4).zip(&mix[..count]) {
            raw.copy_from_slice(&sample.to_le_bytes());
        }
        file.write_all(bytes).map_err(err)?;
        let mut i = 0;
        while i < active.len() {
            if active[i].span.end == end {
                let mut decoder = active.remove(i);
                decoder.pipe.finish()?;
            } else {
                i += 1;
            }
        }
        start = end;
        job.progress((start * 50 / total) as u32);
    }
    file.flush().map_err(err)
}

/// Mélange la plage de récitation sans créer de fichier PCM intermédiaire.
pub(super) fn recitation(
    output: impl Write,
    media: &media::ProjectMedia,
    range: Range,
    job: &Job,
) -> Result<(), String> {
    let duration = range.duration_us();
    let spans = audio_spans(media, &[range]);
    if spans.is_empty() {
        return Err("No audible clips".into());
    }
    write_mix(output, spans, duration, job)
}

/// Lie le fichier PCM final à la vidéo et conserve les fondus de promotion.
pub(super) fn append_args(
    args: &mut Vec<String>,
    source: Option<&Temp>,
    out: &Output,
    total: f64,
    lead: f64,
    extra: f64,
    transition: f64,
) -> Result<(), String> {
    let Some(source) = source else {
        args.extend(["-map", "0:v:0", "-an"].map(String::from));
        return Ok(());
    };
    args.extend(
        [
            "-f",
            "f32le",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-i",
            source.0.to_str().ok_or("UTF-8")?,
        ]
        .map(String::from),
    );
    let mut mix = format!("[1:a:0]apad,atrim=duration={total:.8}");
    if extra > 0. {
        if lead > 0. {
            mix += &format!(
                ",afade=t=in:d={transition:.6},adelay={}S:all=1",
                (lead * 48000.).round() as u64
            );
        } else {
            mix += &format!(
                ",afade=t=out:st={:.6}:d={transition:.6},apad=pad_dur={extra:.6}",
                total - transition
            );
        }
    }
    mix.push_str("[sound]");
    let codec = if out.path.ends_with(".webm") {
        "libopus"
    } else {
        "aac"
    };
    args.extend(
        [
            "-filter_complex",
            &mix,
            "-map",
            "0:v:0",
            "-map",
            "[sound]",
            "-c:a",
            codec,
            "-b:a",
            &format!("{}k", out.audio_kbps.unwrap_or(256).clamp(64, 320)),
            "-ar",
            "48000",
        ]
        .map(String::from),
    );
    Ok(())
}

/// Vérifie les positions des pistes qui se chevauchent après concaténation de plages.
#[cfg(test)]
#[test]
fn audio_spans_keep_offsets_across_discontinuous_ranges() {
    let source = |path, track, start, end, offset| {
        serde_json::json!({
            "path": path, "track": track, "start": start, "end": end, "offset": offset,
            "image": false, "repeat": false, "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0}
        })
    };
    let media: media::ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 8., "videos": [],
        "audios": [source("voix", 0, 0., 8., 1.), source("ambiance", 1, 4., 7., 2.)],
        "transition": "none", "transitionMs": 0.
    }))
    .unwrap();
    let spans = audio_spans(
        &media,
        &[
            Range {
                start: 1000.,
                end: 2000.,
            },
            Range {
                start: 3000.,
                end: 6000.,
            },
        ],
    );
    assert_eq!(spans.len(), 3);
    assert_eq!(
        (spans[0].start, spans[0].end, spans[0].offset),
        (0, 48_000, 2.)
    );
    assert_eq!(
        (spans[1].start, spans[1].end, spans[1].offset),
        (48_000, 192_000, 4.)
    );
    assert_eq!(
        (spans[2].start, spans[2].end, spans[2].offset),
        (96_000, 192_000, 2.)
    );
}

/// Mixes the genuine audio before and after each trimmed source edge.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Requires local FFmpeg"]
fn audio_crossfade_exports_both_source_handles() {
    use serde_json::{from_value, json};
    let dir = tempfile::tempdir().unwrap();
    let source = |name, edge, before, after| {
        let path = dir.path().join(name);
        let sample = format!(r"if(lt(t\,{edge})\,{before}\,{after})");
        let (mut pipe, _) = platform::Pipe::reader(
            [
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                &format!("aevalsrc={sample}|{sample}:s=48000:d=3"),
                "-c:a",
                "pcm_f32le",
                path.to_str().unwrap(),
            ]
            .map(String::from)
            .to_vec(),
        )
        .unwrap();
        pipe.finish().unwrap();
        path
    };
    let clip = |path, start, end, offset, edit_start, edit_end, incoming| {
        json!({
            "path": path, "start": start, "end": end, "offset": offset, "image": false,
            "repeat": false, "editStart": edit_start, "editEnd": edit_end,
            "audioTransitions": [{"startMs": 1500, "endMs": 2500, "effect": "cross-fade-0db",
                "curve": [1. / 3., 2. / 3.], "incoming": incoming}],
            "appearance": {"volume": 100, "balance": 0, "fadeIn": 0, "fadeOut": 0}
        })
    };
    let media = from_value(json!({
        "fps": 24, "duration": 4, "videos": [], "transition": "none", "transitionMs": 0,
        "audios": [
            clip(source("out.wav", 2.25, 0.2, 0.6), 0., 2.5, 0.25, 0., 2., false),
            clip(source("in.wav", 1., 0.4, 0.8), 1.5, 4., 0.5, 2., 4., true)
        ]
    }))
    .unwrap();
    let out: Output = from_value(json!({
        "path": "", "fps": 24, "ranges": [{"start": 1000, "end": 3000}],
        "codec": "h264", "profile": "balanced", "alpha": false, "overwrite": false
    }))
    .unwrap();
    let pcm = mix(
        dir.path().join("mix.f32le"),
        &media,
        &out.ranges,
        2_000_000,
        &Job::default(),
    )
    .unwrap()
    .unwrap();
    let samples = std::fs::read(&pcm.0).unwrap();
    for (frame, expected) in [(0, 0.2), (36_000, 0.25), (60_000, 0.75), (84_000, 0.8)] {
        let at = frame * 8;
        let sample = f32::from_le_bytes(samples[at..at + 4].try_into().unwrap());
        assert!((sample - expected).abs() < 0.0001, "{frame}: {sample}");
    }
}
