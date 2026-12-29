use super::*;
use crate::android::media::{AndroidAudioPlayer, ANDROID_APP_HANDLE};
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use tauri_plugin_android_media::AndroidMediaExt;

struct Native {
    ptr: usize,
    target: Option<(gpu::Target, wgpu::Device, Arc<AtomicBool>)>,
}

impl Native {
    /// Vide la file avant de libérer la surface ou de remplacer son lecteur.
    fn detach(&mut self) {
        if let Some((target, device, lost)) = self.target.take() {
            let mut guard = target.lock().unwrap_or_else(|e| e.into_inner());
            // Une panique de wgpu à la destruction ne doit jamais traverser le callback JNI.
            let surface = guard.take();
            if let Err(error) = catch_render(move || {
                let result = device.poll(wgpu::PollType::Wait);
                drop(surface);
                result.map(|_| ()).map_err(err)
            }) {
                lost.store(true, Ordering::Release);
                log::error!("preview detach: {error}");
            }
        }
    }
}

/// Détache aussi le lecteur en cas d'erreur, même si le holder Android survit.
pub struct PreviewGuard(pub gpu::Target);

impl Drop for PreviewGuard {
    fn drop(&mut self) {
        let mut slot = SURFACE.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(native) = slot.as_mut() {
            if native
                .target
                .as_ref()
                .is_some_and(|(t, ..)| Arc::ptr_eq(t, &self.0))
            {
                native.detach();
            }
        }
    }
}

static SURFACE: Mutex<Option<Native>> = Mutex::new(None);

/// Échange la référence uniquement pendant les callbacks SurfaceHolder. Aucun JNIEnv n'est mémorisé.
#[no_mangle]
pub unsafe extern "system" fn Java_com_qurancaption_androidmedia_AndroidMediaPlugin_nativeSurface(
    env: *mut jni::sys::JNIEnv,
    _plugin: jni::sys::jobject,
    surface: jni::sys::jobject,
) {
    let mut slot = SURFACE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(mut old) = slot.take() {
        old.detach();
        ndk_sys::ANativeWindow_release(old.ptr as *mut _);
    }
    if !surface.is_null() {
        let ptr = ndk_sys::ANativeWindow_fromSurface(env, surface);
        if !ptr.is_null() {
            *slot = Some(Native {
                ptr: ptr as usize,
                target: None,
            })
        }
    }
}

/// Configure le moteur sous la protection de la référence du holder.
pub fn display(_: Window, view: &View, renderer: gpu::Renderer) -> Result<gpu::Gpu, String> {
    for _ in 0..150 {
        let mut slot = SURFACE.lock().map_err(err)?;
        if let Some(native) = slot.as_mut() {
            native.detach();
            let gpu = gpu::Gpu::with_renderer(Some(native.ptr), view, renderer)?;
            native.target = Some((gpu.target.clone(), gpu.device.clone(), gpu.lost.clone()));
            return Ok(gpu);
        }
        drop(slot);
        thread::sleep(Duration::from_millis(20));
    }
    Err("SurfaceView · timeout".into())
}

/// La surface peut revenir aux mêmes dimensions après une mise en arrière-plan.
pub fn bind(gpu: &gpu::Gpu, size: [u32; 2]) -> Result<(), String> {
    let mut slot = SURFACE.lock().map_err(err)?;
    if let Some(native) = slot.as_mut().filter(|n| n.target.is_none()) {
        gpu.reattach(native.ptr, size)?;
        native.target = Some((gpu.target.clone(), gpu.device.clone(), gpu.lost.clone()));
    }
    Ok(())
}

/// Fournit à wgpu une surface Android dont la durée de vie est bornée par le holder.
pub fn surface(
    instance: &wgpu::Instance,
    window: &Window,
) -> Result<wgpu::Surface<'static>, String> {
    use raw_window_handle::*;
    let ptr = std::ptr::NonNull::new(*window as *mut _).ok_or("ANativeWindow")?;
    unsafe {
        instance.create_surface_unsafe(wgpu::SurfaceTargetUnsafe::RawHandle {
            raw_window_handle: RawWindowHandle::AndroidNdk(AndroidNdkWindowHandle::new(ptr)),
            raw_display_handle: RawDisplayHandle::Android(AndroidDisplayHandle::new()),
        })
    }
    .map_err(err)
}

