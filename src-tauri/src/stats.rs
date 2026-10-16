//! Sampled system stats for the overlay HUD.
//!
//! Sampling runs on its own thread and the command just clones the latest sample, so the
//! IPC call never blocks: sysinfo's refresh walks /proc-equivalents and is far too slow to
//! run inline on a once-a-second poll from the webview.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use sysinfo::{Components, System};

/// How often the sampler thread re-reads the system. sysinfo ignores CPU refreshes closer
/// together than `MINIMUM_CPU_UPDATE_INTERVAL` (200ms), so anything under that is wasted.
const SAMPLE_INTERVAL: Duration = Duration::from_secs(1);

/// Readings outside this band are deviation and calibration sensors rather than absolute
/// temperatures, so they are not shown as one.
const MIN_PLAUSIBLE_CELSIUS: f32 = 10.0;
const MAX_PLAUSIBLE_CELSIUS: f32 = 110.0;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    /// Whole-machine CPU load, 0-100.
    pub cpu_usage: f32,
    /// Bytes.
    pub memory_used: u64,
    /// Bytes.
    pub memory_total: u64,
    /// Hottest plausible sensor reading, or `None` where nothing plausible is readable.
    pub temperature: Option<f32>,
}

/// Latest sample, shared between the sampler thread and the `system_stats` command.
#[derive(Clone)]
pub struct StatsStore(Arc<Mutex<SystemStats>>);

impl StatsStore {
    fn new() -> Self {
        Self(Arc::new(Mutex::new(SystemStats::default())))
    }

    fn snapshot(&self) -> SystemStats {
        // A poisoned lock only means a previous sample panicked mid-write; the last good
        // value is still worth serving rather than taking the overlay down.
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .clone()
    }
}

/// Returns the most recent sample. Called from the webview roughly once a second.
#[tauri::command]
pub fn system_stats(store: tauri::State<'_, StatsStore>) -> SystemStats {
    store.snapshot()
}

/// Starts the background sampler. The returned store must be handed to `manage`.
pub fn start() -> StatsStore {
    let store = StatsStore::new();
    spawn_sampler(store.clone());
    store
}

fn spawn_sampler(store: StatsStore) {
    std::thread::spawn(move || {
        let mut system = System::new_all();
        let mut components = Components::new_with_refreshed_list();

        loop {
            // Sampling before the first sleep would diff two refreshes microseconds apart,
            // which reads as 0% CPU.
            std::thread::sleep(SAMPLE_INTERVAL);

            system.refresh_cpu_all();
            system.refresh_memory();
            components.refresh(true);

            // The sensor list is not all absolute temperatures: on macOS it mixes real die
            // readings with "tdev" deviation and "tcal" calibration values, several of which
            // are negative or meaningless on their own. Filtering to a plausible band and
            // taking the hottest survivor is a best-effort heuristic rather than a
            // calibrated reading, but it reliably lands on a real die temperature.
            let temperature = components
                .iter()
                .filter_map(|component| component.temperature())
                .filter(|celsius| {
                    (MIN_PLAUSIBLE_CELSIUS..=MAX_PLAUSIBLE_CELSIUS).contains(celsius)
                })
                .reduce(f32::max);

            let sample = SystemStats {
                cpu_usage: system.global_cpu_usage(),
                memory_used: system.used_memory(),
                memory_total: system.total_memory(),
                temperature,
            };

            if let Ok(mut latest) = store.0.lock() {
                *latest = sample;
            }
        }
    });
}
