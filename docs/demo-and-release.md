# Competition demo

## Pitch

When an upstream supplier is disrupted, which accounts should a seller investigate first? Project Butterfly uses documented company relationships to rank operational exposure and turns the top accounts into a short validation queue. Project Pulse uses ZoomInfo company data to build a sound for each account. Before and After make the selected account’s modeled change audible.

## 90-second script

| Time | Screen and action | Script |
| --- | --- | --- |
| 0:00–0:15 | From Pulse, select Try the NVIDIA disruption and open the account queue. | “We’re modeling an accelerator supply disruption. Butterfly ranks exposed accounts and gives a seller a five-account validation shortlist.” |
| 0:15–0:40 | Show the NVIDIA → Microsoft path. Click Review action plan. | “Microsoft documents using NVIDIA accelerators in Azure. Before proposing a pilot, I’d verify which rollout depends on them, how much capacity is at risk, and who can approve a switch. If committed capacity covers the rollout, keep it on watch.” |
| 0:40–1:15 | Play Microsoft’s Before and After for one bar each. Keep the exposure and tempo visible. | “Company metrics set the baseline sound. This review build uses illustrative values. The scenario strips back percussion, softens the bass, and darkens the synth. Both versions use the same key, tempo, and seed.” |
| 1:15–1:30 | Open Data Lab and show the source counts and scoring notes. | “The relationship is sourced. The exposure score is a model for deciding where to investigate first.” |

## Safari smoke checklist

1. Run `python3 app.py --review` in Terminal and open the printed address in Safari. Confirm initial NVIDIA selection, 50 companies, and a review mode badge. The network and scenario should work in silence.
2. Select **Start audio**. Listen through four bars in built-in mode and check for audible clipping, unplanned silence or timing drift.
3. Restart with the indexed sample root. Confirm the player shows **Audio direction by Drell** and uses the configured local sounds. In Mixer solo Kick, Bass and Synth separately to verify each voice. Restore all tracks.
4. While playing, select Microsoft or Snowflake on the network. Listen for the tempo and motif change at the next bar.
5. Run the scripted Butterfly scenario. Confirm Microsoft opens as the top account brief. Review the run settings and next research step, select another ranked account, and verify that Show path on map highlights that account’s path. Return to its action plan and compare Before and After.
6. Check stop/restart, volume, mute, solo, keyboard navigation and reduced motion. Record the Safari version and any playback or rendering issue.

## Public release checklist

- [ ] Confirm contest eligibility and submission permission independently.
- [ ] Verify authorized use and retention for any ZoomInfo data shown in a recording or distributed build. Select fixture mode for shareable builds unless authorized.
- [ ] Use built-in audio in distributed builds. Verify the source license for any commercial samples used in recorded Drell arrangements.
- [ ] Inspect the export for secrets, private snapshots, proprietary WAVs, user paths, index data and machine metadata.
- [ ] Verify Safari playback and Butterfly end to end and note measured audio startup and output levels.
- [ ] Review the demo recording and captions before approving any release.