/// Réutilise l'instance persistante initialisée au démarrage de l’application.
fn plugin() -> &'static tauri_plugin_android_media::AndroidMedia<tauri::Wry> {
    ANDROID_APP_HANDLE
        .get()
        .expect("AndroidMediaPlugin")
        .android_media()
}

/// Convertit la géométrie absolue en coordonnées de la surface découpée.
pub fn position(view: Option<&mut View>) -> Result<(), String> {
    if let Some(v) = view {
        let [x, y, right, bottom] = v.clip;
        let width = (right - x) as i32;
        let height = (bottom - y) as i32;
        if width <= 0 || height <= 0 {
            return Err("viewport".into());
        }
        plugin()
            .position_preview(x as i32, y as i32, width, height)
            .map_err(err)?;
        v.rect[0] -= x;
        v.rect[1] -= y;
        v.clip = [0., 0., width as f32, height as f32];
        v.size = [width as u32, height as u32];
    } else {
        plugin().position_preview(0, 0, 0, 0).map_err(err)?
    }
    Ok(())
}

/// Sonde la source avec FFprobeKit.
pub fn probe(args: Vec<String>) -> Result<String, String> {
    let (ok, text) = plugin().execute_ffprobe(args).map_err(err)?;
    if !ok {
        return Err(text);
    }
    Ok(text)
}

/// Matérialise les URI via le mécanisme SAF existant.
pub fn local(path: String) -> Result<String, String> {
    if path.starts_with("content://") {
        return plugin().import_uri(path, cache()?).map_err(err);
    }
    Ok(path.strip_prefix("file://").unwrap_or(&path).to_owned())
}

/// Utilise le cache privé de la variante de test.
pub fn cache() -> Result<String, String> {
    Ok(
        crate::utils::temp_file::app_temp_dir(ANDROID_APP_HANDLE.get().ok_or("Android")?)?
            .to_string_lossy()
            .into_owned(),
    )
}

/// Vérifie les encodeurs MP4 au format demandé et les codecs de transparence de FFmpegKit.
pub fn available_formats(
    width: u32,
    height: u32,
    fps: FrameRate,
    bitrate: f64,
) -> Result<Vec<String>, String> {
    let mut formats = Vec::new();
    for kind in ["h264", "h265"] {
        if encoder(kind, "balanced", width, height, fps, bitrate, false).is_ok() {
            formats.push(kind.to_string());
        }
    }
    for (format, video, option, value, pixel, audio) in [
        ("mov_prores_4444", "prores_ks", "-profile:v", "4", "yuva444p10le", "aac"),
        ("webm_vp9_alpha", "libvpx-vp9", "-auto-alt-ref", "0", "yuva420p", "libopus"),
    ] {
        let args = [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=s=128x128:d=0.1",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=d=0.1",
            "-vf",
            "format=rgba,unpremultiply=inplace=1",
            "-c:v",
            video,
            option,
            value,
            "-pix_fmt",
            pixel,
            "-c:a",
            audio,
            "-f",
            "null",
            "-",
        ]
        .map(String::from);
        if crate::android::media::execute_ffmpeg(&args)?.success {
            formats.push(format.to_string());
        }
    }
    Ok(formats)
}

