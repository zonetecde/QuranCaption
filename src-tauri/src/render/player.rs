use super::*;
use std::collections::VecDeque;
use media::{Layers, ProjectMedia};

/// Réduit rapidement la charge, puis attend une marge durable avant de remonter d'un palier.
#[cfg(any(test, target_os = "android"))]
#[derive(Default)]
struct PreviewLoad {
    level: u8,
    slow: u8,
    fast: u8,
}

#[cfg(any(test, target_os = "android"))]
impl PreviewLoad {
    /// Compte seulement les trames présentées, y compris le temps passé à attendre le décodeur.
    fn observe(&mut self, elapsed: f64, budget: f64, pressure: u8) {
        self.slow = if elapsed > budget { self.slow + 1 } else { 0 };
        self.fast = if pressure < self.level && elapsed < budget * 0.6 {
            self.fast + 1
        } else {
            0
        };
        if self.slow >= 5 {
            self.level = (self.level + 1).min(2);
            self.slow = 0;
        } else if self.fast >= 90 {
            self.level -= 1;
            self.fast = 0;
        }
    }

    /// Une alerte mémoire s'applique immédiatement, même avant la première image.
    fn limits(&mut self, pressure: u8, fps: u32, percent: u32) -> (u32, u8) {
        if pressure > self.level {
            self.level = pressure.min(2);
            self.fast = 0;
        }
        let (cap, scale) = match self.level {
            0 => return (fps, percent.clamp(25, 100) as u8),
            1 => (24, 75),
            _ => (15, 50),
        };
        let fps = if fps == 0 { cap } else { fps.min(cap) };
        (fps, (percent.min(100) * scale / 100).max(25) as u8)
    }
}

/// Vérifie les seuils de baisse, le retour progressif et le respect du plafond local.
#[cfg(test)]
#[test]
fn preview_load_recovers_gradually() {
    let mut load = PreviewLoad::default();
    for _ in 0..4 {
        load.observe(0.05, 0.033, 0);
    }
    assert_eq!(load.limits(0, 0, 100), (0, 100));
    assert_eq!(load.limits(0, 0, 25), (0, 25));
    load.observe(0.05, 0.033, 0);
    assert_eq!(load.limits(0, 0, 100), (24, 75));
    assert_eq!(load.limits(2, 0, 100), (15, 50));
    for _ in 0..180 {
        load.observe(0.01, 0.066, 2);
    }
    assert_eq!(load.limits(0, 12, 60), (12, 30));
    for _ in 0..89 {
        load.observe(0.01, 0.066, 0);
    }
    assert_eq!(load.limits(0, 0, 100), (15, 50));
    load.observe(0.01, 0.066, 0);
    assert_eq!(load.limits(0, 0, 100), (24, 75));
    for _ in 0..90 {
        load.observe(0.01, 0.042, 0);
    }
    assert_eq!(load.limits(0, 29, 90), (29, 90));
}

/// Consomme les coupes atteintes avant de présenter la prochaine image de lecture.
fn skip_cuts(mut now: f64, cuts: &mut VecDeque<[f64; 2]>) -> f64 {
    while let Some(&[start, end]) = cuts.front() {
        if now < start {
            break;
        }
        cuts.pop_front();
        now = now.max(end);
    }
    now
}

/// Les coupes successives ne doivent ni arrêter la lecture ni ramener le curseur en arrière.
#[cfg(test)]
#[test]
fn preview_skips_cuts_in_order() {
    let mut cuts = VecDeque::from([[2., 4.], [4., 5.], [6., 7.]]);
    assert_eq!(skip_cuts(1.9, &mut cuts), 1.9);
    assert_eq!(skip_cuts(2., &mut cuts), 5.);
    assert_eq!(skip_cuts(5.5, &mut cuts), 5.5);
    assert_eq!(skip_cuts(7.1, &mut cuts), 7.1);
    assert!(cuts.is_empty());
}

