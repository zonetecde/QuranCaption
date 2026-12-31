//! Décodage des sources et vie des textures partagés par le lecteur et l'export.
use super::*;
use platform::Pipe;
use std::collections::VecDeque;
use std::io::Read;
use std::time::SystemTime;

#[derive(Clone, Copy)]
struct Source {
    original: [u32; 2],
    size: [u32; 2],
    #[cfg(target_os = "android")]
    decoder: Option<&'static str>,
    start: f64,
    end: Option<f64>,
}
impl Source {
    /// Conserve les sondes récentes jusqu'à une modification ou un rechargement du fichier.
    fn open(clip: &Clip) -> Result<Self, String> {
        type Entry = (String, (u64, SystemTime, u64), Source);
        static CACHE: Mutex<VecDeque<Entry>> = Mutex::new(VecDeque::new());
        let Ok(metadata) = std::fs::metadata(&clip.path) else {
            return Self::probe(clip);
        };
        let Ok(modified) = metadata.modified() else {
            return Self::probe(clip);
        };
        let version = (metadata.len(), modified, clip.reload);
        let mut cache = CACHE.lock().map_err(err)?;
        if let Some(i) = cache
            .iter()
            .position(|(path, v, _)| path == &clip.path && *v == version)
        {
            let entry = cache.remove(i).unwrap();
            let source = entry.2;
            cache.push_back(entry);
            return Ok(source);
        }
        drop(cache);
        let source = Self::probe(clip)?;
        let mut cache = CACHE.lock().map_err(err)?;
        cache.retain(|(path, ..)| path != &clip.path);
        if cache.len() >= 64 {
            cache.pop_front();
        }
        cache.push_back((clip.path.clone(), version, source));
        Ok(source)
    }

    /// Interroge le téléphone une fois par version de fichier, avant la rotation du flux.
    #[cfg(target_os = "android")]
    fn decoder(stream: &serde_json::Value) -> Option<&'static str> {
        use jni::objects::JValue;
        if !compatibility().hardware_decode || stream["pix_fmt"] != "yuv420p" {
            return None;
        }
        let (codec, mime) = match stream["codec_name"].as_str()? {
            "h264" => ("h264_mediacodec", "video/avc"),
            "hevc" => ("hevc_mediacodec", "video/hevc"),
            _ => return None,
        };
        let vm =
            unsafe { jni::JavaVM::from_raw(ndk_context::android_context().vm().cast()) }.ok()?;
        let mut env = vm.attach_current_thread().ok()?;
        let mime = env.auto_local(env.new_string(mime).ok()?);
        let profile = env.auto_local(env.new_string(stream["profile"].as_str()?).ok()?);
        let supported = crate::android::media::call_activity(
            &mut env,
            "nativeCanDecode",
            "(Ljava/lang/String;Ljava/lang/String;II)Z",
            &[
                JValue::Object(&mime),
                JValue::Object(&profile),
                JValue::Int(stream["width"].as_i64()? as i32),
                JValue::Int(stream["height"].as_i64()? as i32),
            ],
        )
        .ok()?
        .z()
        .ok()?;
        supported.then_some(codec)
    }

    /// Détermine le format réel après rotation automatique de la vidéo par FFmpeg.
    fn probe(clip: &Clip) -> Result<Self, String> {
        let data: serde_json::Value = serde_json::from_str(&platform::probe(
            [
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type,codec_name,profile,pix_fmt,width,height,start_time,duration:stream_side_data=rotation:format=start_time,duration",
                "-of",
                "json",
                &clip.path,
            ]
            .map(String::from)
            .to_vec(),
        )?)
        .map_err(err)?;
        let streams = data["streams"].as_array().ok_or(&clip.path)?;
        let stream = streams
            .iter()
            .find(|stream| stream["codec_type"] == "video")
            .ok_or(&clip.path)?;
        let mut size = ["width", "height"].map(|k| stream[k].as_u64().unwrap_or_default() as u32);
        if stream["side_data_list"][0]["rotation"]
            .as_i64()
            .unwrap_or(0)
            % 180
            != 0
        {
            size.swap(0, 1)
        }
        if size.iter().any(|v| *v == 0 || *v > 8192) || size[0] * size[1] > 33554432 {
            return Err(format!("{} {size:?}", clip.path));
        }
        let seconds = |value: &serde_json::Value| {
            value
                .as_str()
                .and_then(|value| value.parse::<f64>().ok())
                .filter(|value| value.is_finite())
        };
        let origin = seconds(&data["format"]["start_time"]).unwrap_or_else(|| {
            streams
                .iter()
                .filter(|stream| stream["codec_type"] == "video" || stream["codec_type"] == "audio")
                .map(|stream| seconds(&stream["start_time"]).unwrap_or_default())
                .min_by(f64::total_cmp)
                .unwrap_or_default()
        });
        let start = (seconds(&stream["start_time"]).unwrap_or_default() - origin).max(0.);
        let end = seconds(&stream["duration"])
            .filter(|duration| *duration > 0.)
            .map(|duration| start + duration)
            .or_else(|| seconds(&data["format"]["duration"]).filter(|end| *end > start));
        Ok(Self {
            original: size,
            size,
            #[cfg(target_os = "android")]
            decoder: Self::decoder(stream),
            start,
            end,
        })
    }

    /// Réduit le flux RGBA avant le FIFO sans modifier le cadrage ni agrandir les petits médias.
    fn scaled_size(&self, limit: u32) -> [u32; 2] {
        let longest = self.original[0].max(self.original[1]);
        if limit == 0 || longest <= limit {
            return self.original;
        }
        self.original
            .map(|n| ((n * limit + longest) / (2 * longest)).max(1) * 2)
    }

    /// Répartit la mémoire de l'aperçu entre sources simultanées, y compris les images fixes.
    #[cfg(any(target_os = "android", test))]
    fn preview_size(&self, limit: u32, bytes: usize, still: bool) -> [u32; 2] {
        let pixels = bytes / (4 * frame_slots(still, QUEUE_DEPTH));
        let [w, h] = self.scaled_size(limit);
        if w as usize * h as usize <= pixels {
            return [w, h];
        }
        // Vérifier la taille après l'arrondi pair du filtre, même pour les images très étroites.
        let (mut low, mut high) = (2, w.max(h));
        while low < high {
            let side = (low + high).div_ceil(2);
            let [w, h] = self.scaled_size(side);
            if w as usize * h as usize > pixels {
                high = side - 1;
            } else {
                low = side;
            }
        }
        self.scaled_size(low)
    }

    /// Maps the timeline to a container-relative seek and an optional delayed-stream loop cycle.
    fn position(&self, clip: &Clip, time: f64) -> (f64, Option<f64>) {
        let offset = clip.offset + time - clip.start;
        if let Some(end) = self.end.filter(|_| clip.repeat) {
            let duration = end - self.start;
            let local = (offset - self.start).max(0.);
            let cycle = ((local + 1e-8) / duration).floor();
            let seek = self.start + (local - cycle * duration).max(0.);
            return (seek, (self.start > 0.).then_some(cycle));
        }
        (offset.max(0.), None)
    }
}
// Sur mobile, une seule image d'avance limite la mémoire pendant les fondus entre deux vidéos 4K.
const QUEUE_DEPTH: usize = if cfg!(target_os = "android") { 1 } else { 3 };