/// Vérifie par encodage réel le codec disponible au lieu de supposer libx264 présent.
pub fn encoder(
    kind: &str,
    profile: &str,
    width: u32,
    height: u32,
    fps: FrameRate,
    requested_mbps: f64,
    software_only: bool,
) -> Result<Vec<String>, String> {
    let mut failures = String::new();
    let choices = if kind == "h265" {
        vec!["hevc_mediacodec", "libx265"]
    } else {
        vec!["h264_mediacodec", "libopenh264", "libx264"]
    };
    let rate = format!("color=size={width}x{height}:rate={fps}");
    let bitrate = if requested_mbps > 0. {
        format!("{}k", (requested_mbps * 1000.) as u32)
    } else {
        ((width as u64 * height as u64 * fps.rounded() as u64)
            / (if profile == "max_quality" { 3 } else { 5 }))
        .clamp(1500000, 60000000)
        .to_string()
    };
    for codec in choices {
        if software_only && codec.ends_with("_mediacodec") {
            continue;
        }
        let args = [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            rate.as_str(),
            "-frames:v",
            "5",
            "-c:v",
            codec,
            "-b:v",
            bitrate.as_str(),
            "-f",
            "null",
            "-",
        ]
        .map(String::from);
        let result = crate::android::media::execute_ffmpeg(&args)?;
        if result.success {
            log::info!("wgpu encoder {codec}");
            // MediaCodec peut annoncer GBR dans le SPS malgré la conversion YUV BT.709.
            return Ok(["-c:v", codec, "-b:v", bitrate.as_str(), "-bsf:v",
                if kind=="h265"{"hevc_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0"}else{"h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0"}]
                .map(String::from).to_vec());
        }
        failures.push_str(&format!("{codec} {} ", result.output));
    }
    Err(failures)
}

/// Contrôle les droits du dossier public avant d’encoder dans le stockage privé.
pub fn check_destination(folder: Option<String>) -> Result<(), String> {
    plugin().check_export_destination(folder).map_err(err)
}

/// Le plugin publie avec un nom disponible dans les téléchargements.
pub fn publish(path: &std::path::Path, out: &str, folder: Option<String>) -> Result<String, String> {
    plugin()
        .publish_file(path.to_string_lossy().into_owned(), out.to_owned(), folder)
        .map_err(err)
}

static OPEN_STREAMS: AtomicUsize = AtomicUsize::new(0);
const MAX_STREAMS: usize = 24;

struct StreamSlot;
impl StreamSlot {
    /// Réserve une session FIFO pour que les flux simultanés disposent tous d'un exécuteur.
    fn reserve() -> Result<Self, String> {
        OPEN_STREAMS
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |open| {
                (open < MAX_STREAMS).then_some(open + 1)
            })
            .map_err(|_| {
                log::error!("FFmpegKit FIFO: {MAX_STREAMS} simultaneous sessions");
                "MULTITRACK_RESOURCE_LIMIT:streams".to_owned()
            })?;
        Ok(Self)
    }
}
impl Drop for StreamSlot {
    /// Rend la place disponible après fermeture du flux.
    fn drop(&mut self) {
        OPEN_STREAMS.fetch_sub(1, Ordering::Release);
    }
}