/// Horloge de lecture, indépendante des notifications de l'éditeur.
#[derive(Default)]
struct Playback {
    layers: Layers,
    audio: Vec<(usize, platform::Audio)>,
    mixer: platform::AudioMixer,
    #[cfg(desktop)]
    audio_stalls: u8,
    #[cfg(target_os = "android")]
    last_audio_check: Option<Instant>,
    frame: Option<u64>,
    pending_sample: Option<u64>,
    base: f64,
    started: Option<Instant>,
}
impl Playback {
    /// L'audio réellement consommé est prioritaire, y compris au démarrage différé de Media3.
    fn time(&mut self, media: &ProjectMedia, speed: f64) -> f64 {
        let Some(start) = self.started else {
            return self.base;
        };
        let system_time = self.base + start.elapsed().as_secs_f64() * speed;
        let time = self
            .audio
            .first()
            .and_then(|(id, sound)| {
                let clip = &media.audios[*id];
                // Après une veille, le temps système peut avoir dépassé la fin du clip.
                // Sur ordinateur, le flux PCM est prolongé par apad jusqu'à la coupe.
                if cfg!(target_os = "android") && system_time >= clip.end {
                    return None;
                }
                // Un flux audio écourté ne doit pas interrompre le reste de la timeline.
                sound.time().ok().map(|position| {
                    (position + clip.start - clip.offset).clamp(self.base, clip.end)
                })
            })
            .unwrap_or(system_time);
        if time > self.base {
            self.base = time;
            self.started = Some(Instant::now());
            #[cfg(desktop)]
            {
                self.audio_stalls = 0;
            }
            return time;
        }
        #[cfg(desktop)]
        if !self.audio.is_empty() && start.elapsed() >= Duration::from_secs(2) {
            // Une sortie invalidée peut garder une position valide mais figée. Recréer
            // aussi le mixeur partagé, sans faire avancer la vidéo pendant la reprise.
            log::warn!("preview audio stalled at {time:.3}s");
            self.audio.clear();
            self.mixer = platform::AudioMixer::default();
            self.started = None;
            self.audio_stalls += 1;
        }
        time
    }

    /// Ne conserve que les pistes audibles à cette position, y compris lors des chevauchements.
    fn sync_audio(&mut self, media: &ProjectMedia, time: f64, speed: f64) -> Result<(), String> {
        #[cfg(desktop)]
        if self.audio_stalls > 1 {
            return Err("audio output: playback stalled after reopening".into());
        }
        self.audio.retain(|(id, _)| media.audios[*id].active(time));
        let running = self.audio.len();
        for (i, c) in media.active_audio(time) {
            if c.silent() || self.audio.iter().any(|(id, _)| *id == i) {
                continue;
            }
            let sound = platform::Audio::new(&mut self.mixer, c, time, speed)?;
            sound.set_gains(c.gains(time - c.start))?;
            self.audio.push((i, sound));
        }
        for (i, sound) in &self.audio[..running] {
            let clip = &media.audios[*i];
            sound.set_gains(clip.gains(time - clip.start))?;
        }
        // Une reprise Android relance aussi les sessions conservées à la pause.
        let resume = cfg!(target_os = "android") && self.started.is_none();
        for (_, sound) in &self.audio[if resume { 0 } else { running }..] {
            sound.play(true)?;
        }
        if running == 0 && !self.audio.is_empty() {
            self.base = time;
            self.started = Some(Instant::now());
        }
        #[cfg(target_os = "android")]
        if self
            .last_audio_check
            .is_none_or(|last| last.elapsed() >= Duration::from_millis(250))
        {
            for (id, sound) in self.audio.iter().skip(1) {
                let clip = &media.audios[*id];
                sound.correct_position(clip.offset + time - clip.start)?;
            }
            self.last_audio_check = Some(Instant::now());
        }
        Ok(())
    }