/// Compte la file du décodeur, la lecture, le tampon consommé et la texture GPU.
fn frame_slots(still: bool, depth: usize) -> usize {
    if still {
        2
    } else {
        depth + 3
    }
}

/// Réduit la file hors écran sur les petits budgets sans toucher aux pixels de la source.
#[cfg(any(target_os = "android", test))]
fn android_decoder_budget(preview: bool, mb: u32) -> (usize, usize) {
    let mb = mb.clamp(32, 384) as usize;
    (mb * 1024 * 1024, usize::from(preview || mb == 384))
}

struct Decoder {
    pipe: Option<Pipe>,
    frames: Option<mpsc::Receiver<Vec<u8>>>,
    recycle: mpsc::Sender<Vec<u8>>,
    worker: Option<thread::JoinHandle<()>>,
    next: u64,
    phase_us: i64,
    texture: Option<wgpu::TextureView>,
    source: Source,
    cycle: Option<f64>,
    still: bool,
    uploaded: Option<u64>,
    waiting: Option<Instant>,
    samples: Vec<[u8; 4]>,
    bytes: usize,
}

impl Decoder {
    /// Le recyclage évite de réallouer 8 Mo à chaque trame HD.
    fn new(
        clip: &Clip,
        source: Source,
        time: f64,
        frame: u64,
        fps: FrameRate,
        depth: usize,
    ) -> Result<Self, String> {
        let (position, cycle) = source.position(clip, time);
        let (recycle, pool) = mpsc::channel();
        let mut decoder = Self {
            pipe: None,
            frames: None,
            recycle,
            worker: None,
            next: frame,
            phase_us: time::from_seconds(time) as i64 - fps.time_us(frame) as i64,
            texture: None,
            source,
            cycle,
            still: clip.image,
            uploaded: None,
            waiting: None,
            samples: Vec::new(),
            bytes: (source.size[0] * source.size[1] * 4) as usize,
        };
        let mut args = ["-v", "error", "-nostdin", "-threads", "3"]
            .map(String::from)
            .to_vec();
        #[cfg(target_os = "android")]
        if let Some(decoder) = source.decoder {
            args.extend(["-c:v", decoder].map(String::from));
        }
        // Garder l'image dont la durée couvre la coupe. Le filtre élimine le préroulage
        // au temps zéro, sans avancer à l'image suivante entre deux PTS.
        let mut filter =
            format!("fps={fps}:start_time=0:round=up,tpad=stop_mode=clone:stop_duration=0.25");
        if source.size != source.original {
            let [w, h] = source.size;
            if clip.image {
                filter.clear();
            } else {
                filter.push(',');
            }
            filter.push_str(&format!("scale={w}:{h}:flags=bilinear"));
        }
        if !clip.image {
            if clip.repeat && cycle.is_none() {
                args.extend(["-stream_loop", "-1"].map(String::from));
            }
            args.extend([
                "-noaccurate_seek".into(),
                "-ss".into(),
                format!("{position:.8}"),
            ]);
        }
        args.extend(
            [
                "-i",
                &clip.path,
                "-map",
                "0:v:0",
                "-an",
                "-filter_threads",
                "2",
                "-vf",
                if clip.image && source.size == source.original {
                    "null"
                } else {
                    &filter
                },
                "-pix_fmt",
                "rgba",
                "-threads",
                "1",
                "-f",
                "rawvideo",
                "pipe:1",
            ]
            .map(String::from),
        );
        let (pipe, mut input) = Pipe::reader(args)?;
        let (tx, rx) = mpsc::sync_channel(if clip.image { 1 } else { depth });

        let length = decoder.bytes;

        let still = clip.image;
        let worker = thread::spawn(move || loop {
            let mut bytes = pool.try_recv().unwrap_or_else(|_| vec![0; length]);

            if input.read_exact(&mut bytes).is_err() {
                break;
            }

            if tx.send(bytes).is_err() || still {
                break;
            }
        });
        decoder.pipe = Some(pipe);
        decoder.frames = Some(rx);
        decoder.worker = Some(worker);
        Ok(decoder)
    }