pub struct Pipe {
    path: String,
    session: i64,
    stop: Arc<AtomicBool>,
    finished: bool,
    _slot: StreamSlot,
}
pub struct Fifo {
    file: File,
    stop: Arc<AtomicBool>,
    session: i64,
}
impl Pipe {
    /// Raccorde FFmpegKit à un FIFO natif non bloquant pour permettre l'annulation en pause.
    fn open(mut args: Vec<String>, write: bool) -> Result<(Self, Fifo), String> {
        let slot = StreamSlot::reserve()?;
        let path = plugin().preview_pipe().map_err(err)?;
        for arg in &mut args {
            if arg == "pipe:0" || arg == "pipe:1" {
                *arg = path.clone()
            }
        }
        let mut pipe = Self {
            path,
            session: -1,
            stop: Arc::default(),
            finished: false,
            _slot: slot,
        };
        // FFmpegKit partage le drapeau -y des FIFO. Réserve exclusivement le MP4 privé avant ouverture.
        if write {
            File::create_new(args.last().ok_or("MP4")?).map_err(err)?;
            args.retain(|a| a != "-n");
        }
        args.insert(0, "-y".into());
        pipe.session = plugin().start_ffmpeg(args, true).map_err(err)?;
        let mut options = OpenOptions::new();
        options
            .read(!write)
            .write(write)
            .custom_flags(libc::O_NONBLOCK);
        for _ in 0..500 {
            match options.open(&pipe.path) {
                Ok(file) => {
                    let stream = Fifo {
                        file,
                        session: pipe.session,
                        stop: pipe.stop.clone(),
                    };
                    return Ok((pipe, stream));
                }
                Err(e) if e.raw_os_error() == Some(libc::ENXIO) => {
                    thread::sleep(Duration::from_millis(10))
                }
                Err(e) => return Err(err(e)),
            }
        }
        Err("FFmpegKit FIFO · timeout".into())
    }
    /// Récupère les images RGBA d'une source.
    pub fn reader(args: Vec<String>) -> Result<(Self, Fifo), String> {
        Self::open(args, false)
    }
    /// Envoie les trames composées à l'encodeur.
    pub fn writer(args: Vec<String>, cancel: Arc<AtomicBool>) -> Result<(Self, Fifo), String> {
        let (pipe, mut input) = Self::open(args, true)?;
        // Fermer une tentative ne doit pas annuler le job lors d'une reprise.
        input.stop = cancel;
        Ok((pipe, input))
    }
    /// Attend le muxage final sans bloquer le thread UI.
    pub fn finish(&mut self) -> Result<(), String> {
        for _ in 0..600 {
            let s = plugin().poll_ffmpeg(self.session).map_err(err)?;
            if s.state == "COMPLETED" || s.state == "FAILED" {
                self.finished = true;
                return if s.return_code == Some(0) {
                    Ok(())
                } else {
                    Err(format!(
                        "FFmpegKit {:?} {} {}",
                        s.return_code, s.output, s.failure_stack_trace
                    ))
                };
            }
            thread::sleep(Duration::from_millis(50));
        }
        Err("FFmpegKit · timeout".into())
    }
}
impl Drop for Pipe {
    /// Débloque les deux extrémités, annule la session et supprime uniquement son FIFO.
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if !self.finished && self.session >= 0 {
            let _guard = OpenOptions::new()
                .read(true)
                .write(true)
                .custom_flags(libc::O_NONBLOCK)
                .open(&self.path);
            let _ = plugin().cancel_ffmpeg(self.session);
        }
        let _ = std::fs::remove_file(&self.path);
    }
}
impl Fifo {
    /// Attend le réveil du descripteur sans monopoliser un cœur en cas de contre-pression.
    fn wait(&self, events: i16) {
        use std::os::fd::AsRawFd;
        let mut fd = libc::pollfd {
            fd: self.file.as_raw_fd(),
            events,
            revents: 0,
        };
        unsafe {
            libc::poll(&mut fd, 1, 25);
        }
    }
}
impl Read for Fifo {
    /// Patiente tant que le décodeur est en train d'ouvrir son extrémité.
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        while !self.stop.load(Ordering::Acquire) {
            match self.file.read(buf) {
                Ok(0) => {
                    let s = plugin()
                        .poll_ffmpeg(self.session)
                        .map_err(|e| io::Error::other(err(e)))?;
                    if s.state == "COMPLETED" || s.state == "FAILED" {
                        return Ok(0);
                    }
                    thread::sleep(Duration::from_millis(10));
                }
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => self.wait(libc::POLLIN),
                other => return other,
            }
        }
        Ok(0)
    }
}
thread_local! {
    // L'écriture et le bilan de la tentative restent sur le même thread d'export.
    pub(super) static ENCODER_STALL_MS: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

impl Write for Fifo {
    /// Chaque écriture partielle relance le délai. Une pause du codec ne perd aucun octet.
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let mut blocked = None;
        while !self.stop.load(Ordering::Acquire) {
            match self.file.write(buf) {
                Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                    let elapsed = blocked.get_or_insert_with(Instant::now).elapsed();
                    if elapsed >= Duration::from_secs(5) {
                        let ms = elapsed.as_millis().min(u32::MAX as u128) as u32;
                        ENCODER_STALL_MS.set(ENCODER_STALL_MS.get().max(ms));
                    }
                    if elapsed >= Duration::from_secs(60) {
                        return Err(io::Error::new(io::ErrorKind::TimedOut, "FFmpegKit FIFO write timeout"));
                    }
                    self.wait(libc::POLLOUT);
                }
                other => return other,
            }
        }
        Err(io::Error::other("EXPORT_CANCELLED"))
    }
    /// Le FIFO n'a pas de tampon utilisateur.
    fn flush(&mut self) -> io::Result<()> {
        self.file.flush()
    }
}

