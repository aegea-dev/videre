//! The Hugging Face Hub client every model download goes through.

use anyhow::Context as _;

/// The text rustls-platform-verifier gives when the system has no CA store.
/// hf-hub builds its HTTP client on creation, so this fails even when every
/// model is already cached.
const NO_CA_STORE: &str = "No CA certificates were loaded from the system";

/// A Hub client, or an error that says what to install when the system has
/// no CA certificates.
pub fn client() -> anyhow::Result<hf_hub::HFClientSync> {
    hf_hub::HFClientSync::new()
        .map_err(anyhow::Error::from)
        .map_err(explain)
        .context("init HF Hub client")
}

fn explain(error: anyhow::Error) -> anyhow::Error {
    if format!("{error:#}").contains(NO_CA_STORE) {
        return error.context(
            "the system has no CA certificates, which the model hub client needs \
             even when the models are already downloaded. \
             Install them (Debian and Ubuntu: sudo apt install ca-certificates)",
        );
    }
    error
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_ca_store_says_which_package_to_install() {
        let raw = anyhow::anyhow!(
            "builder error: unexpected error: No CA certificates were loaded from the system"
        )
        .context("HTTP request error");
        let message = format!("{:#}", explain(raw));
        assert!(message.contains("no CA certificates"), "{message}");
        assert!(
            message.contains("sudo apt install ca-certificates"),
            "{message}"
        );
    }

    #[test]
    fn other_failures_keep_their_own_message() {
        let message = format!("{:#}", explain(anyhow::anyhow!("dns error")));
        assert!(message.contains("dns error"), "{message}");
        assert!(!message.contains("ca-certificates"), "{message}");
    }
}
