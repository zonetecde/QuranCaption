use super::*;
use media::{Layers, ProjectMedia};

/// Horloge de lecture, indépendante des notifications de l'éditeur.
#[derive(Default)]
struct Playback {
    layers: Layers,
    audio: Vec<(usize, platform::Audio)>,
    mixer: platform::AudioMixer,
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
                if system_time >= clip.end {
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
        }
        time
    }

    /// Ne conserve que les pistes audibles à cette position, y compris lors des chevauchements.
    fn sync_audio(&mut self, media: &ProjectMedia, time: f64, speed: f64) -> Result<(), String> {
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
        for (_, sound) in &self.audio[running..] {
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
    rx: mpsc::Receiver<Request>,
    status: &Shared,
) -> Result<(), String> {
    let opened = Instant::now();
    #[cfg(desktop)]
    let mut gpu = gpu::Gpu::new(Some(window), &view)?;
    #[cfg(target_os = "android")]
    let mut gpu = platform::display(window, &view)?;
    log::info!("preview ready: {} in {:?}", gpu.name, opened.elapsed());
    let mut preparing = None;
    let mut quality = 0;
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
    loop {
        #[cfg(target_os = "android")]
        if platform::RETIRED.load(std::sync::atomic::Ordering::Acquire) {
            return Ok(());
        }
        let hovering = gpu.atlas.hover.is_some() || p.layers.screen.iter().any(|e| e.preview);
        let was_playing = playing;
        let mut restyle = false;
        let mut scrub_done = None;
        match rx.recv_timeout(Duration::from_millis(if dirty {
            4
        } else if playing {
            wake_ms
        } else if hovering {
            33
        } else {
            250
        })) {
            Err(mpsc::RecvTimeoutError::Disconnected) => return Ok(()),
            Err(mpsc::RecvTimeoutError::Timeout) if !playing && !dirty && !hovering => continue,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Ok(r) => {
                if let Some(received) = r.received {
                    // Keep only the newest pointer position in the WebView while decoding.
                    if r.scrub {
                        scrub_done = Some(received);
                    } else {
                        let _ = received.try_send(());
                    }
                }
                if let Some(percent) = r.quality {
                    if quality != percent {
                        quality = percent;
                        slow = 0;
                        gpu.preview_scale = 1.;
                        dirty = true;
                    }
                }
                if let Some(v) = r.view {
                    if v.size != view.size {
                        gpu.resize(v.size)
                    }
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
                                p.audio.clear();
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
        let now = p.time(media, speed).min(end);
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
            // La pause peut traverser une borne du décor à l'intérieur d'une même image.
            p.pending_sample = None;
            p.frame = None;
            gpu.preview_scale = 1.;
            slow = 0;
        }
        let us =
            time::from_seconds(now).min(time::from_seconds(playback_duration).saturating_sub(1));
        // Une ouverture de flux lente ne doit pas repousser indéfiniment l'image demandée.
        let sample_us = p.pending_sample.unwrap_or_else(|| {
            if playing {
                media.rate.time_us(media.rate.frame(us))
            } else {
                us
            }
        });
        let frame = media.rate.frame(sample_us);
        let sample = time::seconds(sample_us);
        let mut presented = None;
        let result = (|| -> Result<(), String> {
            if p.frame != Some(frame) || restyle || p.pending_sample.is_some() {
                dirty = true;
                if !p.layers.upload(&gpu, media, sample, frame, media.rate)? {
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
                if playing && quality != 0 {
                    gpu.preview_scale = quality.clamp(33, 100) as f32 / 100.;
                }
                let started = Instant::now();
                #[cfg(target_os = "linux")]
                let reduced = playing && (gpu.software || slow_frames >= 3);
                presented = gpu.present(
                    &view,
                    &p.layers,
                    sample_us as f64 / 1000.,
                    #[cfg(target_os = "linux")]
                    reduced,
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
                // Mesurer uniquement le dessin en régime établi, hors initialisation et décodage.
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
                let remaining = media.rate.time_us(frame + 1).saturating_sub(us);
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
            log::error!("playback at {now:.3}s: {e}");
            s.error = e;
            s.preparing = None;
            preparing = None;
            gpu.preview_scale = 1.;
            slow = 0;
            playing = false;
            dirty = false;
            p.layers = Layers::default();
            p.seek(now);
        } else {
            s.error.clear();
        }
        s.playing = playing;
        s.time = now;
        // Même si FFmpeg attend la trame, laisser la prochaine commande interrompre le saut.
        if let Some(done) = scrub_done {
            let _ = done.try_send(());
        }
    }
}