/// Reproduit la lecture tardive de FFmpegKit sur un vrai tube non bloquant.
#[cfg(test)]
#[test]
fn fifo_backpressure() {
    use std::os::fd::FromRawFd;
    let mut fds = [0; 2];
    // Chaque extrémité créée par pipe est transférée à un seul fichier.
    let (mut reader, file) = unsafe {
        assert_eq!(libc::pipe(fds.as_mut_ptr()), 0);
        assert_eq!(libc::fcntl(fds[1], libc::F_SETFL, libc::O_NONBLOCK), 0);
        (File::from_raw_fd(fds[0]), File::from_raw_fd(fds[1]))
    };
    let mut fifo = Fifo { file, session: 0, stop: Arc::default() };
    let frame: Vec<_> = (0..4_194_304).map(|i| (i % 251) as u8).collect();
    let consumer = thread::spawn(move || {
        let mut bytes = vec![0; 100];
        reader.read_exact(&mut bytes).unwrap();
        thread::sleep(Duration::from_secs(9));
        reader.read_to_end(&mut bytes).unwrap();
        bytes
    });
    fifo.write_all(&frame).unwrap();
    assert!(ENCODER_STALL_MS.take() >= 5_000);
    assert_eq!(ENCODER_STALL_MS.get(), 0);
    fifo.stop.store(true, Ordering::Release);
    assert_eq!(fifo.write_all(&frame).unwrap_err().to_string(), "EXPORT_CANCELLED");
    drop(fifo);
    assert!(consumer.join().unwrap() == frame);
}

#[derive(Default)]
pub struct AudioMixer;

pub struct Audio(AndroidAudioPlayer, std::cell::Cell<[f32; 2]>);
impl Audio {
    /// Charge le son du clip dans une session dédiée du mixeur Android.
    pub fn new(
        _: &mut AudioMixer,
        clip: &media::Clip,
        time: f64,
        speed: f64,
    ) -> Result<Self, String> {
        let offset = clip.offset + (time - clip.start);
        let player = AndroidAudioPlayer::new()?;
        let sound = Self(player, std::cell::Cell::new([1.; 2]));
        sound.0.load(
            &clip.path,
            (offset * 1000.).round() as i64,
            speed as f32,
            1.,
        )?;
        Ok(sound)
    }
    /// Interroge la position du lecteur Android en secondes.
    pub fn time(&self) -> Result<f64, String> {
        let [position, _, ended] = self.0.state()?;
        if ended != 0 {
            return Err("Media3 end of audio".into());
        }
        Ok(position as f64 / 1000.)
    }
    /// Recale une source secondaire quand son horloge diffère durablement du montage.
    pub fn correct_position(&self, offset: f64) -> Result<(), String> {
        let [position, playing, ended] = self.0.state()?;
        let expected = (offset * 1000.).round() as i64;
        if playing != 0 && ended == 0 && (expected - position).abs() > 75 {
            self.0.seek(expected)?;
        }
        Ok(())
    }
    /// Met à jour les gains du clip seulement lorsqu'ils changent.
    pub fn set_gains(&self, gains: [f32; 2]) -> Result<(), String> {
        if gains != self.1.get() {
            self.0.set_gains(gains)?;
            self.1.set(gains);
        }
        Ok(())
    }
    /// Bascule la lecture du lecteur existant.
    pub fn play(&self, active: bool) -> Result<(), String> {
        if active {
            self.0.play()
        } else {
            self.0.pause()
        }
    }
}
impl Drop for Audio {
    /// Libère Media3 lors d'un changement de source.
    fn drop(&mut self) {
        let _ = self.0.release();
    }
}
