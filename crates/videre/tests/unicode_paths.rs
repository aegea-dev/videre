//! A folder filter matches a name whatever its Unicode form. exFAT on macOS
//! hands back names decomposed (`o` plus U+0308), while a name typed in a
//! terminal or a query is precomposed, so the two spell one folder with
//! different bytes. CI has no exFAT, so the decomposed name is written
//! directly: APFS and ext4 keep the bytes they are given.

mod common;
use common::TestLibrary;

/// `Gökçe tatil` decomposed: `o` + U+0308 and `c` + U+0327.
const DECOMPOSED: &str = "Go\u{308}kc\u{327}e tatil";
const PRECOMPOSED: &str = "Gökçe tatil";

fn exported(lib: &TestLibrary, filter: &[&str]) -> String {
    let out = lib
        .cmd()
        .args(["export", "--jsonl"])
        .args(filter)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    std::fs::read_to_string(lib.root.join(".videre/hashes.jsonl")).unwrap()
}

fn library() -> TestLibrary {
    assert_ne!(DECOMPOSED, PRECOMPOSED);
    let lib = TestLibrary::new();
    lib.copy_fixture("tiny.jpg", &format!("{DECOMPOSED}/a.jpg"));
    lib.copy_fixture("sample_with_exif.jpg", "Diğer/b.jpg");
    lib.scan();
    lib
}

#[test]
fn a_typed_folder_matches_its_decomposed_name_on_disk() {
    let lib = library();
    let jsonl = exported(&lib, &["--path", PRECOMPOSED]);
    assert!(jsonl.contains("a.jpg"), "{jsonl}");
    assert!(!jsonl.contains("b.jpg"), "{jsonl}");
}

#[test]
fn a_path_query_matches_a_decomposed_name_on_disk() {
    let lib = library();
    let jsonl = exported(&lib, &["--query", &format!("path:\"{PRECOMPOSED}\"")]);
    assert!(jsonl.contains("a.jpg"), "{jsonl}");
    assert!(!jsonl.contains("b.jpg"), "{jsonl}");
}