    /// Garde les textures et laisse chaque décodeur décider si le saut nécessite une réouverture.
    fn seek(&mut self, t: f64) {
        self.audio.clear();
        #[cfg(desktop)]
        {
            self.audio_stalls = 0;
        }
        self.layers.seek = true;
        self.pending_sample = None;
        self.frame = None;
        self.base = t;
        self.started = None;
    }
}
/// Présente la composition du projet et coalesce les changements de surface ou de styles.
pub fn run(
    window: Window,
    mut view: View,
    renderer: gpu::Renderer,
    rx: mpsc::Receiver<Request>,
    status: &Shared,
) -> Result<(), String> {
    let opened = Instant::now();
    let diagnostics = super::diagnostics::Capture::start("preview", view.size, 0);
    #[cfg(desktop)]
    let mut gpu = gpu::Gpu::with_renderer(Some(window), &view, renderer)?;
    #[cfg(target_os = "android")]
    let mut gpu = platform::display(window, &view, renderer)?;
    #[cfg(target_os = "android")]
    let surface = platform::PreviewGuard(gpu.target.clone());
    gpu.diagnostics = diagnostics;
    status.lock().unwrap().software = gpu.software;
    log::info!("preview ready: {} in {:?}", gpu.name, opened.elapsed());
    #[cfg(target_os = "macos")]
    let mut trace_first_frame = true;
    let mut preparing = None;
    let mut pending_scrub = None;
    let mut quality = 0;
    #[cfg(target_os = "android")]
    let (profile, basic) = (compatibility(), gpu.basic_preview);
    #[cfg(target_os = "android")]
    let mut load = PreviewLoad::default();
    #[cfg(target_os = "android")]
    let mut last_rate = None;
    #[cfg(target_os = "android")]
    let mut waiting = None;
    #[cfg(target_os = "android")]
    let mut previous_pressure = 0;
    #[cfg(desktop)]
    let mut slow = 0u8;
    let mut wake_ms = 5;
    let mut sources = None;
    let mut p = Playback::default();
    let mut dirty = false;
    let mut revision = 0;
    let mut view_revision = 0;
    let mut playing = false;
    #[cfg(target_os = "linux")]
    let mut slow_frames = 0u8;
    let mut speed = 1.;
    let mut playback_duration = 0.;
    let mut audition_end: Option<f64> = None;
    let mut audition_skips = VecDeque::new();
    loop {
        let hovering = gpu.atlas.hover.is_some() || p.layers.screen.iter().any(|e| e.preview);
        #[cfg(target_os = "android")]
        let hovering = hovering && gpu.target.lock().unwrap().is_some();
        let was_playing = playing;
        let mut restyle = false;
        let mut scrub_done = pending_scrub.take();
        match rx.recv_timeout(Duration::from_millis(if dirty {
            4
        } else if playing {
            wake_ms
        } else if hovering {
            33
        } else {
            250
        })) {
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                #[cfg(target_os = "android")]
                drop(surface);
                gpu.recycle(renderer);
                return Ok(());
            }
            Err(mpsc::RecvTimeoutError::Timeout) if !playing && !dirty && !hovering => {
                #[cfg(desktop)]
                continue;
                #[cfg(target_os = "android")]
                {
                    let pressure = memory_pressure();
                    if pressure > 0 && gpu.target.lock().unwrap().is_none() {
                        p.layers = Layers::default();
                        p.frame = None;
                        gpu.release_effects();
                        continue;
                    }
                    if pressure == previous_pressure {
                        continue;
                    }
                    dirty = true;
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Ok(r) => {
                if let Some(received) = r.received {
                    // Keep only the newest pointer position in the WebView while decoding.
                    if r.scrub {
                        scrub_done = Some((received, Instant::now()));
                    } else {
                        let _ = received.try_send(());
                    }
                }
                if let Some(percent) = r.quality {
                    if quality != percent {
                        quality = percent;
                        #[cfg(desktop)]
                        {
                            slow = 0;
                        }
                        gpu.preview_scale = 1.;
                        dirty = true;
                    }
                }
                if let Some(v) = r.view {
                    if v.size != view.size {
                        gpu.resize(v.size)?;
                    }
                    #[cfg(target_os = "android")]
                    platform::bind(&gpu, v.size)?;
                    gpu.backdrop = r.backdrop;
                    view = v;
                    view_revision = r.view_revision.unwrap_or_default();
                    dirty = true;
                }
                let load = r.media.is_some();
                let id = r.revision.unwrap_or_default();
                if load {
                    let mut state = status.lock().unwrap();
                    state.error.clear();
                    state.preparing = Some((id, "captions"));
                }
                if let Some(captions) = r.captions {
                    restyle = true;
                    match gpu.atlas.prepare(captions) {
                        Ok(atlas) => {
                            gpu.captions(Arc::new(atlas));
                            dirty = true;
                        }
                        Err(e) => {
                            log::error!("captions: {e}");
                            let mut state = status.lock().unwrap();
                            state.preparing = None;
                            state.error = e;
                            preparing = None;
                            continue;
                        }
                    }
                }
                if let Some(mut media) = r.media {
                    log::info!(
                        "load: {:.2}s, video={}, audio={}",
                        media.duration,
                        media.videos.len(),
                        media.audios.len()
                    );
                    preparing = Some(id);
                    status.lock().unwrap().preparing = Some((id, "media"));
                    p.layers = Layers::default();
                    // Les fondus gardent la durée du contenu, même si le curseur peut la dépasser.
                    playback_duration = media.playback_duration.unwrap_or(media.duration);
                    p.seek(r.time.unwrap_or(0.).clamp(0., playback_duration));
                    if let Err(e) = media.resolve(true) {
                        playing = false;
                        sources = None;
                        let mut st = status.lock().unwrap();
                        st.error = e;
                        st.playing = false;
                        st.preparing = None;
                        preparing = None;
                        continue;
                    }
                    status.lock().unwrap().duration = playback_duration;
                    sources = Some(media);
                    dirty = true;
                }
                if let (Some(media), Some(composition)) = (&mut sources, r.composition) {
                    media.set_composition(composition);
                    #[cfg(desktop)]
                    for (id, sound) in &p.audio {
                        sound.restyle(&media.audios[*id]);
                    }
                    restyle = true;
                    dirty = true;
                }
                if let Some(id) = r.revision {
                    revision = id;
                }
                if let Some(next) = r.speed {
                    if let Some(media) = &sources {
                        let t = p.time(media, speed);
                        p.audio.clear();
                        p.base = t;
                        p.started = p.started.map(|_| Instant::now());
                    }
                    speed = next.clamp(0.1, 5.);
                }
                if let Some(media) = &sources {
                    match r.action.as_str() {
                        "seek" | "pause-at" => {
                            // Le geste vise l'image présentée, même si la lecture a avancé depuis l'appui.
                            if r.action == "pause-at" {
                                playing = false;
                                audition_end = None;
                            }
                            let target = r.time.unwrap_or(0.).clamp(0., playback_duration);
                            p.seek(target);
                            dirty = true;
                        }
                        "pause-audition" if audition_end.take().is_some() => {
                            let time = p.time(media, speed);
                            p.seek(time);
                            playing = false;
                            dirty = true;
                        }
                        "play" => {
                            audition_end = None;
                            p.seek(r.time.unwrap_or(p.base).clamp(0., playback_duration));
                            playing = true;
                        }
                        "toggle" => {
                            if playing {
                                p.base = p.time(media, speed);
                                p.started = None;
                                #[cfg(desktop)]
                                p.audio.clear();
                                // Un saut ou un changement de source libère toujours ces sessions.
                                #[cfg(target_os = "android")]
                                for (_, sound) in &p.audio {
                                    sound.play(false)?;
                                }
                            } else if p.base >= playback_duration - 0.001 {
                                p.seek(0.)
                            }
                            playing = !playing;
                            log::info!("playback active={playing} at {:.3}s", p.base);
                        }
                        _ => {}
                    }
                    if matches!(r.action.as_str(), "load" | "seek") {
                        if let Some(end) = r
                            .audition_end
                            .map(|end| end.min(playback_duration))
                            .filter(|end| *end > p.base)
                        {
                            audition_end = Some(end);
                            audition_skips = r.audition_skips;
                            playing = true;
                        } else if audition_end.take().is_some() {
                            playing = false;
                        }
                    }
                }
            }
        }
        let Some(media) = &sources else {
            dirty = false;
            continue;
        };
        let end = audition_end.unwrap_or(playback_duration);
        let mut now = p.time(media, speed).min(end);
        if playing && audition_end.is_some() && !audition_skips.is_empty() {
            let target = skip_cuts(now, &mut audition_skips).min(end);
            if target > now {
                p.seek(target);
                now = target;
                dirty = true;
            }
        }
        #[cfg(target_os = "android")]
        if gpu.target.lock().unwrap().is_none() {
            // Le prochain message de géométrie redessinera la scène sans rouvrir les médias.
            if was_playing || playing {
                gpu.preview_scale = 1.;
                p.seek(now);
                playing = false;
                audition_end = None;
                let mut s = status.lock().unwrap();
                s.playing = false;
                s.time = now;
            }
            dirty = false;
            if let Some((done, _)) = scrub_done {
                let _ = done.try_send(());
            }
            continue;
        }
        let sampled = Instant::now();
        if now >= end {
            audition_end = None;
            playing = false;
            p.audio.clear();
            p.started = None;
            p.base = end;
        }
        #[cfg(target_os = "linux")]
        if was_playing && !playing {
            // Restaurer la définition de pause même si le numéro de trame reste identique.
            dirty |= gpu.software || slow_frames >= 3;
            slow_frames = 0;
        }
        if was_playing && !playing {
            #[cfg(desktop)]
            {
                p.audio_stalls = 0;
            }
            // La pause peut traverser une borne du décor à l'intérieur d'une même image.
            p.pending_sample = None;
            p.frame = None;
            dirty |= gpu.software;
            gpu.preview_scale = 1.;
            #[cfg(desktop)]
            {
                slow = 0;
            }
        }
        #[cfg(desktop)]
        let rate = media.rate;
        #[cfg(desktop)]
        if dirty && p.layers.resize_video(&view, quality, 100, false) {
            p.frame = None;
        }
        #[cfg(target_os = "android")]
        let pressure = memory_pressure();
        #[cfg(target_os = "android")]
        let rate = {
            previous_pressure = pressure;
            let percent = profile.preview_percent.min(match quality {
                0 if gpu.software => 50,
                0 => 100,
                value => u32::from(value),
            });
            let (fps, scale) = load.limits(pressure, profile.preview_fps, percent);
            let scale = if playing || pressure > 0 { scale } else { 100 };
            let rate = if playing {
                media.rate.capped(fps)
            } else {
                media.rate
            };
            let changed = last_rate.replace(rate) != Some(rate);
            let reduced = basic || pressure >= 2 || playing && gpu.basic_preview && load.level == 2;
            if reduced != gpu.basic_preview {
                gpu.basic_preview = reduced;
                if reduced {
                    gpu.release_effects();
                }
                dirty = true;
            }
            gpu.preview_scale = f32::from(scale) / 100.;
            if p.layers.resize_video(&view, quality, scale, changed) || changed {
                p.frame = None;
                p.pending_sample = None;
                waiting = None;
                dirty = true;
            }
            rate
        };
        let us =
            time::from_seconds(now).min(time::from_seconds(playback_duration).saturating_sub(1));
        // Une ouverture de flux lente ne doit pas repousser indéfiniment l'image demandée.
        let sample_us = p.pending_sample.unwrap_or_else(|| {
            if playing {
                rate.time_us(rate.frame(us))
            } else {
                us
            }
        });
        super::FRAME_MS.set(Some(sample_us / 1000));
        let frame = rate.frame(sample_us);
        let sample = time::seconds(sample_us);
        let mut presented = None;
        let result = (|| -> Result<(), String> {
            if p.frame != Some(frame) || restyle || p.pending_sample.is_some() {
                dirty = true;
                if !p.layers.upload(&gpu, media, sample, frame, rate)? {
                    #[cfg(target_os = "android")]
                    waiting.get_or_insert(sampled);
                    p.pending_sample = Some(sample_us);
                    if playing && p.started.is_some() {
                        p.sync_audio(media, now, speed)?;
                    }
                    return Ok(());
                }
                p.pending_sample = None;
                p.frame = Some(frame);
                if let Some(id) = preparing.take() {
                    status.lock().unwrap().preparing = Some((id, "frame"));
                }
            }
            if dirty || hovering && !playing {
                if let Some(capture) = gpu.diagnostics.as_mut() {
                    capture.timing(rate, (1000. * sample / playback_duration.max(0.001)) as u32);
                }
                #[cfg(desktop)]
                if playing && quality != 0 {
                    gpu.preview_scale = quality.clamp(33, 100) as f32 / 100.;
                } else if playing && gpu.software && !cfg!(target_os = "linux") {
                    gpu.preview_scale = 0.5;
                }
                #[cfg(desktop)]
                let started = Instant::now();
                #[cfg(target_os = "linux")]
                let reduced = playing && (gpu.software || slow_frames >= 3);
                presented = gpu.present(
                    &view,
                    &p.layers,
                    sample_us as f64 / 1000.,
                    #[cfg(target_os = "linux")]
                    reduced,
                    #[cfg(target_os = "macos")]
                    std::mem::take(&mut trace_first_frame),
                )?;
                // Trois dépassements consécutifs évitent de réagir à la seule initialisation.
                // Garder ensuite la définition réduite jusqu'à la pause évite les oscillations.
                #[cfg(target_os = "linux")]
                if playing && !gpu.software && slow_frames < 3 {
                    let elapsed = started.elapsed().as_secs_f64() * speed;
                    if elapsed > time::seconds(media.rate.time_us(1)) {
                        slow_frames += 1;
                    } else {
                        slow_frames = 0;
                    }
                }
                dirty = presented.is_none();
                #[cfg(target_os = "android")]
                if !dirty {
                    let elapsed = waiting.take().unwrap_or(sampled).elapsed().as_secs_f64();
                    if playing && p.started.is_some() && !restyle {
                        load.observe(elapsed, time::seconds(rate.time_us(1)) / speed, pressure);
                    }
                }
                // Mesurer uniquement le dessin en régime établi, hors initialisation et décodage.
                #[cfg(desktop)]
                if playing
                    && quality == 0
                    && p.started.is_some()
                    && !dirty
                    && !cfg!(target_os = "linux")
                {
                    let budget = time::seconds(media.rate.time_us(1)) / speed;
                    if started.elapsed().as_secs_f64() > budget {
                        slow += 1;
                        if slow == 5 {
                            gpu.preview_scale = (gpu.preview_scale * 0.75).max(0.5);
                            slow = 0;
                        }
                    } else {
                        slow = slow.saturating_sub(1);
                    }
                }
            }
            if playing {
                p.sync_audio(media, now, speed)?;
                p.started.get_or_insert_with(Instant::now);
                // Dormir jusqu'à l'approche de l'image suivante. Toute commande réveille le lecteur.
                let remaining = rate.time_us(frame + 1).saturating_sub(us);
                wake_ms = ((remaining as f64 / speed / 1000.) as u64)
                    .saturating_sub(sampled.elapsed().as_millis() as u64 + 2)
                    .clamp(1, 25);
            }
            Ok(())
        })();
        let mut s = status.lock().unwrap();
        if let Some(geometry) = presented {
            // Le décodage du premier plan après un saut ne doit pas consommer le fondu d'entrée.
            if let Some(clock) = &gpu.atlas.hover {
                clock.get_or_init(Instant::now);
            }
            if s.presentation == 0 {
                log::info!(
                    "first frame presented at {now:.3}s after {:?}",
                    opened.elapsed()
                );
            }
            #[cfg(target_os = "linux")]
            {
                std::mem::swap(&mut s.frame, &mut gpu.frame);
            }
            s.publish(revision, view_revision, sample_us, geometry);
        }
        if let Err(e) = result {
            if gpu::recoverable(&e) {
                return Err(e);
            }
            log::error!("playback at {now:.3}s: {e}");
            s.error = e;
            s.preparing = None;
            preparing = None;
            gpu.preview_scale = 1.;
            #[cfg(desktop)]
            {
                slow = 0;
            }
            playing = false;
            dirty = false;
            p.layers = Layers::default();
            p.seek(now);
        } else {
            s.error.clear();
        }
        s.playing = playing;
        s.time = now;
        // Laisser le décodeur présenter une image avant le prochain saut.
        // Borner l’attente pour qu’un fichier lent ne bloque pas les commandes de la WebView.
        if let Some((done, since)) = scrub_done {
            if p.pending_sample.is_some() && since.elapsed() < Duration::from_millis(140) {
                pending_scrub = Some((done, since));
            } else {
                let _ = done.try_send(());
            }
        }
    }
}

/// La pause et les plages sans audio ne doivent jamais déclencher une réouverture.
#[cfg(all(test, desktop))]
#[test]
fn preview_clock_without_audio() {
    let media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps":30,"duration":60,"videos":[],"audios":[]
    }))
    .unwrap();
    let mut p = Playback::default();
    p.seek(3.);
    assert_eq!(p.time(&media, 1.), 3.);
    p.started = Some(Instant::now() - Duration::from_secs(3));
    assert!((9.0..9.5).contains(&p.time(&media, 2.)));
    assert_eq!(p.audio_stalls, 0);
    p.seek(5.);
    assert_eq!(p.time(&media, 1.), 5.);
}

