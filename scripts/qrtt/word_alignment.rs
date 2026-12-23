//! Alignement CTC contraint aux références fournies par l'éditeur.

use crate::{
    aligner::ctc_aligner,
    config, pipeline,
    transcriber::{self, Ctc},
    vad,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::io::{BufRead, Write};

const MAX_SECONDS: usize = 90;
const MAX_WORDS: usize = 160;
const LOOKAHEAD: f64 = 6.375;

pub struct Engine {
    ctc: Ctc,
    verses: Map<String, Value>,
}

#[derive(Deserialize)]
struct Request {
    audio: String,
    words: Vec<String>,
}

#[derive(Clone, Copy)]
struct Edge {
    from: usize,
    to: usize,
    token: usize,
    word: usize,
}

impl Engine {
    /// Charge les mêmes poids Zipformer et références Hafs que la segmentation complète.
    pub fn new(root: &str) -> Result<Self, String> {
        let ctc = Ctc::new(
            &format!("{root}/zip.onnx"),
            &format!("{root}/tokens.txt"),
            1,
            pipeline::ort_env()?,
        )?;
        let verses = serde_json::from_slice(
            &std::fs::read(format!("{root}/ordered_quran_phonemes.json"))
                .map_err(|error| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;
        Ok(Self { ctc, verses })
    }

    /// Aligne un WAV mono à 16 kHz sur la séquence exacte de références.
    pub fn run(&mut self, audio_path: &str, words: &[String]) -> Result<Value, String> {
        if words.is_empty() || words.len() > MAX_WORDS {
            return Err("QRTT words".into());
        }
        let audio = crate::audio::load_audio_file_with(audio_path, false, "miniaudio")?;
        if audio.len() < vad::SR / 10 || audio.len() > vad::SR * MAX_SECONDS {
            return Err("QRTT excerpt length".into());
        }
        let tokens = self.ctc.token_to_id();
        let mut inventory = Vec::new();
        for (text, id) in &tokens {
            if *id as usize != config::BLANK_ID && !text.is_empty() {
                inventory.push((text.as_str(), *id as usize));
            }
        }
        inventory.sort_unstable_by_key(|(_, id)| *id);

        let mut edges = Vec::new();
        let mut boundary = 0;
        let mut next = 1;
        for (word, location) in words.iter().enumerate() {
            let phonemes = self.phonemes(location)?;
            let end = next;
            next += 1;
            // Une frontière de mot reste observable même lorsque le BPE offre plusieurs découpages.
            add_word(
                &mut edges, &mut next, &inventory, phonemes, word, boundary, end,
            );
            if word == words.len() - 1 {
                // En fin de passage, les désinences peuvent être omises à l'arrêt.
                let paused = phonemes.trim_end_matches(['َ', 'ِ', 'ُ', 'ً', 'ٍ', 'ٌ', 'ڇ', 'ں', '۾']);
                if !paused.is_empty() && paused != phonemes {
                    add_word(
                        &mut edges, &mut next, &inventory, paused, word, boundary, end,
                    );
                }
            }
            boundary = end;
        }

        let acoustic = self.ctc.transcribe(&transcriber::compute(&audio), true)?;
        let duration = audio.len() as f64 / vad::SR as f64;
        let frames = if acoustic.vocab > config::BLANK_ID {
            (acoustic.logprobs.len() / acoustic.vocab)
                .min((duration / config::FRAME_STEP + LOOKAHEAD).ceil() as usize + 1)
        } else {
            0
        };
        let path = trellis(
            &acoustic.logprobs,
            acoustic.vocab,
            frames,
            next,
            &edges,
            boundary,
        )
        .ok_or("QRTT incomplete alignment")?;
        let mut ids = Vec::new();
        let mut names = Vec::new();
        let mut starts = Vec::new();
        let mut ends = Vec::new();
        let mut peaks = Vec::new();
        let mut confidence = Vec::new();
        let mut posteriors = Vec::new();
        let mut indices = Vec::new();
        let names_by_id: std::collections::HashMap<_, _> =
            inventory.into_iter().map(|(name, id)| (id, name)).collect();
        let logprobs = &acoustic.logprobs[..frames * acoustic.vocab];
        for (state, start, end) in path {
            let Edge { token, word, .. } = edges[state];
            let vocab = acoustic.vocab;
            let peak = (start..end)
                .max_by(|a, b| logprobs[a * vocab + token].total_cmp(&logprobs[b * vocab + token]))
                .ok_or("QRTT empty token")?;
            let row = &logprobs[peak * vocab..(peak + 1) * vocab];
            let target = row[token];
            let competitor = row
                .iter()
                .enumerate()
                .filter(|(index, _)| *index != token)
                .map(|(_, score)| *score)
                .fold(f32::NEG_INFINITY, f32::max);
            confidence.push((target - competitor).max(0.1));
            let max = target.max(competitor);
            let sum: f32 = row.iter().map(|value| (value - max).exp()).sum();
            posteriors.push((target - max).exp() / sum);
            ids.push(token as i32);
            names.push(names_by_id[&token].to_string());
            starts.push(start as i32);
            ends.push(end as i32);
            peaks.push(peak as i32);
            indices.push(word);
        }
        let refined = ctc_aligner::run_pipeline(
            &starts,
            &ends,
            &peaks,
            &confidence,
            &names,
            &audio,
            &[],
            frames,
            logprobs,
            acoustic.vocab,
            &ids,
            &tokens,
            config::BLANK_ID as i32,
            LOOKAHEAD,
            config::FRAME_STEP,
            duration,
        );
        let mut timings = Vec::with_capacity(words.len());
        let mut previous_end = 0.0f64;
        for (word, location) in words.iter().enumerate() {
            let first = indices.partition_point(|index| *index < word);
            let last = indices.partition_point(|index| *index <= word);
            let scores = &posteriors[first..last];
            let score = scores.iter().sum::<f32>() / scores.len() as f32;
            let strong = scores.iter().filter(|score| **score >= 0.10).count();
            if scores.is_empty() || !score.is_finite() || score < 0.20 || strong * 2 < scores.len()
            {
                return Err("QRTT uncertain alignment".into());
            }
            let start = refined.tokens[first]["start"]
                .as_f64()
                .ok_or("QRTT start")?
                .max(previous_end);
            let end = refined.tokens[last - 1]["end"].as_f64().ok_or("QRTT end")?;
            if end <= start {
                return Err("QRTT incomplete alignment".into());
            }
            previous_end = end;
            timings
                .push(json!({ "location": location, "start": start, "end": end, "score": score }));
        }
        Ok(json!({ "words": timings }))
    }

    /// Cherche les phonèmes d’un mot, sans choisir un autre verset.
    fn phonemes(&self, location: &str) -> Result<&str, String> {
        let (verse, word) = location.rsplit_once(':').ok_or("QRTT reference")?;
        let index = word
            .parse::<usize>()
            .ok()
            .and_then(|i| i.checked_sub(1))
            .ok_or("QRTT reference")?;
        self.verses
            .get(verse)
            .and_then(|value| value["aya_phonemes_list"].get(index))
            .and_then(Value::as_str)
            .filter(|text| !text.is_empty())
            .ok_or_else(|| format!("QRTT unknown word: {location}"))
    }
}

/// Insère toutes les tokenisations possibles de cette prononciation sans traverser sa frontière.
fn add_word(
    edges: &mut Vec<Edge>,
    next: &mut usize,
    inventory: &[(&str, usize)],
    text: &str,
    word: usize,
    first: usize,
    last: usize,
) {
    let offsets: Vec<_> = text
        .char_indices()
        .map(|(offset, _)| offset)
        .chain(std::iter::once(text.len()))
        .collect();
    let mut nodes = vec![first];
    for _ in 1..offsets.len() - 1 {
        nodes.push(*next);
        *next += 1;
    }
    nodes.push(last);
    for (from, &offset) in offsets.iter().take(offsets.len() - 1).enumerate() {
        for &(name, token) in inventory {
            if text[offset..].starts_with(name) {
                let to = offsets.binary_search(&(offset + name.len())).unwrap();
                edges.push(Edge {
                    from: nodes[from],
                    to: nodes[to],
                    token,
                    word,
                });
            }
        }
    }
}

/// Calcule le meilleur chemin CTC en autorisant le blanc à chaque nœud du graphe.
fn trellis(
    logits: &[f32],
    vocab: usize,
    frames: usize,
    nodes: usize,
    edges: &[Edge],
    last: usize,
) -> Option<Vec<(usize, usize, usize)>> {
    if frames == 0 || edges.iter().any(|edge| edge.token >= vocab) {
        return None;
    }
    let states = nodes + edges.len();
    if states > u16::MAX as usize || states.checked_mul(frames)? > 8_000_000 {
        return None;
    }
    let mut previous = vec![f32::NEG_INFINITY; states];
    previous[0] = 0.0;
    let mut current = previous.clone();
    let mut trace = vec![0u16; states * frames];
    let mut incoming = vec![Vec::new(); nodes];
    for (index, edge) in edges.iter().enumerate() {
        incoming[edge.to].push(index + nodes);
    }
    for (frame, row) in logits.chunks_exact(vocab).take(frames).enumerate() {
        let back = &mut trace[frame * states..(frame + 1) * states];
        for (node, parents) in incoming.iter().enumerate() {
            let mut best = node;
            for &parent in parents {
                if previous[parent] > previous[best] {
                    best = parent;
                }
            }
            back[node] = best as u16;
            current[node] = previous[best] + row[config::BLANK_ID];
        }
        for (index, edge) in edges.iter().enumerate() {
            let state = index + nodes;
            let mut best = if previous[edge.from] > previous[state] {
                edge.from
            } else {
                state
            };
            for &parent in &incoming[edge.from] {
                if edges[parent - nodes].token != edge.token && previous[parent] > previous[best] {
                    best = parent;
                }
            }
            back[state] = best as u16;
            current[state] = previous[best] + row[edge.token];
        }
        std::mem::swap(&mut previous, &mut current);
    }
    let mut state = std::iter::once(last)
        .chain(incoming[last].iter().copied())
        .max_by(|a, b| previous[*a].total_cmp(&previous[*b]))?;
    if !previous[state].is_finite() {
        return None;
    }
    let mut runs: Vec<(usize, usize, usize)> = Vec::new();
    for frame in (0..frames).rev() {
        if state >= nodes {
            let edge = state - nodes;
            if let Some(run) = runs
                .last_mut()
                .filter(|run| run.0 == edge && run.1 == frame + 1)
            {
                run.1 = frame;
            } else {
                runs.push((edge, frame, frame + 1));
            }
        }
        state = trace[frame * states + state] as usize;
    }
    runs.reverse();
    Some(runs)
}

/// Lit une requête par ligne et conserve la session ONNX entre les passages.
pub fn worker(root: &str) -> Result<(), String> {
    let mut engine = Engine::new(root)?;
    let mut out = std::io::stdout().lock();
    let (sender, commands) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            if sender.send(line).is_err() {
                break;
            }
        }
    });
    while let Ok(line) = commands.recv_timeout(std::time::Duration::from_secs(90)) {
        let response = line
            .map_err(|error| error.to_string())
            .and_then(|line| {
                serde_json::from_str::<Request>(&line).map_err(|error| error.to_string())
            })
            .and_then(|request| engine.run(&request.audio, &request.words))
            .unwrap_or_else(|error| json!({"error": error}));
        writeln!(out, "{response}")
            .and_then(|_| out.flush())
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}
