# Project Pulse

**The Living Economy** · See it. Hear it. Simulate it.

Project Pulse turns company intelligence into an adaptive electronic arrangement. Project Butterfly models the impact of a hypothetical event along documented company relationships and shows the evidence behind each path.

## Review the demo

### Watch the walkthrough

[![Project Pulse submission demo preview](docs/demo-preview.jpg)](https://github.com/iamnotdrell/Project-Pulse/releases/download/project-pulse-demo-v1/Project-Pulse-Demo-Corrected.mp4)

[Download the 2:11 narrated MP4](https://github.com/iamnotdrell/Project-Pulse/releases/download/project-pulse-demo-v1/Project-Pulse-Demo-Corrected.mp4) to see Pulse, Butterfly, and Mixer in action and hear the Drell arrangements. Repository access is required.

### Run it locally

From the project directory, launch with Python 3.11 or later.

```sh
python3 app.py --review
```

Open the address printed in Terminal and select **Try the NVIDIA disruption**. Review the Microsoft action plan, compare the audio, and use **Show path on map** to trace the evidence. **Guided demo** walks through the full app, including the mixer. Review mode uses illustrative company metrics and public relationship sources. It includes finished Drell stereo mixes for NVIDIA and Microsoft and uses built-in instruments for other takes. It excludes local sample packs, private ZoomInfo snapshots, and credit-consuming research.

At the default mixer settings, the featured mixes show their individual instrument timelines and the combined waveform. Master controls the stereo mix. Choose another genre, recipe, intensity, or seed to generate a new take with built-in instruments. The NVIDIA disruption preset has a matched Microsoft Before/After pair that switches at the next bar.

The review demo’s scenario, map, and Before/After playback have been checked in desktop Safari, Chrome, and Firefox.

### Review with the complete Drell playback cache

The private [Drell audio release](https://github.com/iamnotdrell/Project-Pulse/releases/tag/drell-audio-v1) provides the full playback catalog as an AAC archive. Download `drell-aac-v1.zip` with an account that has repository access, then run these commands from the checkout.

```sh
python3 -m zipfile -e /path/to/drell-aac-v1.zip .private
python3 app.py --review --audio-cache .private/drell-aac-v1
```

The full cache enables full loops, adaptive generation, and per-track mixing. The standard review command runs immediately with the three finished Drell mixes and built-in instruments.

### Build a cache from local samples

On the machine with the sample library, set `PULSE_SAMPLE_ROOT` as described below and export to a new directory.

```sh
python3 app.py --export-audio .private/demo-audio-v1
python3 app.py --review --audio-cache .private/demo-audio-v1
```

If FFmpeg is installed, `python3 compress_audio.py .private/demo-audio-v1 .private/drell-aac-v1` makes a smaller AAC copy with the same catalog and playback routes. FFmpeg is only needed for encoding.

The cache contains every WAV clip the local playback routes can serve and the ordered audio catalog used for seeded selection. It contains the exact PCM frames delivered by the local server. An extracted cache also works on a machine without the original sample library. Use the same cache without `--review` to keep your workspace's ZoomInfo metrics and seeded arrangements. Review mode uses illustrative company metrics, which can produce different generated arrangements.

Keep the cache out of the repository. The app serves the clips from that directory while the Git checkout supplies the application. Use the cache locally with your licensed library, and distribute a cache only if its assets are cleared for redistribution. With no cache specified, the same checkout runs with built-in audio.

## Run on your Mac

In macOS Terminal, change to the project directory and run:

```sh
python3 -m venv .venv
.venv/bin/python app.py
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765) in your browser. Open **How to use** to start the guided demo, or select **Start audio** to play immediately. The fixture includes 50 companies across six industries and needs Python 3.11 or later. Search by company name or ticker in Pulse, or start with a preset in Butterfly. Node is only used for development checks.

### Use the Drell library

Set `PULSE_SAMPLE_ROOT` to the local folder containing your source sample packs. You can drag the folder from Finder into Terminal after typing `export PULSE_SAMPLE_ROOT=` to insert the escaped path. Then run:

```sh
.venv/bin/python samples.py
.venv/bin/python app.py
```

In **Mixer**, choose House, Lo-fi, EDM, Trap, or Future garage. **Full loop** is the default when local recordings are available. It plays a full mix or music loop as one track, capped at sixteen bars. **Generate** defaults to the **Adaptive Drell library**, using company metrics and the variation seed to select real drum hits, pitched one-shots, and tempo- and key-compatible loops. It discovers these assets from the source pack folders under `PULSE_SAMPLE_ROOT`. The palette menu also offers curated stems and built-in sounds.

Adaptive Generate shows the current section of a 16-bar arrangement, with a second hook, fills and a breakdown. The mixer levels samples and briefly ducks the bass and synth under each kick. Melody loops set the key and tempo when available, and percussion breaks are fitted to the beat. Choose **New take** to hear another seeded arrangement for the same company. Butterfly’s **Before / After** comparison uses the same key, tempo and seed.

Switch between **Sequencer** and **Waveforms** to see step triggers or live audio after track volume, mute, and solo. **Follow company** selects a genre based on the company’s industry. The app binds to loopback and audio files stay on your machine.

The default scan inventories the directory and extracts features for a subset. `samples.py --full` opts into the full WAV feature scan. Commercial audio stays in its existing folder. Generated data lives in the ignored `.private/` directory.

### Connect ZoomInfo

The standalone app uses a separate registered ZoomInfo MCP app. Follow the [ZoomInfo custom app guide](https://gtm.ai/guides/how-to-build-a-custom-mcp-app) and register `http://localhost:8080/callback` as a sign-in redirect URI. Run the one-time refresh in Terminal:

```sh
.venv/bin/python zoominfo.py --sign-in
```

Enter the registered app’s Client ID and Client Secret at the prompts. The Client Secret is hidden. Sign into your ZoomInfo account in the browser tab that opens and review the access shown. ZoomInfo uses the scopes already assigned to the registered MCP app. The CLI exchanges the callback code for an access token using PKCE and uses it for the one-company lookup. The callback listens on loopback only for this sign-in, and the CLI discards credentials and tokens when it exits.

If you already have a test bearer token, use `--prompt-token`, `--clipboard-token` on macOS, or the `PULSE_ZOOMINFO_TOKEN` environment variable. After a successful refresh, start the app with `.venv/bin/python app.py` or reload it if it is already running.

By default the refresh command discovers the live tool schema and makes one non-redeeming NVIDIA search, estimated at zero credits. It saves a private snapshot when it receives usable revenue or headcount. A failed refresh preserves the last usable snapshot. The app uses fixture mode when no usable snapshot is available.

To refresh the full roster, run `.venv/bin/python zoominfo.py --sign-in --all-companies --capture-error`. The roster refresh searches each company's registered domain with `redeem: false`. It verifies matches against a known provider ID when available and otherwise requires an exact domain match. It saves each usable profile as it arrives and preserves previously saved profiles if a request fails or no verified match is returned. The app uses cached ZoomInfo revenue and headcount in roster mode. Unavailable company metrics appear as unavailable.

Open **Full ZoomInfo company profile** in the selected-company panel to inspect cached standard enrichment. These profiles are stored separately from free search snapshots, and free refreshes never repeat paid enrichment. **Peak buyer intent** is the highest ZoomInfo topic score in the 30 days ending on the signal refresh date. In Pulse, **All links** displays the full documented network and **Documented connections** opens the sources for an account. In Butterfly, select any ranked company to see its GTM action plan and open **Evidence and modeled path** for links to those sources. The relationship catalog lives in `data/relationships.json`. The model applies directional transmission weights and confidence to those links.

Select **Custom scenario** to give a run a name, choose an impact direction, or limit propagation to one relationship type. The event template supplies the transmission rules and GTM play. Butterfly shows the settings behind the last successful run and flags edits that have yet to be applied. **Show path on map** isolates the selected account's path with the origin and each hop marked. **Back to scenario map** restores the overview and **Return to action plan** takes you back to the selected account's brief.

**Contacts, intent and signals** shows matched contacts for the 50-company roster. Available work emails, direct work numbers, and LinkedIn profiles appear on the contact list, with the company main number shown separately. Microsoft, Oracle, and Amazon also have topical intent signals and cached ZoomInfo Scoops.

### AI credit pilot

Open **Account research** on Microsoft in Pulse or from the AI chip disruption account plan in Butterfly to view the saved pilot. The AI response used stale filings, so the saved brief includes a check against Microsoft's October 2026 earnings call and links to the source.

To run a new brief, open **Account research**, enter the registered app credentials, and choose **Connect ZoomInfo**. After signing in in the new browser tab, return to Project Pulse. Enter an optional research question, then choose **Run research with AI credits**. The button sends one Account Research query with the selected account, scenario, and question. You can also connect on startup with `.venv/bin/python app.py --research`. The token stays in the server process and is discarded when it exits.

1. Use the free contact, intent, and Scoop search results to select an account and write the question that research needs to answer. Start with Microsoft in the NVIDIA disruption scenario.
2. Run one ZoomInfo **Account Research** query after budget approval. Ask for up to three recent, dated signals, evidence for and against a capacity constraint, the roles that own the decision, and a next action. Record the provider-reported credit change, if available.
3. Compare the research brief with the existing Butterfly plan. Expand to Oracle and Amazon only if the research surfaces corroborating evidence or changes who to approach, what to verify, or how to prioritize the account. Reuse the saved brief until the evidence changes.
4. Use **Contact Research** only after identifying a specific person whose role or remit needs verification. Keep contact enrichment and company-specific signal enrichment in the Data credit budget. Use the provider's live account limits and available spend controls when setting a budget.

Open **Data Lab** to see the latest refresh outcome, cached fields and retrieval time, coverage across the displayed dataset, and estimated credit usage. The app records refreshes locally and keeps paid operations disabled. Provider-confirmed usage and standalone authenticated retrieval still need verification with registered credentials.

If a refresh fails, Terminal shows the request stage and HTTP status when available. On macOS, the adapter uses the OS certificate bundle if Python has no configured CA store. It keeps TLS certificate verification enabled.

For a support-requested retry, run `.venv/bin/python zoominfo.py --sign-in --capture-error`. If the MCP endpoint returns an HTTP error, Terminal prints the saved trace path. Review the trace before sharing it. It contains the MCP request with the bearer token removed, the HTTP status, available request or gateway IDs, and a bounded error message.

To check the connection without running a company search, add `--check-connection`. To test the OAuth endpoints advertised by the MCP server with your existing MCP app credentials, run `.venv/bin/python zoominfo.py --sign-in --mcp-oauth --check-connection --capture-error`. A successful check reports whether company search is available. It leaves the private snapshot and refresh ledger untouched.

HTTP 403 during `initialize` means the session was denied before the app could discover tools or run a company lookup. Check that the custom app and user are entitled to connect directly to ZoomInfo MCP. Connector access and successful app registration alone do not verify standalone access.

## Tests

```sh
.venv/bin/python -m unittest discover -s tests -v
node --test tests/audio.test.mjs
```

Follow the Safari checklist in [Demo and release](docs/demo-and-release.md). The browser walkthrough exercised playback startup, switching to Generate, and the AI chip disruption preset. Safari listening and clipping checks remain open.

- [Architecture, data dictionary and discovery](docs/architecture.md)
- [Competition pitch, 90-second script and release checklist](docs/demo-and-release.md)
