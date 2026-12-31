use super::*;
use rodio::{OutputStream, OutputStreamHandle, Sink, Source};
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
#[cfg(not(windows))]
use std::sync::OnceLock;

/// Sur Windows, réévalue la disponibilité. Le résolveur met en cache les contrôles de fichiers.
fn command(name: &str) -> Result<Command, String> {
    #[cfg(windows)]
    let path = crate::binaries::resolve_binary(name).ok_or(name)?;
    #[cfg(not(windows))]
    let path = {
        static FFMPEG: OnceLock<Option<String>> = OnceLock::new();
        static PROBE: OnceLock<Option<String>> = OnceLock::new();
        let binary = if name == "ffmpeg" { &FFMPEG } else { &PROBE };
        binary
            .get_or_init(|| crate::binaries::resolve_binary(name))
            .as_ref()
            .ok_or(name)?
    };
    let mut cmd = Command::new(path);
    crate::utils::process::configure_command_no_window(&mut cmd);
    Ok(cmd)
}

/// Sonde la source locale avec le résolveur de binaires.
pub fn probe(args: Vec<String>) -> Result<String, String> {
    let out = command("ffprobe")?.args(args).output().map_err(err)?;
    if !out.status.success() {
        return Err(crate::utils::process::sanitize_cmd_error(&out));
    }
    String::from_utf8(out.stdout).map_err(err)
}

/// Ne laisse pas FFmpeg interpréter une référence réseau ou une option comme un fichier.
pub fn local(path: String) -> Result<String, String> {
    if !std::path::Path::new(&path).is_file() {
        return Err(path);
    }
    Ok(path)
}

pub struct Pipe {
    child: Child,
    errors: Option<thread::JoinHandle<String>>,
}
impl Pipe {
    /// Draine stderr dès le lancement pour que la pression ne bloque jamais le codec.
    fn open(args: Vec<String>, input: bool) -> Result<Self, String> {
        let mut child = command("ffmpeg")?
            .args(args)
            .stdin(if input { Stdio::piped() } else { Stdio::null() })
            .stdout(if input { Stdio::null() } else { Stdio::piped() })
            .stderr(Stdio::piped())
            .spawn()
            .map_err(err)?;
        let mut stderr = child.stderr.take().unwrap();
        let errors = Some(thread::spawn(move || {
            let mut s = String::new();
            let _ = stderr.read_to_string(&mut s);
            s
        }));
        Ok(Self { child, errors })
    }

    /// Lit les octets décodés depuis la sortie standard.
    pub fn reader(args: Vec<String>) -> Result<(Self, ChildStdout), String> {
        let mut p = Self::open(args, false)?;
        let file = p.child.stdout.take().unwrap();
        Ok((p, file))
    }

    /// Alimente l'encodeur sans fichier intermédiaire d'images.
    pub fn writer(args: Vec<String>) -> Result<(Self, ChildStdin), String> {
        let mut p = Self::open(args, true)?;
        let file = p.child.stdin.take().unwrap();
        Ok((p, file))
    }

    /// Attend la finalisation du conteneur après fermeture de stdin.
    pub fn finish(&mut self) -> Result<(), String> {
        let exit = self.child.wait().map_err(err)?;
        let errors = self.errors.take().unwrap().join().unwrap_or_default();
        if exit.success() {
            Ok(())
        } else {
            Err(format!("ffmpeg {exit} {errors}"))
        }
    }
}
impl Drop for Pipe {
    /// Interrompt aussi les lectures bloquées lorsque le lecteur est en pause.
    fn drop(&mut self) {
        if self.errors.is_some() {
            let _ = self.child.kill();
            let _ = self.finish();
        }
    }
}

/// Teste le codec demandé à la résolution et à la cadence de l'export.
fn hardware_available(name: &str, width: u32, height: u32, fps: FrameRate) -> Result<bool, String> {
    let source = format!("color=size={width}x{height}:rate={fps}");
    let mut test = command("ffmpeg")?;
    test.args([
        "-v",
        "error",
        "-nostdin",
        "-f",
        "lavfi",
        "-i",
        &source,
        "-frames:v",
        "1",
        "-c:v",
        name,
        "-pix_fmt",
        "yuv420p",
    ]);
    if name.ends_with("_videotoolbox") {
        test.args(["-allow_sw", "0"]);
    }
    let test = test.args(["-f", "null", "-"]).output().map_err(err)?;
    if !test.status.success() {
        log::warn!(
            "{name} unavailable: {}",
            crate::utils::process::sanitize_cmd_error(&test)
        );
    }
    Ok(test.status.success())
}

