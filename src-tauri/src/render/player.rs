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

    /// Invalide les décodeurs à chaque saut, sans perturber le cache des glyphes.
    fn seek(&mut self, t: f64) {
        self.audio.clear();
        self.layers = Layers::default();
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
    #[cfg(desktop)]
    let mut gpu = gpu::Gpu::new(Some(window), &view)?;
    #[cfg(target_os = "android")]
    let mut gpu = platform::display(window, &view)?;
    log::info!("preview ready: {}", gpu.name);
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
        #[cfg(target_os = "linux")]
        let was_playing = playing;
        let mut restyle = false;
        let mut scrub_done = None;
        match rx.recv_timeout(Duration::from_millis(if playing || dirty {
            5
        } else {
            if hovering {
                33
            } else {
                250
            }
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
                if let Some(v) = r.view {
                    if v.size != view.size {
                        gpu.resize(v.size)
                    }
                    gpu.backdrop = r.backdrop;
                    view = v;
                    view_revision = r.view_revision.unwrap_or_default();
                    dirty = true;
                }
                if let Some(captions) = r.captions {
                    match gpu.atlas.prepare(captions) {
                        Ok(atlas) => {
                            gpu.captions(Arc::new(atlas));
                            dirty = true;
                        }
                        Err(e) => {
                            log::error!("captions: {e}");
                            status.lock().unwrap().error = e;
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
                    // Les fondus gardent la durée du contenu, même si le curseur peut la dépasser.
                    playback_duration = media.playback_duration.unwrap_or(media.duration);
                    p.seek(r.time.unwrap_or(0.).clamp(0., playback_duration));
                    if let Err(e) = media.resolve(true) {
                        playing = false;
                        sources = None;
                        let mut st = status.lock().unwrap();
                        st.error = e;
                        st.playing = false;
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
                        p.started = playing.then(Instant::now);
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
                            // The decoder reads forward. Restart for reverse or distant jumps.
                            if r.scrub && !playing && (0.0..=0.25).contains(&(target - p.base)) {
                                p.base = target;
                            } else {
                                p.seek(target);
                            }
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
        let us =
            time::from_seconds(now).min(time::from_seconds(playback_duration).saturating_sub(1));
        let frame = media.rate.frame(us);
        let sample_us = if playing {
            media.rate.time_us(frame)
        } else {
            us
        };
        let sample = time::seconds(sample_us);
        let mut presented = None;
        let result = (|| -> Result<(), String> {
            if p.frame != Some(frame) {
                p.layers.upload(&gpu, media, sample, frame, media.rate)?;
                p.frame = Some(frame);
                dirty = true;
            } else if restyle {
                p.layers.restyle(media, sample);
            }
            if dirty || hovering && !playing {
                #[cfg(target_os = "linux")]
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
            }
            if playing {
                p.sync_audio(media, now, speed)?;
                p.started.get_or_insert_with(Instant::now);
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
                log::info!("first frame presented at {now:.3}s");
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
            playing = false;
            dirty = false;
            p.seek(now);
        } else {
            s.error.clear();
        }
        s.playing = playing;
        s.time = now;
        if let Some(done) = scrub_done {
            let _ = done.try_send(());
        }
    }
}
