# Project Pulse architecture

```mermaid
flowchart TD
  Fixture["Demo profiles and documented relationship catalog"] --> API["Python loopback server"]
  MCP["Opt-in ZoomInfo MCP search"] --> Snapshot["Private profile snapshot and credit ledger"]
  Snapshot --> API
  Library["Read-only local WAV library"] --> Index["Incremental SQLite index"]
  Index --> API
  API --> UI["Safari network and scenario controls"]
  API --> Audio["Web Audio mixer"]
  UI --> Butterfly["Deterministic Butterfly propagation"]
  Butterfly --> UI
  UI --> Audio
```

## Data dictionary

| Record | Field | Meaning and provenance |
| --- | --- | --- |
| Company | `id`, `name`, `symbol` | Fixture identifier and display labels. |
| Company | `industry` | Demo sector used for the artistic palette. |
| Company | `revenue`, `employees` | Revenue in USD billions and employee count. Fixture values except for a successful private NVIDIA snapshot. |
| Company | `growth`, `intent` | Illustrative growth fraction and intent score from 0 to 1. Null when unavailable. NVIDIA snapshot mode clears both fixture values. |
| Company | `provenance` | Provider, verified company ID, retrieval time and validated revenue or headcount from a cached search. |
| Relationship | from, to, type, evidence | Public disclosure with publisher, summary, URL and publication date when available. The model assigns forward and reverse transmission strength and confidence by relationship type. |
| Sample | path, pack, role, key, BPM, duration, sample rate, loop, RMS, peak | Private index. Key and BPM are filename heuristics. RMS and peak use the first second of supported PCM WAV files. |
| Scenario | magnitude, depth, uncertainty | User-controlled magnitude and uncertainty from 0 to 1, and depth from 1 to 4. |
| Scenario | path, impact, confidence, interval | Strongest absolute path, signed score, product of path confidence values, and heuristic sensitivity band. |
| Refresh | attempt, outcome, reason, estimated usage | Local events for a manual refresh. Start and terminal rows share an attempt ID. Provider confirmation remains unavailable. |

Data Lab reports field coverage over the records the UI is using, including illustrative values. The snapshot card lists only the fields obtained from the provider. A refresh failure leaves the last usable snapshot in place. If the snapshot is missing, unreadable, or unusable, the app uses fixtures.

## Discovery

- Hardware and tools observed on December 9, 2026. Apple M4 Max with 40 GPU cores, 16 logical CPU cores, 48 GiB unified memory and 177 GiB free. Python 3.11.2, Node 26.12.0, npm 11.20.0 and macOS `afinfo`. CPU performance/efficiency split was unavailable in the workspace.
- The source collection for the Drell library contained **19,681 audio files** across **65 top-level folders containing audio**, totaling **176.7 GB** decimal (164.6 GiB). Formats were 19,678 WAV and 3 MP3. Folder labels identify deep house, drum and bass, halftime, trap, ambient, lo-fi hip-hop and future garage. Product descriptions identify additional styles such as trance, dubstep and neuro bass. Folder names are an incomplete genre classification. Pack counts and names are in the local inventory.
- Folder and filename evidence includes bass, synth, pads, drums, guitar and vocals. The default index contains 60 drum one-shots and nine tonal loops. The playable bank selects three drum hits and three matched motifs with bass, pluck and chord loops. The Subterra motifs were verified at 124 BPM in A, C and D minor. Other inspected filenames included explicit 110–170 BPM labels and minor keys such as G-sharp and E.
- ZoomInfo connector exposed company search, firmographic enrichment, account research, lookup and combined intent, news and scoops. Free domain search verified ten company identities. Three requests hit the provider’s rate limit in the initial batch and then succeeded sequentially. No enrichment, redeem, account research, or signal calls were made.
- ZoomInfo estimated credit use was **0 data / 0 AI**. Provider-confirmed consumption was unavailable. Discovery limits were 50 data and 100 AI credits, with project reserves of 500 data and 1,000 AI. The standalone adapter allows only a non-redeeming search, so its paid-operation budget is effectively zero. The app has no automatic provider refresh.
- The original sample vendor’s license permits certain uses in musical compositions and restricts distribution of the raw product and certain resale uses. Use the built-in synth for distributed interactive builds and confirm the license covering any recorded demo that uses commercial samples. [Source license agreement](https://www.zenhiser.com/pages/license-agreement.html)

## Propagation and limitations

The direction is applied once at the origin. Each hop multiplies the previous exposure by a positive relationship weight, a decay of 0.76, and an event coefficient specific to that relationship type. The strongest absolute path determines each account’s relative score. A node cannot repeat within a path. The product of the relationship support weights and the sensitivity slider control the range around that score. The range describes model sensitivity. The model supplies an investigation hypothesis, a sourced path and a discovery question for each account.

The validation shortlist takes up to five accounts with a single-hop path, at least 35 absolute exposure points and a path-support weight of at least 0.82. The remaining accounts are available in the full queue.

## Measurements

| Measurement | Observed |
| --- | --- |
| Discovery index | 60 files analyzed in 30.397 s on the first run. The directory scan and file access are included. |
| Warm index | 0.349 s and zero reprocessed files for the 60-drum subset. |
| Tonal extension | 0.446 s to scan and add nine compatible loops with 60 cached drums. |
| Full analysis | Optional and unmeasured. Crude first-run extrapolation is roughly 2.8 hours at the observed 60-file rate. Filesystem caching, hydration and audio format can change this substantially. |
| Simulation | 0.19–0.21 ms per NVIDIA disruption at depth 4 on the expanded fixture. Three batches of 100 Python calls. |
| Arrangement computation | 0.00007–0.00014 ms per iteration in a warmed Node loop. Includes plan and first pattern construction. Excludes loading and audio rendering. |
| Playback initialization and clipping | Pending Safari checks. The output uses a bounded waveshaper and master attenuation. |
| Live retrieval latency | No standalone calls were made. Provider confirmations and app latency are pending authenticated verification. |
| Cache and reproducibility | Warm index reused all 60 original entries. Automated tests cover repeated plans, repeated simulations and inactive missing-data mappings. |

## Decisions and implementation checklist

- [x] Inventory the sample library and verify the starting company universe through free searches.
- [x] Build the NVIDIA workflow and expand to ten fixture companies, three palettes, comparison and mixer.
- [x] Support eight scenarios, bounded propagation and structured GTM action plans.
- [x] Add a read-only standalone ZoomInfo bridge for manual free refresh, with fixture fallback.
- [x] Add local route and arrangement tests, diagnostic views, architecture and pitch materials.
- [ ] Verify sample playback, pacing, transition and clipping in Safari on the host.
- [ ] Verify standalone ZoomInfo authentication and retention terms using a registered app.
- [x] Show 50 companies in six industries, with a sourced relationship catalog, sector map, and three featured Butterfly scenarios.
- [x] Show snapshots, field coverage, inventory counts and refresh outcomes in Data Lab. Test the free-only lookup contract, the rate-limit path, and recovery when local records are malformed.

Python’s standard library and browser-native JavaScript are enough for the 50-company demo. SQLite persists incremental sample metadata. Native SVG handles the small interactive network. Web Audio schedules, mixes and filters both local WAVs and synth voices in Safari. There is no build system and no model inference dependency.

Full spectral features, automatic genre classification, Monte Carlo simulations, and provider enrichment are outside the implemented MVP. The current sample matcher uses pack, role, exact key, exact source tempo and compatible musical motif. Fixture signal history is illustrative and limited to a handful of company profiles.