/// Retourne le premier encodeur matériel qui réussit le test de l'export.
pub fn hardware_encoder(
    codec: &str,
    width: u32,
    height: u32,
    fps: FrameRate,
) -> Result<Option<String>, String> {
    use super::encoding::codec;
    let prefix = if codec == "h265" { "hevc_" } else { "h264_" };
    for name in codec::probe_hw_encoders() {
        if !name.starts_with(prefix)
            || (name == "h264_nvenc"
                && !codec::supports_h264_nvenc_dimensions(width as i32, height as i32))
        {
            continue;
        }
        if hardware_available(&name, width, height, fps)? {
            return Ok(Some(name));
        }
    }
    Ok(None)
}

/// Sélectionne un encodeur effectivement disponible dans ce binaire.
pub fn encoder(
    codec: &str,
    profile: &str,
    width: u32,
    height: u32,
    fps: FrameRate,
    require_hardware: bool,
    software_fallback: bool,
) -> Result<Vec<String>, String> {
    use super::encoding::{codec, types::ExportPerformanceProfile};
    let profile = if !require_hardware && profile == "max_quality" {
        ExportPerformanceProfile::MaxQuality
    } else {
        ExportPerformanceProfile::Balanced
    };
    let select = if codec == "h265" {
        codec::choose_h265_codec
    } else {
        codec::choose_best_codec
    };
    let mut hardware = None;
    if !software_fallback
        && !cfg!(target_os = "linux")
        && matches!(profile, ExportPerformanceProfile::Balanced)
    {
        hardware = hardware_encoder(codec, width, height, fps)?;
    }
    if require_hardware && hardware.is_none() {
        return Err("GPU encoder unavailable. Select Auto or CPU.".into());
    }
    let (name, options, extra) = select(
        hardware.as_deref(),
        width as i32,
        height as i32,
        fps.rounded(),
        profile,
    );
    log::info!("encoder: {name}, {width}x{height} at {fps} fps");
    let mut args = vec!["-c:v".into(), name];
    if let Some(Some(preset)) = extra.get("preset") {
        args.extend(["-preset".into(), preset.clone()]);
    }
    args.extend(options);
    if let Some(cap) = codec::compute_ffmpeg_thread_cap(profile) {
        args.extend(["-threads".into(), cap.to_string()]);
    }
    args.extend(["-g".into(), (fps.rounded() * 2).to_string()]);
    Ok(args)
}

use std::sync::atomic::{AtomicU32, Ordering};

struct Pcm {
    input: BufReader<ChildStdout>,
    gains: Arc<[AtomicU32; 2]>,
    channel: usize,
    envelope: Option<PcmEnvelope>,
}

struct PcmEnvelope {
    clip: Arc<Mutex<media::Clip>>,
    local_start: f64,
    speed: f64,
    frame: u64,
    gains: [f32; 2],
}

impl Iterator for Pcm {
    type Item = f32;
    /// Lit un échantillon stéréo entrelacé.
    fn next(&mut self) -> Option<f32> {
        let mut bytes = [0; 4];
        self.input.read_exact(&mut bytes).ok()?;
        let gain = if let Some(envelope) = &mut self.envelope {
            if self.channel == 0 {
                let local = envelope.local_start + envelope.frame as f64 * envelope.speed / 48_000.;
                let clip = envelope.clip.lock().unwrap();
                envelope.gains = if local < clip.end - clip.start {
                    clip.gains(local)
                } else {
                    [0.; 2]
                };
                envelope.frame += 1;
            }
            envelope.gains[self.channel]
        } else {
            f32::from_bits(self.gains[self.channel].load(Ordering::Relaxed))
        };
        self.channel ^= 1;
        Some(f32::from_le_bytes(bytes) * gain)
    }
}
impl Source for Pcm {
    /// Le format reste constant pendant la lecture.
    fn current_frame_len(&self) -> Option<usize> {
        None
    }
    /// Le mixeur reçoit deux canaux pour chaque source.
    fn channels(&self) -> u16 {
        2
    }
    /// Cadence de sortie PCM.
    fn sample_rate(&self) -> u32 {
        48000
    }
    /// La durée est déterminée par la sonde vidéo.
    fn total_duration(&self) -> Option<Duration> {
        None
    }
}

