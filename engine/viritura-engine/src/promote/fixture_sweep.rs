//! Drift test: `promote_root` must succeed for every MNX fixture.
//!
//! After chunk 11 (model::* dropped Deserialize), there is no "direct
//! deserialize" path to compare against — `promote_root` is the single
//! source of truth.

use std::fs;
use std::path::PathBuf;

use crate::promote::root::promote_root;

fn fixtures_dirs() -> [PathBuf; 2] {
    let mut p = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    p.pop(); // -> engine/
    p.pop(); // -> repo root
    [p.join("mnx/fixtures/notation"), p.join("mnx/scores")]
}

#[test]
fn promote_succeeds_for_all_fixtures() {
    let mut tried = 0usize;
    let mut failures: Vec<(String, String)> = Vec::new();

    for dir in fixtures_dirs() {
        let entries = fs::read_dir(&dir).expect("read MNX corpus directory");
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("mnx") {
                continue;
            }
            tried += 1;
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let bytes = match fs::read(&path) {
                Ok(b) => b,
                Err(e) => {
                    failures.push((name, format!("read: {e}")));
                    continue;
                }
            };
            let value: serde_json::Value = match serde_json::from_slice(&bytes) {
                Ok(v) => v,
                Err(e) => {
                    failures.push((name, format!("json parse: {e}")));
                    continue;
                }
            };
            if let Err(e) = promote_root(value) {
                failures.push((name, format!("promote: {e:?}")));
            }
        }
    }

    assert!(tried > 0, "no MNX fixtures were discovered");
    assert!(
        failures.is_empty(),
        "promote_root failed for {}/{} fixtures:\n{}",
        failures.len(),
        tried,
        failures
            .iter()
            .map(|(n, e)| format!("  {n}: {e}"))
            .collect::<Vec<_>>()
            .join("\n")
    );
}
