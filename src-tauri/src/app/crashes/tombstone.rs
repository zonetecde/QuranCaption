//! Projection des seuls champs utiles de debuggerd/proto/tombstone.proto (Android 12+).
use prost::Message;
use std::collections::HashMap;

#[derive(Message)]
struct Tombstone {
    #[prost(uint32, tag = "6")]
    tid: u32,
    #[prost(map = "uint32, message", tag = "16")]
    threads: HashMap<u32, Thread>,
}

#[derive(Message, PartialEq)]
struct Thread {
    #[prost(message, repeated, tag = "4")]
    frames: Vec<Frame>,
}

#[derive(Message, PartialEq)]
struct Frame {
    #[prost(uint64, tag = "1")]
    rel_pc: u64,
    #[prost(string, tag = "6")]
    file_name: String,
}

/// Ne garde que le nom de bibliothèque et la position relative du thread en faute.
pub(super) fn describe(bytes: &[u8]) -> Option<(String, Vec<String>)> {
    let report = Tombstone::decode(bytes).ok()?;
    let thread = report.threads.get(&report.tid)?;
    let mut site = None;
    let mut stack = Vec::new();
    for frame in &thread.frames {
        let name = frame.file_name.rsplit(['/', '!']).next()?;
        if !name.starts_with("lib")
            || !name.ends_with(".so")
            || name.len() > 96
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        {
            continue;
        }
        let line = format!("{name}+0x{:x}", frame.rel_pc);
        // abort() seul regrouperait des pannes de pilotes ou d'encodeurs différentes.
        if site.is_none() && !matches!(name, "libc.so" | "libart.so" | "libbase.so" | "liblog.so") {
            site = Some(line.clone());
        }
        stack.push(line);
        if stack.len() == 32 {
            break;
        }
    }
    Some((site.or_else(|| stack.first().cloned())?, stack))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ignore les autres threads, les chemins privés et les données illisibles.
    #[test]
    fn only_faulting_library_offsets_leave_the_device() {
        let mut report = Tombstone {
            tid: 12,
            threads: HashMap::from([(
                12,
                Thread {
                    frames: vec![
                        Frame {
                            rel_pc: 4,
                            file_name: "/system/lib64/libc.so".into(),
                        },
                        Frame {
                            rel_pc: 5,
                            file_name: "/data/private/lib unsafe.so".into(),
                        },
                        Frame {
                            rel_pc: 255,
                            file_name: "/data/app/base.apk!lib/arm64/libcodec.so".into(),
                        },
                    ],
                },
            )]),
        };
        let (site, stack) = describe(&report.encode_to_vec()).unwrap();
        assert_eq!(site, "libcodec.so+0xff");
        assert_eq!(stack, ["libc.so+0x4", "libcodec.so+0xff"]);
        report.tid = 13;
        assert!(describe(&report.encode_to_vec()).is_none());
        assert!(describe(&[0x82, 0x01, 0xff]).is_none());
    }
}
