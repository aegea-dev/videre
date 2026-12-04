use anyhow::{Context, Result};
use ort::session::Session;
use std::path::Path;
use std::path::PathBuf;

const REPO_OWNER: &str = "WePrompt";
const REPO_NAME: &str = "buffalo_l";

/// What the prebuilt ONNX Runtime needs beyond the x86_64 baseline: the
/// library `ort` downloads is compiled for AVX2 (x86-64-v3), and on a CPU
/// without these its own startup dies with "Illegal instruction" before any
/// error can be returned. Measured under qemu: a Sandy Bridge CPU (AVX only)
/// crashed in `onnxruntime::Environment::Initialize`; adding exactly these
/// five made it run; F16C and MOVBE were not needed. Embedding runs on
/// candle, not ONNX Runtime, and is not affected.
const FACE_MODEL_CPU_FEATURES: [(&str, &str); 5] = [
    ("avx2", "AVX2"),
    ("fma", "FMA"),
    ("bmi1", "BMI1"),
    ("bmi2", "BMI2"),
    ("lzcnt", "LZCNT"),
];

/// Refuses to start ONNX Runtime on a CPU it would crash on, with an error
/// that names what is missing. Always passes off x86_64.
pub fn require_supported_cpu() -> Result<()> {
    #[cfg(target_arch = "x86_64")]
    let has = |feature: &str| match feature {
        "avx2" => std::arch::is_x86_feature_detected!("avx2"),
        "fma" => std::arch::is_x86_feature_detected!("fma"),
        "bmi1" => std::arch::is_x86_feature_detected!("bmi1"),
        "bmi2" => std::arch::is_x86_feature_detected!("bmi2"),
        "lzcnt" => std::arch::is_x86_feature_detected!("lzcnt"),
        _ => false,
    };
    #[cfg(not(target_arch = "x86_64"))]
    let has = |_: &str| true;
    cpu_check(has)
}

fn cpu_check(has: impl Fn(&str) -> bool) -> Result<()> {
    let missing: Vec<&str> = FACE_MODEL_CPU_FEATURES
        .iter()
        .filter(|(feature, _)| !has(feature))
        .map(|(_, name)| *name)
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    anyhow::bail!(
        "face recognition needs a CPU with AVX2, FMA, BMI1, BMI2 and LZCNT \
         (Intel since 2013, AMD since 2015); this CPU lacks: {}. \
         Scanning, embedding and search still work.",
        missing.join(", ")
    )
}

/// Builds an ORT `Session` for a face model. Previously ran with ORT's
/// default all-core intra-op thread pool; now takes an explicit
/// `intra_threads` cap since `run_face_pipeline` (pipeline.rs) runs multiple
/// worker threads concurrently, each with its own session, N sessions x
/// "every core" would oversubscribe the machine far worse than the old
/// single-session baseline. Pass a small number (e.g. 2) per worker so N
/// workers x intra_threads stays near the machine's actual core count. The
/// macOS CoreML execution provider was measured (2026-07-23) to give no
/// speedup for these InsightFace models (the SCRFD/ArcFace graphs don't
/// accelerate on CoreML, and it adds a multi-second per-process
/// model-compile cost), so it is intentionally not used. The dominant cost
/// of `videre faces` is SCRFD detection plus per-image loading (HEIC via
/// qlmanage) and, per the pipeline being fully serial until 2026-07-29, a
/// lack of concurrency.
pub fn build_session(model_path: &Path, intra_threads: usize) -> Result<Session> {
    require_supported_cpu()?;
    Session::builder()
        .context("create ort SessionBuilder")?
        .with_intra_threads(intra_threads)
        .map_err(|e| anyhow::anyhow!("set intra-op thread count: {e}"))?
        .commit_from_file(model_path)
        .context("load ONNX model")
}

/// Download (or return cached) SCRFD detector and ArcFace recognizer weights.
/// Uses hf-hub blocking API; downloads ~200 MB on first run into ~/.cache/huggingface/.
pub fn buffalo_l_paths() -> Result<(PathBuf, PathBuf)> {
    let client = crate::hub::client()?;
    let repo = client.model(REPO_OWNER, REPO_NAME);
    let det = repo
        .download_file()
        .filename("det_10g.onnx")
        .send()
        .context("download det_10g.onnx")?;
    let rec = repo
        .download_file()
        .filename("w600k_r50.onnx")
        .send()
        .context("download w600k_r50.onnx")?;
    Ok((det, rec))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_session_errors_on_nonexistent_model_path() {
        // Fails at commit_from_file (file doesn't exist), no network or real
        // model weights needed, so this is a fast, deterministic error-path test.
        let result = build_session(Path::new("/nonexistent/model.onnx"), 1);
        assert!(result.is_err());
    }

    #[test]
    fn a_cpu_missing_face_model_features_is_refused_by_name() {
        let error = cpu_check(|feature| !matches!(feature, "avx2" | "fma"))
            .expect_err("a CPU without AVX2 and FMA cannot run the face models");
        let message = format!("{error:#}");
        assert!(message.contains("this CPU lacks: AVX2, FMA"), "{message}");
        assert!(!message.contains("lacks: AVX2, FMA, "), "{message}");
        assert!(
            message.contains("Scanning, embedding and search still work"),
            "{message}"
        );
    }

    #[test]
    fn a_cpu_with_every_face_model_feature_passes() {
        assert!(cpu_check(|_| true).is_ok());
    }

    #[test]
    fn this_machine_passes_the_face_model_cpu_check() {
        // Development machines and CI runners all have these features, so
        // the real probe must agree; a wrong feature name would fail here.
        require_supported_cpu().expect("this machine runs the face models");
    }
}
