//! Paths compared as a person reads them. One name can be spelled in
//! precomposed (NFC) or decomposed (NFD) Unicode: exFAT on macOS hands back
//! `Gökçe` as `o` plus U+0308 and `c` plus U+0327, while the same name typed
//! in a terminal, a query or `--library` is precomposed. A byte comparison
//! sees two folders; these helpers see one.

use std::path::{Component, Path};
use unicode_normalization::UnicodeNormalization;

/// Whether `path` lies under `root`, by whole components, a component
/// matching in either Unicode form. Like `Path::starts_with`, so
/// `/Pictures/2024-old` is not under `/Pictures/2024`.
pub fn starts_with(path: &Path, root: &Path) -> bool {
    let mut parts = path.components();
    root.components()
        .all(|c| parts.next().is_some_and(|p| same_component(p, c)))
}

/// Equal bytes need no normalising, so an ASCII path costs a comparison.
fn same_component(a: Component, b: Component) -> bool {
    if a == b {
        return true;
    }
    match (a, b) {
        (Component::Normal(x), Component::Normal(y)) => match (x.to_str(), y.to_str()) {
            (Some(x), Some(y)) => x.nfc().eq(y.nfc()),
            _ => false,
        },
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn either_form_of_a_name_is_the_same_component() {
        let nfd = Path::new("/disk/Go\u{308}kc\u{327}e/a.jpg");
        assert!(starts_with(nfd, Path::new("/disk/Gökçe")));
        assert!(starts_with(
            Path::new("/disk/Gökçe/a.jpg"),
            Path::new("/disk/Go\u{308}kc\u{327}e")
        ));
        assert!(!starts_with(nfd, Path::new("/disk/Gök")));
        assert!(!starts_with(Path::new("/Işıl"), Path::new("/Işil")));
        assert!(!starts_with(Path::new("/disk"), Path::new("/disk/Gökçe")));
    }
}
