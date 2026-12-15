use super::*;
use rodio::{OutputStream, OutputStreamHandle, Sink, Source};
use std::io::{BufReader, Read};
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

/// Vérifie que le Mac peut ouvrir une session VideoToolbox pour ce format réel.
#[cfg(target_os = "macos")]
fn videotoolbox_available(
    name: &str,
    width: u32,
    height: u32,
    fps: FrameRate,
) -> Result<bool, String> {
    let source = format!("color=size={width}x{height}:rate={fps}");
    let test = command("ffmpeg")?
        .args([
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
            "-allow_sw",
            "0",
            "-f",
            "null",
            "-",
        ])
        .output()
        .map_err(err)?;
    if !test.status.success() {
        log::warn!(
            "{name} unavailable: {}",
            crate::utils::process::sanitize_cmd_error(&test)
        );
    }
    Ok(test.status.success())
}

/// Sélectionne un encodeur effectivement disponible dans ce binaire.
pub fn encoder(
    codec: &str,
    profile: &str,
    width: u32,
    height: u32,
    fps: FrameRate,
) -> Result<Vec<String>, String> {
    use super::encoding::{codec, types::ExportPerformanceProfile};
    let profile = if profile == "max_quality" {
        ExportPerformanceProfile::MaxQuality
    } else {
        ExportPerformanceProfile::Balanced
    };
    let choose = |hardware| {
        if codec == "h265" {
            codec::choose_h265_codec(hardware, width as i32, height as i32, profile)
        } else {
            codec::choose_best_codec(hardware, width as i32, height as i32, profile)
        }
    };
    let selected = choose(true);
    #[cfg(target_os = "macos")]
    let selected = if selected.0.ends_with("_videotoolbox")
        && !videotoolbox_available(&selected.0, width, height, fps)?
    {
        choose(false)
    } else {
        selected
    };
    let (name, options, extra) = selected;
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

/// Publie sans écraser un autre export apparu pendant la composition.
pub fn publish(path: &std::path::Path, out: &str) -> Result<String, String> {
    std::fs::hard_link(path, out).map_err(err)?;
    Ok(out.to_owned())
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
                let local = envelope.local_start + envelope.frame as f64 / 48_000.;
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
pub struct AudioMixer(Option<(OutputStream, OutputStreamHandle)>);

pub struct Audio {
    sink: Sink,
    gains: Arc<[AtomicU32; 2]>,
    clip: Option<Arc<Mutex<media::Clip>>>,
    _pipe: Pipe,
    offset: f64,
}
impl Audio {
    /// Prépare un clip sur la même sortie audio que les autres clips actifs.
    pub fn new(mixer: &mut AudioMixer, clip: &media::Clip, time: f64) -> Result<Self, String> {
        let local_start = time - clip.start;
        let offset = clip.offset + local_start;
        if mixer.0.is_none() {
            mixer.0 = Some(OutputStream::try_default().map_err(|e| format!("audio output: {e}"))?);
        }
        let (_, handle) = mixer.0.as_ref().unwrap();
        let sink = Sink::try_new(handle).map_err(err)?;
        sink.pause();
        let (pipe, input) = Pipe::reader(
            [
                "-v",
                "error",
                "-nostdin",
                "-ss",
                &offset.to_string(),
                "-i",
                &clip.path,
                "-map",
                "0:a:0",
                "-vn",
                "-ac",
                "2",
                "-ar",
                "48000",
                "-f",
                "f32le",
                "-af",
                "apad",
                "pipe:1",
            ]
            .map(String::from)
            .to_vec(),
        )?;
        let gains = Arc::new([1.0f32; 2].map(|v| AtomicU32::new(v.to_bits())));
        let clip = clip
            .has_audio_transition()
            .then(|| Arc::new(Mutex::new(clip.clone())));
        sink.append(Pcm {
            input: BufReader::new(input),
            gains: gains.clone(),
            channel: 0,
            envelope: clip.as_ref().map(|clip| PcmEnvelope {
                clip: clip.clone(),
                local_start,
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
        })
    }
    /// Renvoie la position consommée par le mixeur, avant latence matérielle.
    pub fn time(&self) -> Result<f64, String> {
        if self.sink.empty() {
            return Err("PCM".into());
        }
        Ok(self.offset + self.sink.get_pos().as_secs_f64() * f64::from(self.sink.speed()))
    }
    /// Applique la vitesse de lecture et le volume du clip.
    pub fn settings(&self, speed: f32, gains: [f32; 2]) -> Result<(), String> {
        if self.sink.speed() != speed {
            self.sink.set_speed(speed);
        }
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
