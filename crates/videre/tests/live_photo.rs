//! Live Photos: the content identifier a still and its clip share.

mod common;

use common::TestLibrary;

const ID: &str = "5C0D2A1E-8F3B-4E6A-9C71-0D4B2E8A6F13";

/// (file name, live_photo_id) for every row, by name.
fn live_ids(lib: &TestLibrary) -> Vec<(String, Option<String>)> {
    let conn = lib.conn();
    let mut stmt = conn
        .prepare("SELECT path, live_photo_id FROM file_hashes")
        .unwrap();
    let mut rows: Vec<(String, Option<String>)> = stmt
        .query_map([], |r| {
            let path: String = r.get(0)?;
            let name = std::path::Path::new(&path)
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned();
            Ok((name, r.get(1)?))
        })
        .unwrap()
        .map(Result::unwrap)
        .collect();
    rows.sort();
    rows
}

fn some(s: &str) -> Option<String> {
    Some(s.to_string())
}

#[test]
fn scan_reads_the_identifier_from_the_clip_and_the_still() {
    let lib = TestLibrary::new();
    lib.copy_fixture("live_1s.mp4", "Gökçe_canlı.mp4");
    lib.copy_fixture("live_still.jpg", "Gökçe_canlı.jpg");
    lib.copy_fixture("red_1s.mp4", "kısa_klip.mp4");
    lib.copy_fixture("sample_with_exif.jpg", "deniz.jpg");
    lib.scan();
    assert_eq!(
        live_ids(&lib),
        [
            ("Gökçe_canlı.jpg".to_string(), some(ID)),
            ("Gökçe_canlı.mp4".to_string(), some(ID)),
            ("deniz.jpg".to_string(), some("")),
            ("kısa_klip.mp4".to_string(), some("")),
        ]
    );
}

/// A row stored before schema 8 holds NULL; the next scan reads the header,
/// settles every row, and hashes nothing again.
#[test]
fn the_next_scan_fills_old_rows_without_rehashing() {
    let lib = TestLibrary::new();
    lib.copy_fixture("live_1s.mp4", "eski_klip.mp4");
    lib.copy_fixture("sample_with_exif.jpg", "deniz.jpg");
    lib.scan();
    {
        let conn = lib.conn();
        conn.execute(
            "UPDATE file_hashes SET live_photo_id = NULL, hash = 'h_eski_' || rowid",
            [],
        )
        .unwrap();
    }
    lib.scan();
    assert_eq!(
        live_ids(&lib),
        [
            ("deniz.jpg".to_string(), some("")),
            ("eski_klip.mp4".to_string(), some(ID)),
        ]
    );
    let conn = lib.conn();
    let rehashed: i64 = conn
        .query_row(
            "SELECT count(*) FROM file_hashes WHERE hash NOT LIKE 'h_eski_%'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rehashed, 0, "the backfill must not rehash");
}
