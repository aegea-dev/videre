//! Apple Live Photos: a still and a short clip that share one content
//! identifier.
//!
//! An iPhone writes the identifier into the clip's `moov/meta` keys
//! (`crate::video_meta`) and the still's Apple MakerNote. Measured
//! 2026-11-28: every Live Photo clip in a Google Takeout and an Apple Photos
//! library carried it, and no other video did, so it is the whole rule; a
//! file name or a clip's length is not. No crate parses Apple's MakerNote
//! (nom-exif 3.8, gamut-exif 2.0 and fpexif 0.0.3 hand over its bytes, as
//! kamadak-exif does), hence the small reader below.

use rusqlite::Connection;
use std::collections::{HashMap, HashSet};

/// The content identifier in an Apple MakerNote, as `kamadak-exif` returns
/// its bytes. `None` for any other maker's note, a note without the tag, or
/// one cut short; never panics on malformed input.
pub fn content_id_from_maker_note(note: &[u8]) -> Option<String> {
    const CONTENT_IDENTIFIER: u16 = 0x0011;
    const ASCII: u16 = 2;
    if !note.starts_with(b"Apple iOS\0") || note.get(12..14) != Some(b"MM".as_slice()) {
        return None;
    }
    let be16 = |i: usize| note.get(i..i + 2).map(|b| u16::from_be_bytes([b[0], b[1]]));
    let be32 = |i: usize| {
        note.get(i..i + 4)
            .map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    };
    let count = be16(14)? as usize;
    for k in 0..count {
        let entry = 16 + 12 * k;
        let tag = be16(entry)?;
        if tag != CONTENT_IDENTIFIER {
            continue;
        }
        if be16(entry + 2)? != ASCII {
            return None;
        }
        let len = be32(entry + 4)? as usize;
        let bytes = if len <= 4 {
            note.get(entry + 8..entry + 8 + len)?
        } else {
            let at = be32(entry + 8)? as usize;
            note.get(at..at.checked_add(len)?)?
        };
        let id = std::str::from_utf8(bytes)
            .ok()?
            .trim_end_matches('\0')
            .trim();
        return (!id.is_empty()).then(|| id.to_string());
    }
    None
}

/// Whether a row is a Live Photo clip: it carries an identifier and is a
/// video, by the same routing every command uses. The one definition of the
/// rule; a still with the same identifier is not a clip.
pub fn is_clip(live_photo_id: Option<&str>, mime: Option<&str>, ext: &str) -> bool {
    live_photo_id.is_some_and(|id| !id.is_empty())
        && crate::mime_probe::effective_mime(mime, ext)
            .is_some_and(crate::mime_probe::is_video_mime)
}

/// Hashes of Live Photo clips: video rows that carry an identifier. The
/// query language's `is:live`; a still never matches.
pub fn clip_hashes(conn: &Connection) -> rusqlite::Result<HashSet<String>> {
    let mut stmt = conn.prepare(
        "SELECT hash, live_photo_id, mime, coalesce(ext, '') FROM file_hashes
         WHERE live_photo_id <> ''",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, String>(3)?,
        ))
    })?;
    let mut out = HashSet::new();
    for row in rows {
        let (hash, id, mime, ext) = row?;
        if is_clip(id.as_deref(), mime.as_deref(), &ext) {
            out.insert(hash);
        }
    }
    Ok(out)
}

/// The clip each identifier names: one hash per identifier, the first path
/// when a clip has copies. Computed on every call and never stored, so
/// removing either file ends the pairing with nothing to clean up.
pub fn clips_for(conn: &Connection, ids: &[&str]) -> rusqlite::Result<HashMap<String, String>> {
    // Below the 999-variable limit of older SQLite builds.
    const BATCH: usize = 900;
    let mut best: HashMap<String, (String, String)> = HashMap::new();
    for batch in ids.chunks(BATCH) {
        let marks = vec!["?"; batch.len()].join(",");
        let mut stmt = conn.prepare(&format!(
            "SELECT live_photo_id, path, hash, mime, coalesce(ext, '')
             FROM file_hashes WHERE live_photo_id IN ({marks})"
        ))?;
        let rows = stmt.query_map(rusqlite::params_from_iter(batch.iter()), |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, String>(4)?,
            ))
        })?;
        for row in rows {
            let (id, path, hash, mime, ext) = row?;
            if !is_clip(Some(&id), mime.as_deref(), &ext) {
                continue;
            }
            if best.get(&id).is_none_or(|(p, _)| path < *p) {
                best.insert(id, (path, hash));
            }
        }
    }
    Ok(best.into_iter().map(|(id, (_, hash))| (id, hash)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &[u8] = b"5C0D2A1E-8F3B-4E6A-9C71-0D4B2E8A6F13";

    /// An Apple MakerNote holding one entry, tag 0x0011, as an iPhone lays it out.
    fn apple_note(id: &[u8]) -> Vec<u8> {
        let mut value = id.to_vec();
        value.push(0);
        let mut v = b"Apple iOS\0".to_vec();
        v.extend_from_slice(&1u16.to_be_bytes());
        v.extend_from_slice(b"MM");
        v.extend_from_slice(&1u16.to_be_bytes());
        v.extend_from_slice(&0x0011u16.to_be_bytes());
        v.extend_from_slice(&2u16.to_be_bytes());
        v.extend_from_slice(&(value.len() as u32).to_be_bytes());
        v.extend_from_slice(&32u32.to_be_bytes()); // 16 + 12 + 4
        v.extend_from_slice(&0u32.to_be_bytes()); // next IFD
        v.extend_from_slice(&value);
        v
    }

    #[test]
    fn a_clip_is_a_video_with_an_identifier() {
        assert!(is_clip(Some("5C0D"), Some("video/quicktime"), "mov"));
        assert!(!is_clip(Some("5C0D"), Some("image/jpeg"), "jpg"));
        assert!(!is_clip(Some(""), Some("video/quicktime"), "mov"));
        assert!(!is_clip(None, Some("video/quicktime"), "mov"));
    }

    #[test]
    fn reads_the_identifier_from_an_apple_note() {
        assert_eq!(
            content_id_from_maker_note(&apple_note(ID)).as_deref(),
            Some(std::str::from_utf8(ID).unwrap())
        );
    }

    #[test]
    fn another_makers_note_or_a_short_one_has_none() {
        assert_eq!(
            content_id_from_maker_note(b"Nikon\0\x02\x10\0\0MM\0*"),
            None
        );
        let note = apple_note(ID);
        for cut in [0, 10, 15, 20, 31, 40] {
            assert_eq!(
                content_id_from_maker_note(&note[..cut]),
                None,
                "cut at {cut}"
            );
        }
        assert_eq!(content_id_from_maker_note(&apple_note(b"")), None);
    }

    #[test]
    fn an_entry_count_past_the_end_does_not_panic() {
        let mut note = apple_note(ID);
        note[14] = 0xff;
        note[15] = 0xff;
        // The first entry is still read; nothing past the end is.
        assert!(content_id_from_maker_note(&note).is_some());
        note[16] = 0;
        note[17] = 0x01;
        assert_eq!(content_id_from_maker_note(&note), None);
    }
}
