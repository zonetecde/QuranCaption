/// Analyse une plage HTTP simple demandée par le lecteur vidéo.
///
/// @param header Valeur éventuelle du header Range.
/// @param file_length Taille totale du fichier.
/// @returns Plage inclusive ou erreur si elle est invalide.
pub(super) fn parse_local_media_range(
    header: Option<&str>,
    file_length: u64,
) -> Result<Option<(u64, u64)>, ()> {
    let Some(range) = header else { return Ok(None) };
    let range = range
        .strip_prefix("bytes=")
        .filter(|value| !value.contains(','))
        .ok_or(())?;
    let (start, end) = range.split_once('-').ok_or(())?;
    let (start, end) = if start.is_empty() {
        let suffix_length = end.parse::<u64>().map_err(|_| ())?;
        if suffix_length == 0 {
            return Err(());
        }
        (file_length.saturating_sub(suffix_length), file_length - 1)
    } else {
        let start = start.parse::<u64>().map_err(|_| ())?;
        let end = if end.is_empty() {
            file_length - 1
        } else {
            end.parse::<u64>().map_err(|_| ())?.min(file_length - 1)
        };
        (start, end)
    };

    if start >= file_length || end < start {
        return Err(());
    }
    Ok(Some((start, end)))
}

/// Vérifie les requêtes initiales, les recherches et les plages hors fichier.
#[test]
fn webview_ranges() {
    assert_eq!(parse_local_media_range(None, 10), Ok(None));
    assert_eq!(
        parse_local_media_range(Some("bytes=2-"), 10),
        Ok(Some((2, 9)))
    );
    assert_eq!(
        parse_local_media_range(Some("bytes=-3"), 10),
        Ok(Some((7, 9)))
    );
    assert!(parse_local_media_range(Some("bytes=10-"), 10).is_err());
}