#[derive(Default)]
pub struct AudioMixer {
    output: Option<(OutputStream, OutputStreamHandle)>,
    sequential: std::collections::HashMap<String, bool>,
}

impl AudioMixer {
    /// Le xHE-AAC peut produire des pics extrêmes si le décodeur démarre en milieu de flux.
    fn needs_preroll(&mut self, path: &str) -> bool {
        if let Some(&value) = self.sequential.get(path) {
            return value;
        }
        let profile = probe(
            [
                "-v",
                "error",
                "-select_streams",
                "a:0",
                "-show_entries",
                "stream=profile",
                "-of",
                "csv=p=0",
                path,
            ]
            .map(String::from)
            .to_vec(),
        );
        // En cas d’échec de la sonde, privilégier la lecture sûre et réessayer au prochain départ.
        let Ok(profile) = profile else { return true };
        let sequential = profile.trim() == "xHE-AAC";
        self.sequential.insert(path.to_owned(), sequential);
        sequential
    }
}

/// Coupe le PCM avant le changement de tempo pour conserver le temps source du curseur.
fn preview_audio_args(path: &str, offset: f64, speed: f64, sequential: bool) -> Vec<String> {
    let mut args = ["-v", "error", "-nostdin"].map(String::from).to_vec();
    let mut filter = preview_audio_filter(speed);
    if sequential {
        let start = (offset * 48_000.).round() as u64;
        filter =
            format!("aresample=48000,atrim=start_sample={start},asetpts=PTS-STARTPTS,{filter}");
    } else if offset > 0. {
        args.extend(["-ss".into(), offset.to_string()]);
    }
    args.extend(
        [
            "-i", path, "-map", "0:a:0", "-vn", "-ac", "2", "-ar", "48000", "-f", "f32le", "-af",
            &filter, "pipe:1",
        ]
        .map(String::from),
    );
    args
}

/// Ajuste le tempo sans transposer la voix. Chaque étage reste entre 0,5 et 2.
fn preview_audio_filter(mut speed: f64) -> String {
    let mut filter = String::new();
    while speed.is_finite() && speed > 0. && speed != 1. {
        let factor = speed.clamp(0.5, 2.);
        filter.push_str(&format!("atempo={factor},"));
        speed /= factor;
    }
    filter.push_str("apad");
    filter
}

pub struct Audio {
    sink: Sink,
    gains: Arc<[AtomicU32; 2]>,
    clip: Option<Arc<Mutex<media::Clip>>>,
    _pipe: Pipe,
    offset: f64,
    speed: f64,
}
impl Audio {
    /// Prépare un clip sur la même sortie audio que les autres clips actifs.
    pub fn new(
        mixer: &mut AudioMixer,
        clip: &media::Clip,
        time: f64,
        speed: f64,
    ) -> Result<Self, String> {
        let local_start = time - clip.start;
        let offset = clip.offset + local_start;
        let sequential = offset > 0. && mixer.needs_preroll(&clip.path);
        if mixer.output.is_none() {
            mixer.output =
                Some(OutputStream::try_default().map_err(|e| format!("audio output: {e}"))?);
        }
        let (_, handle) = mixer.output.as_ref().unwrap();
        let sink = Sink::try_new(handle).map_err(err)?;
        sink.pause();
        let (pipe, input) =
            Pipe::reader(preview_audio_args(&clip.path, offset, speed, sequential))?;
        let mut input = BufReader::new(input);
        // Attendre le premier bloc hors du rappel audio pour ne pas bloquer le mixeur.
        if sequential && input.fill_buf().map_err(err)?.is_empty() {
            return Err("PCM".into());
        }
        let gains = Arc::new([1.0f32; 2].map(|v| AtomicU32::new(v.to_bits())));
        let clip = clip
            .has_audio_transition()
            .then(|| Arc::new(Mutex::new(clip.clone())));
        sink.append(Pcm {
            input,
            gains: gains.clone(),
            channel: 0,
            envelope: clip.as_ref().map(|clip| PcmEnvelope {
                clip: clip.clone(),
                local_start,
                speed,
                frame: 0,
                gains: [0.; 2],
            }),
        });
        log::info!("audio ready: 48000 Hz, stereo, offset={offset:.3}s");
        Ok(Self {
            sink,
            gains,
            clip,
            _pipe: pipe,
            offset,
            speed,
        })
    }
    /// Renvoie la position consommée par le mixeur, avant latence matérielle.
    pub fn time(&self) -> Result<f64, String> {
        if self.sink.empty() {
            return Err("PCM".into());
        }
        Ok(self.offset + self.sink.get_pos().as_secs_f64() * self.speed)
    }
    /// Applique les gains sans modifier la cadence de sortie.
    pub fn set_gains(&self, gains: [f32; 2]) -> Result<(), String> {
        for (target, gain) in self.gains.iter().zip(gains) {
            target.store(gain.to_bits(), Ordering::Relaxed);
        }
        Ok(())
    }
    /// Refreshes the properties used by the PCM envelope during playback.
    pub fn restyle(&self, clip: &media::Clip) {
        if let Some(active) = &self.clip {
            *active.lock().unwrap() = clip.clone();
        }
    }