    /// En pause, un saut peut changer l'instant source sans changer le numéro d'image.
    fn needs_seek(&self, time: f64, frame: u64, fps: FrameRate, seek: bool) -> bool {
        frame < self.next && self.uploaded != Some(frame)
            // Un retard de décodage pendant la lecture ne doit pas relancer FFmpeg en boucle.
            || seek && fps.time_us(frame.saturating_sub(self.next)) > 250_000
            || self.phase_us != time::from_seconds(time) as i64 - fps.time_us(frame) as i64
    }

    /// Rend la main au lecteur si la trame manque. Seul l'export attend dans la file.
    fn at(&mut self, frame: u64, preview: bool) -> Result<Option<Vec<u8>>, String> {
        let timeout = Duration::from_secs(8);
        let wait = if preview { Duration::ZERO } else { timeout };
        loop {
            let bytes = match self.frames.as_ref().unwrap().recv_timeout(wait) {
                Ok(v) => v,
                Err(mpsc::RecvTimeoutError::Timeout)
                    if preview
                        && self.waiting.get_or_insert_with(Instant::now).elapsed() < timeout =>
                {
                    return Ok(None);
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    self.pipe.as_mut().unwrap().finish()?;
                    return Err(format!("EOF @ {}", self.next));
                }
                Err(e) => return Err(e.to_string()),
            };
            self.waiting = None;
            self.next += 1;
            if self.next > frame {
                return Ok(Some(bytes));
            }
            let _ = self.recycle.send(bytes);
        }
    }
}
impl Drop for Decoder {
    /// Invalide la file et ferme le pipe avant de joindre le lecteur, même en pause.
    fn drop(&mut self) {
        drop(self.frames.take());
        drop(self.pipe.take());
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

/// Ne maintient de décodeurs et textures que pour les clips vidéo actifs.
#[derive(Default)]
pub struct Layers {
    pub(in crate::render) waveform: Vec<f32>,
    pub(in crate::render) screen: Vec<gpu::screen::Effect>,
    pub(in crate::render) seek: bool,
    current: HashMap<usize, Decoder>,
    video_limit: u32,
    #[cfg(target_os = "android")]
    software: std::collections::HashSet<usize>,
    pub(in crate::render) has_background: bool,
    pub(in crate::render) picture: Vec<Layer>,
}
impl Layers {
    /// Ne rouvre les décodeurs que si leur taille ou la cadence du flux change.
    pub(in crate::render) fn resize_video(
        &mut self,
        view: &View,
        quality: u8,
        scale: u8,
        rate_changed: bool,
    ) -> bool {
        let side = view.rect[2].max(view.rect[3]);
        let limit = if quality == 100 && scale == 100 || cfg!(desktop) && side > 1920. {
            0
        } else if side <= 960. {
            960
        } else if side <= 1280. {
            1280
        } else {
            1920
        };
        let limit = limit * u32::from(scale) / 100;
        if self.video_limit == limit && !rate_changed {
            return false;
        }
        self.video_limit = limit;
        let count = self.current.len();
        self.current.retain(|_, d| {
            d.still && cfg!(desktop)
                || (d.still || !rate_changed) && d.source.size == d.source.scaled_size(limit)
        });
        self.current.len() != count
    }

    /// Retire les pistes remplacées avant le décodage et la collecte des cibles de l'éditeur.
    fn restyle(&mut self, media: &ProjectMedia, time: f64, replace: bool) {
        if let Some(wave) = &media.visualizer {
            wave.sample(time, &mut self.waveform);
        } else {
            self.waveform.clear();
        }
        self.screen.clone_from(&media.screen);
        self.picture = media.picture(time);
        // Le filtre global reste une teinte même si le décor masque le média sous-jacent.
        self.has_background = self.picture.iter().any(|layer| layer.main.z <= 0);
        if replace {
            self.picture.retain(|layer| layer.main.z > 0);
        }
    }

    /// Applique le seuil du shader aux échantillons de la preview, même après un changement de clé.
    pub(in crate::render) fn mask(&self, clip: &LayerClip) -> Option<[u32; 32]> {
        let [r, g, b, tol] = clip.values[0];
        let mut mask = [0u32; 32];
        for (i, &[red, green, blue, a]) in self.current[&clip.id].samples.iter().enumerate() {
            if a == 0 {
                continue;
            }
            if clip.values[1][3] > 0.5 {
                let d = (red as f32 / 255. - r).powi(2)
                    + (green as f32 / 255. - g).powi(2)
                    + (blue as f32 / 255. - b).powi(2);
                if d <= tol * tol {
                    continue;
                }
            }
            mask[i / 32] |= 1 << (i % 32);
        }
        (mask != [u32::MAX; 32]).then_some(mask)
    }

    /// Conserve le rapport et la taille naturelle du fichier même sur une texture réduite.
    pub(in crate::render) fn texture_view(&self, id: usize) -> (&wgpu::TextureView, [u32; 2]) {
        let decoder = &self.current[&id];
        (decoder.texture.as_ref().unwrap(), decoder.source.original)
    }

    /// Échantillonne les mêmes clips en lecture et en export. Seul l'aperçu peut rester en attente.
    pub fn upload(
        &mut self,
        gpu: &gpu::Gpu,
        media: &ProjectMedia,
        time: f64,
        frame: u64,
        fps: FrameRate,
    ) -> Result<bool, String> {
        let ms = time::from_seconds(time) as f64 / 1000.;
        // Un décor de remplacement indisponible ne doit jamais révéler la piste masquée.
        let replace = !gpu.alpha
            && gpu
                .atlas
                .environment(ms)
                .is_some_and(|e| e.kind > 0 && e.mode == 0);
        self.restyle(media, time, replace);
        let seek = std::mem::take(&mut self.seek);
        let choices = self.picture.iter().flat_map(|layer| {
            std::iter::once(layer.main.id)
                .chain(layer.incoming.as_ref().map(|clip| clip.id))
                .map(|id| (id, layer.incoming.is_some()))
        });
        let active: std::collections::HashSet<_> = choices.clone().map(|(id, _)| id).collect();
        self.current.retain(|id, _| active.contains(id));

        #[cfg(desktop)]
        let (budget, depth) = (1024 * 1024 * 1024, QUEUE_DEPTH);
        #[cfg(target_os = "android")]
        let (budget, depth, share) = {
            let settings = gpu.profile.unwrap_or_else(compatibility);
            let (budget, depth) = android_decoder_budget(gpu.preview, settings.decoder_budget_mb);
            let pressure = if gpu.preview {
                memory_pressure().min(2)
            } else {
                0
            };
            let share = (budget >> pressure) / active.len().max(1);
            if gpu.preview {
                self.current
                    .retain(|_, d| d.bytes * frame_slots(d.still, depth) <= share);
            }
            (budget, depth, share)
        };
        let mut bytes: usize = self
            .current
            .values()
            .map(|decoder| decoder.bytes * frame_slots(decoder.still, depth))
            .sum();
        for (id, transitioning) in choices.clone() {
            let clip = &media.videos[id];
            let mut reuse = None;
            if let Some(decoder) = self.current.get_mut(&id) {
                if decoder.still {
                    continue;
                }
                // Une boucle avec flux décalé doit sauter le silence initial du conteneur.
                if gpu.preview && decoder.needs_seek(time, frame, fps, seek)
                    || decoder.cycle.is_some()
                        && decoder.cycle != decoder.source.position(clip, time).1
                {
                    bytes -= decoder.bytes * frame_slots(false, depth);
                    reuse = decoder.texture.take();
                    self.current.remove(&id);
                }
            }
            if let std::collections::hash_map::Entry::Vacant(slot) = self.current.entry(id) {
                let mut source = Source::open(clip)?;
                #[cfg(desktop)]
                if !clip.image {
                    source.size = source.scaled_size(self.video_limit);
                }
                #[cfg(target_os = "android")]
                {
                    if gpu.preview {
                        let max = gpu.device.limits().max_texture_dimension_2d;
                        let limit = if self.video_limit == 0 {
                            max
                        } else {
                            max.min(self.video_limit)
                        };
                        source.size = source.preview_size(limit, share, clip.image);
                    }
                    if clip.image
                        || !gpu.profile.is_some_and(|p| p.hardware_decode)
                        || self.software.contains(&id)
                    {
                        source.decoder = None;
                    }
                }
                let [width, height] = source.size;
                bytes += width as usize * height as usize * 4 * frame_slots(clip.image, depth);
                if bytes > budget {
                    log::error!("Video compositor: {bytes} bytes required (limit {budget})");
                    return Err("MULTITRACK_RESOURCE_LIMIT:video_memory".into());
                }
                let texture = match reuse {
                    Some(view)
                        if [view.texture().width(), view.texture().height()] == source.size =>
                    {
                        view
                    }
                    _ => gpu.source(source.size)?.create_view(&Default::default()),
                };
                let mut decoder = match Decoder::new(clip, source, time, frame, fps, depth) {
                    #[cfg(target_os = "android")]
                    Err(_) if source.decoder.is_some() => {
                        self.software.insert(id);
                        source.decoder = None;
                        Decoder::new(clip, source, time, frame, fps, depth)?
                    }
                    result => result?,
                };
                decoder.texture = Some(texture);
                slot.insert(decoder);
            }
            let decoder = self.current.get_mut(&id).unwrap();
            let source_time = clip.offset + time - clip.start;
            // Decoder padding can represent the last real frame, but cannot supply a missing handle.
            if transitioning
                && !decoder.still
                && (source_time < decoder.source.start - 0.0005
                    || !clip.repeat && decoder.source.end.is_some_and(|end| source_time >= end))
            {
                log::error!(
                    "Missing video transition frame for clip {} at {time:.6}s",
                    clip.id
                );
                return Err("VIDEO_TRANSITION_HANDLE".into());
            }
        }
        // Lancer tous les lecteurs avant d'attendre leur première image.
        let mut ready = true;
        let mut wrote = false;
        for (id, _) in choices {
            let decoder = self.current.get_mut(&id).unwrap();
            if decoder
                .uploaded
                .is_some_and(|n| decoder.still || n == frame)
            {
                continue;
            }
            let bytes = match decoder.at(frame, gpu.preview) {
                Ok(Some(bytes)) => bytes,
                Ok(None) => {
                    ready = false;
                    continue;
                }
                // MediaCodec peut accepter l'ouverture puis refuser le profil ou le premier paquet.
                #[cfg(target_os = "android")]
                Err(_) if decoder.source.decoder.is_some() => {
                    self.software.insert(id);
                    self.current.remove(&id);
                    ready = false;
                    break;
                }
                Err(error) => return Err(error),
            };
            gpu.upload(decoder.texture.as_ref().unwrap().texture(), &bytes);
            wrote = true;
            decoder.uploaded = Some(frame);
            if gpu.preview {
                // Échantillonner les pixels décodés sans relire la texture GPU.
                let [w, h] = decoder.source.size.map(|v| v as usize);
                decoder.samples.clear();
                for y in 0..32 {
                    for x in 0..32 {
                        let i = ((y * 2 + 1) * h / 64 * w + (x * 2 + 1) * w / 64) * 4;
                        decoder.samples.push(bytes[i..i + 4].try_into().unwrap());
                    }
                }
            }
            if !decoder.still {
                let _ = decoder.recycle.send(bytes);
            } else {
                // Une image fixe reste en texture, elle n'a plus besoin d'une session FFmpegKit.
                #[cfg(target_os = "android")]
                drop(decoder.pipe.take());
            }
        }
        if !ready && wrote {
            // Le rendu est différé. Ne pas retenir les transferts des pistes déjà décodées.
            gpu.queue.submit([]);
        }
        Ok(ready)
    }
}

/// Vérifie les deux orientations, les proportions impaires et la sortie sans réduction.
#[cfg(test)]
#[test]
fn preview_video_size() {
    let source = Source {
        original: [3840, 2160],
        size: [3840, 2160],
        #[cfg(target_os = "android")]
        decoder: None,
        start: 0.,
        end: None,
    };
    assert_eq!(source.scaled_size(0), source.original);
    assert_eq!(source.scaled_size(960), [960, 540]);
    for still in [true, false] {
        let [w, h] = source.preview_size(0, 8 * 1024 * 1024, still);
        assert!(w as usize * h as usize * 4 * frame_slots(still, QUEUE_DEPTH) <= 8 * 1024 * 1024);
        assert!(w % 2 == 0 && h % 2 == 0);
        let [next_w, next_h] = source.scaled_size(w + 2);
        assert!(
            next_w as usize * next_h as usize * 4 * frame_slots(still, QUEUE_DEPTH)
                > 8 * 1024 * 1024
        );
    }
    assert_eq!(source.scaled_size(1920), [1920, 1080]);
    let narrow = Source {
        original: [1, 8192],
        ..source
    };
    let [w, h] = narrow.preview_size(0, 4096, false);
    assert!(w as usize * h as usize * 4 * frame_slots(false, QUEUE_DEPTH) <= 4096);
    let portrait = Source {
        original: [1079, 1920],
        ..source
    };
    assert_eq!(portrait.scaled_size(1280), [720, 1280]);
    assert_eq!(portrait.scaled_size(1920), portrait.original);

    let mut layers = Layers::default();
    let mut view = View {
        size: [3840, 2160],
        rect: [0., 0., 960., 540.],
        clip: [0., 0., 960., 540.],
    };
    layers.resize_video(&view, 0, 100, false);
    assert_eq!(layers.video_limit, 960);
    layers.resize_video(&view, 0, 50, false);
    assert_eq!(layers.video_limit, 480);
    view.rect[2] = 1920.;
    layers.resize_video(&view, 100, 25, false);
    assert_eq!(layers.video_limit, 480);
    layers.resize_video(&view, 100, 100, false);
    assert_eq!(layers.video_limit, 0);
    view.rect[2] = 3840.;
    layers.resize_video(&view, 0, 100, false);
    assert_eq!(layers.video_limit, if cfg!(desktop) { 0 } else { 1920 });
}

/// Deux sources DCI 4K doivent tenir dans le budget Android sans réduire leur résolution.
#[cfg(test)]
#[test]
fn transition_memory() {
    let both = 2 * 4096 * 2160 * 4;
    assert!(both * frame_slots(false, 1) <= 384 * 1024 * 1024);
    assert!(both * frame_slots(false, 3) > 384 * 1024 * 1024);
    assert_eq!(frame_slots(true, 1), 2);
}

/// Une vidéo UHD tient dans 96 Mio et deux vidéos DCI 4K dans 256 Mio sans réduction.
#[cfg(test)]
#[test]
fn android_export_memory() {
    let mib = 1024 * 1024;
    for (mb, width, count) in [(96, 3840, 1), (128, 4096, 1), (256, 4096, 2)] {
        let (budget, depth) = android_decoder_budget(false, mb);
        let rgba = width * 2160 * 4 * count;
        assert_eq!(budget, mb as usize * mib);
        assert!(rgba * frame_slots(false, depth) <= budget);
        assert!(rgba * frame_slots(false, 1) > budget);
        assert!(2 * rgba * frame_slots(false, depth) > budget);
    }
    assert_eq!(android_decoder_budget(true, 96), (96 * mib, 1));
    assert_eq!(android_decoder_budget(false, 384), (384 * mib, 1));
}

/// Le plan entrant et le plan sortant conservent leurs cadrages au même instant du fondu.
#[cfg(test)]
#[test]
fn picture_keeps_both_keyframed_transforms_in_a_crossfade() {
    let visual = |zoom, rotation| {
        serde_json::json!({
            "x": 0, "y": 0, "zoomX": zoom, "zoomY": 100, "rotation": rotation,
            "anchorX": 50, "anchorY": 50, "opacity": 80, "left": 0, "right": 10, "top": 0, "bottom": 0,
            "fill": true, "flipX": false, "flipY": true, "zoom": 1,
            "chroma": true, "color": [0,1,0], "tolerance": 28, "softness": 12, "spill": 60
        })
    };
    let source = |id, track, start, end, settings| {
        serde_json::json!({
            "id": id, "path": "clip", "track": track, "start": start, "end": end, "offset": 0.,
            "image": false, "repeat": false, "appearance": {"volume":100,"balance":0,"fadeIn":100,"fadeOut":0,"settings":settings}
        })
    };
    let mut incoming = source(
        30,
        1,
        0.599,
        1.25,
        visual(
            125,
            serde_json::json!([{"time":0,"value":0},{"time":100,"value":180}]),
        ),
    );
    incoming["editStart"] = serde_json::json!(0.6);
    incoming["appearance"]["settings"]["blur"] = serde_json::json!(8);
    incoming["appearance"]["settings"]["saturation"] =
        serde_json::json!([{"time":0,"value":-100},{"time":100,"value":0}]);
    let mut media: ProjectMedia = serde_json::from_value(serde_json::json!({
        "fps": 30000, "fpsDenominator": 1001, "duration": 1.25, "audios": [],
        "videos": [
            source(10, 0, 0., 1., visual(150, serde_json::json!(0))),
            source(20, 1, 0.2, 0.8, visual(250, serde_json::json!(90))),
            incoming
        ],
        "transitions": [{"outgoingId":20,"incomingId":30,"startMs":600.,"endMs":800.,
            "effect":"cross-dissolve","curve":[1./3., 2./3.]}]
    }))
    .unwrap();
    media.prepare_video();
    let at = media.picture(0.65);
    assert_eq!(at[0].main.values[4][0], 1.5);
    assert_eq!(at[1].main.values[4][0], 2.5);
    let incoming = at[1].incoming.as_ref().unwrap().values;
    assert_eq!(incoming[4], [1.25, -1., 8., 0.]);
    assert!((incoming[7][0] + 0.5).abs() < 0.0001);
    assert_eq!(at[1].main.values[7], [0.; 4]);
    assert!((incoming[3][3] - 1.).abs() < 0.0001);
    assert!((incoming[1][2] - 0.4).abs() < 0.0001);
    assert_eq!(incoming[5][2], 0.9);
    let mut layers = Layers {
        picture: at,
        ..Layers::default()
    };
    let weight = layers.picture[1].weight;
    let composition = serde_json::from_value(serde_json::json!({
        "clips": {"30": {"volume":100,"balance":0,"fadeIn":0,"fadeOut":0,"settings":visual(200,serde_json::json!(0))}}
    })).unwrap();
    media.set_composition(composition);
    layers.restyle(&media, 0.65, false);
    let crossfade = &layers.picture[1];
    assert_eq!(crossfade.weight, weight);
    assert_eq!(crossfade.main.values[4][0], 2.5);
    assert_eq!(crossfade.incoming.as_ref().unwrap().values[4][0], 2.);
    media.videos[0].appearance.settings.as_mut().unwrap().z = 1;
    layers.restyle(&media, 0.65, true);
    assert!(layers.has_background);
    assert_eq!(layers.picture.len(), 1);
    assert_eq!(layers.picture[0].main.id, 0);
    layers.restyle(&media, 0.65, false);
    assert_eq!(layers.picture[1].weight, weight);
    assert!(layers.picture[1].incoming.is_some());
}

/// Une coupe au milieu de l'unique image blanche doit la garder avant l'image noire suivante.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Nécessite FFmpeg et FFprobe locaux"]
fn seek_between_fractional_frames() {
    use crate::utils::temp_file::{unique_temp_path, TempFileGuard};
    let file = TempFileGuard(unique_temp_path("qc-seek", "mp4").unwrap());
    let path = file.0.to_str().unwrap();
    let (mut encoder, _) = Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=black:s=32x32:r=30000/1001:d=0.3,drawbox=c=white:t=fill:enable='eq(n,2)'",
            "-c:v",
            "mpeg4",
            path,
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    encoder.finish().unwrap();
    let clip = Clip {
        path: path.into(),
        reload: 0,
        start: 5.1,
        end: 5.2,
        offset: 0.15,
        image: false,
        repeat: false,
        id: 0,
        track: 0,
        edit_start: None,
        edit_end: None,
        audio_transitions: Vec::new(),
        appearance: ClipAppearance {
            volume: Curve::Constant(100.),
            balance: Curve::Constant(0.),
            fades: Default::default(),
            settings: None,
        },
    };
    let rate = serde_json::from_str(r#"{"fps":30000,"fpsDenominator":1001}"#).unwrap();
    let mut decoder =
        Decoder::new(&clip, Source::open(&clip).unwrap(), 5.033417, 150, rate, 0).unwrap();
    assert!(decoder.at(150, false).unwrap().unwrap()[0] > 230);
    decoder.uploaded = Some(150);
    assert!(!decoder.needs_seek(5.033417, 150, rate, true));
    assert!(decoder.needs_seek(5.033418, 150, rate, true));
    assert!(decoder.at(151, false).unwrap().unwrap()[0] < 20);
    decoder.uploaded = Some(151);
    assert!(decoder.needs_seek(5.033417, 150, rate, true));

    // Simuler un flux lent, puis bloqué, sans dépendre de la vitesse de FFmpeg.
    let (writer, reader) = mpsc::sync_channel(1);
    decoder.frames = Some(reader);
    assert!(decoder.at(152, true).unwrap().is_none());
    writer.send(vec![42]).unwrap();
    assert_eq!(decoder.at(152, true).unwrap(), Some(vec![42]));
    assert!(decoder.waiting.is_none());
    decoder.waiting = Some(Instant::now() - Duration::from_secs(9));
    assert!(decoder.at(153, true).is_err());
}

/// Decodes a transition and a loop wrap from a stream starting inside its container.
#[cfg(all(test, desktop))]
#[test]
#[ignore = "Requires local FFmpeg, FFprobe, and wgpu"]
fn delayed_video_stream_decodes_handles_and_wraps_at_its_boundaries() {
    use serde_json::json;

    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("delayed.mp4");
    let (mut encoder, _) = Pipe::reader(
        [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo:d=6",
            "-itsoffset",
            "2",
            "-f",
            "lavfi",
            "-i",
            "color=red:s=64x64:r=10:d=4,drawbox=c=lime:t=fill:enable='gte(n,20)'",
            "-map",
            "1:v:0",
            "-map",
            "0:a:0",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            path.to_str().unwrap(),
        ]
        .map(String::from)
        .to_vec(),
    )
    .unwrap();
    encoder.finish().unwrap();

    let appearance = json!({"volume":100,"balance":0,"fadeIn":0,"fadeOut":0});
    let clip = |id, start, end, offset, repeat| {
        json!({"id":id,"path":path,"start":start,"end":end,"offset":offset,
            "image":false,"repeat":repeat,"appearance":appearance})
    };
    let mut media: ProjectMedia = serde_json::from_value(json!({
        "fps":10,"duration":4,"audios":[],
        "videos":[clip(1,0.,3.,2.,false),clip(2,3.,4.,3.,false)],
        "transitions":[{"outgoingId":1,"incomingId":2,"startMs":2800,"endMs":3200,
            "effect":"cross-dissolve","curve":[1./3., 2./3.]}]
    }))
    .unwrap();
    media.resolve(false).unwrap();
    let mut gpu = gpu::Gpu::new(
        None,
        &View {
            size: [64, 64],
            rect: [0., 0., 64., 64.],
            clip: [0., 0., 64., 64.],
        },
    )
    .unwrap();
    let mut layers = Layers::default();
    assert!(layers.upload(&gpu, &media, 3.1, 31, media.rate).unwrap());

    let repeating: Clip = serde_json::from_value(clip(1, 0., 8., 2., true)).unwrap();
    let mut seek = Decoder::new(
        &repeating,
        Source::open(&repeating).unwrap(),
        6.4,
        64,
        media.rate,
        QUEUE_DEPTH,
    )
    .unwrap();
    let frame = seek.at(64, false).unwrap().unwrap();
    assert!(
        frame[1] > 230 && frame[0] < 20,
        "Expected the green part of the wrapped video, got {:?}",
        &frame[..4]
    );

    media.videos = vec![repeating];
    media.prepare_video();
    gpu.preview = true;
    let mut layers = Layers::default();
    let load = |layers: &mut Layers, t, n| {
        while !layers.upload(&gpu, &media, t, n, media.rate).unwrap() {
            thread::sleep(Duration::from_millis(5));
        }
    };
    load(&mut layers, 3.9, 39);
    assert_eq!(layers.current[&0].cycle, Some(0.));
    let texture = layers.texture_view(0).0.clone();
    load(&mut layers, 4., 40);
    assert_eq!(layers.current[&0].cycle, Some(1.));
    assert!(layers.upload(&gpu, &media, 4., 40, media.rate).unwrap());
    assert_eq!(layers.current[&0].next, 41);
    load(&mut layers, 3.9, 39);
    assert!(layers.current[&0].samples[0][1] > 230);
    load(&mut layers, 0.1, 1);
    assert!(layers.current[&0].samples[0][0] > 230);
    assert_eq!(layers.texture_view(0).0, &texture);
    assert!(!layers.current[&0].needs_seek(1., 10, media.rate, false));
    assert!(layers.current[&0].needs_seek(1., 10, media.rate, true));
}

/// Contrôle le décodage V4 des deux sources même sans périphérique Metal.
#[cfg(all(test, target_os = "macos"))]
#[test]
#[ignore = "Sources créées par tests/macos/smoke.py"]
fn macos_media() {
    let dir = std::path::PathBuf::from(std::env::var_os("QC_V4_SMOKE").unwrap());
    for (name, channel) in [("fond.mp4", 2), ("incrustation.mp4", 1)] {
        let clip = Clip {
            path: dir.join(name).to_str().unwrap().to_owned(),
            reload: 0,
            start: 0.,
            end: 3.,
            offset: 0.,
            image: false,
            repeat: false,
            id: 0,
            track: 0,
            edit_start: None,
            edit_end: None,
            audio_transitions: Vec::new(),
            appearance: ClipAppearance {
                volume: Curve::Constant(100.),
                balance: Curve::Constant(0.),
                fades: Default::default(),
                settings: None,
            },
        };
        let mut decoder = Decoder::new(
            &clip,
            Source::open(&clip).unwrap(),
            0.25,
            0,
            serde_json::from_str(r#"{"fps":24}"#).unwrap(),
            QUEUE_DEPTH,
        )
        .unwrap();
        let rgba = decoder.at(0, false).unwrap().unwrap();
        assert_eq!(rgba.len(), 640 * 360 * 4);
        assert!(rgba[channel] > 170);
        if channel == 2 && std::env::var("QC_AUDIO").as_deref() == Ok("1") {
            let mut mixer = platform::AudioMixer::default();
            let sound = platform::Audio::new(&mut mixer, &clip, 0.25, 1.).unwrap();
            sound.play(true).unwrap();
            for _ in 0..50 {
                if sound.time().unwrap() > 0.35 {
                    break;
                }
                thread::sleep(Duration::from_millis(40));
            }
            sound.play(false).unwrap();
            assert!(sound.time().unwrap() > 0.35);
        }
    }
}