/// Simule une sortie qui ne consomme plus les échantillons après la veille.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg et une sortie audio"]
fn stalled_preview_resumes_at_cursor() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("silence.wav");
    let (mut encoder, _) = platform::Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo:d=15",
            path.to_str().unwrap(),
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    encoder.finish().unwrap();
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps":30,"duration":12,"videos":[],"audios":[{
            "id":1,"path":path,"start":1,"end":12,"offset":2,"image":false,"repeat":false,
            "appearance":{"volume":100,"balance":0,"fadeIn":0,"fadeOut":0}
        }]
    }))
    .unwrap();
    media.resolve(true).unwrap();
    let mut p = Playback::default();
    p.seek(3.);
    p.sync_audio(&media, 3., 1.).unwrap();
    p.audio[0].1.play(false).unwrap();
    thread::sleep(Duration::from_millis(100));
    let frozen = p.time(&media, 1.);
    assert_eq!(p.audio_stalls, 0);
    p.started = Some(Instant::now() - Duration::from_secs(60));
    let now = p.time(&media, 1.);
    assert_eq!(now, frozen);
    assert_eq!(p.audio_stalls, 1);
    assert!(p.audio.is_empty());
    p.sync_audio(&media, now, 1.).unwrap();
    for _ in 0..50 {
        thread::sleep(Duration::from_millis(40));
        let resumed = p.time(&media, 1.);
        if resumed > frozen + 0.05 {
            assert!(resumed < frozen + 1.);
            break;
        }
    }
    assert!(p.base > frozen + 0.05, "Horloge audio figée à {frozen}s");
    assert_eq!(p.audio_stalls, 0);

    // Une deuxième panne sans aucune progression doit rendre la main à l'éditeur.
    p.audio[0].1.play(false).unwrap();
    thread::sleep(Duration::from_millis(100));
    p.time(&media, 1.);
    p.audio_stalls = 1;
    p.started = Some(Instant::now() - Duration::from_secs(3));
    let now = p.time(&media, 1.);
    assert!(p.sync_audio(&media, now, 1.).is_err());
    p.seek(now);
    assert_eq!(p.audio_stalls, 0);
}