    /// Démarre ou suspend le clip dans la sortie commune.
    pub fn play(&self, active: bool) -> Result<(), String> {
        if active {
            self.sink.play()
        } else {
            self.sink.pause()
        }
        Ok(())
    }
}

/// La reprise xHE-AAC doit décoder le début et couper avant atempo, même à vitesse réduite.
#[test]
fn preview_audio_seek() {
    let safe = preview_audio_args("clip.mp4", 10.382036, 0.75, true);
    assert!(!safe.iter().any(|arg| arg == "-ss"));
    assert_eq!(
        safe[safe.len() - 2],
        "aresample=48000,atrim=start_sample=498338,asetpts=PTS-STARTPTS,atempo=0.75,apad"
    );
    let regular = preview_audio_args("clip.mp4", 10.5, 1., false);
    assert_eq!(&regular[3..6], &["-ss", "10.5", "-i"]);
    assert_eq!(regular[regular.len() - 2], "apad");
}

/// Vérifie les vitesses de préécoute, y compris les limites du lecteur.
#[test]
fn preview_tempo_stages() {
    assert_eq!(preview_audio_filter(1.), "apad");
    assert_eq!(preview_audio_filter(0.75), "atempo=0.75,apad");
    assert_eq!(preview_audio_filter(2.), "atempo=2,apad");
    for speed in [0.1, 0.25, 1.5, 3., 5.] {
        let filter = preview_audio_filter(speed);
        let mut tempo = 1.;
        for stage in filter.trim_end_matches(",apad").split(',') {
            let factor = stage
                .strip_prefix("atempo=")
                .unwrap()
                .parse::<f64>()
                .unwrap();
            assert!((0.5..=2.).contains(&factor));
            tempo *= factor;
        }
        assert_eq!(tempo, speed);
    }
}

/// Mesure la fréquence et la durée d'un signal après passage dans le filtre réel de préécoute.
#[test]
#[ignore = "Nécessite FFmpeg dans le PATH"]
fn preview_pitch() {
    for speed in [0.75, 1., 2.] {
        let output = Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=220:sample_rate=48000:duration=3",
                "-af",
                &preview_audio_filter(speed),
                "-t",
                "5",
                "-ac",
                "2",
                "-f",
                "f32le",
                "pipe:1",
            ])
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let samples: Vec<_> = output
            .stdout
            .chunks_exact(8)
            .map(|pair| f32::from_le_bytes(pair[..4].try_into().unwrap()))
            .collect();
        let end = samples.iter().rposition(|v| v.abs() > 0.001).unwrap();
        let seconds = end as f64 / 48_000.;
        let cycles = samples[12000..60000]
            .windows(2)
            .filter(|w| w[0] <= 0. && w[1] > 0.)
            .count();
        println!("{speed}x: {cycles} Hz, {seconds:.3} s");
        assert!((seconds - 3. / speed).abs() < 0.05);
        assert!(cycles.abs_diff(220) <= 1);
    }
}
