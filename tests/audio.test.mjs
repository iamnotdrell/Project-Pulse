import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { arrangedVoices, arrangement, genrePalettes, Playback, recipes, sampleLevel, stepsFor } from '../web/audio.js';
import { impactStyle, pathViewBox, scenarioMap, sectorLayout } from '../web/network.js';

const fixture = JSON.parse(await readFile(new URL('../data/fixture.json', import.meta.url)));
const [nvidia, amd, microsoft] = fixture.companies;

test('path focus frames both the scenario origin and selected account', () => {
  const layout = sectorLayout(fixture.companies);
  const path = ['nvda', 'msft'];
  const [x, y, width, height] = pathViewBox(layout, path);
  assert.ok(width < 800);
  assert.ok(height < layout.height);
  for (const id of path) {
    const [px, py] = layout.positions.get(id);
    assert.ok(px > x && px < x + width && py > y && py < y + height);
  }
  assert.deepEqual(pathViewBox(layout, []), [0, 0, 800, layout.height]);
});

test('scenario map defaults to five paths, includes the selected account, and scales signed impacts', () => {
  const rows = Array.from({ length: 8 }, (_, index) => ({
    id: 'account' + index, impact: -(index + 1) / 10, path: ['origin', 'hub', 'account' + index],
    pathDetails: [{ impact: -0.85 }, { impact: -(index + 1) / 10 }],
  }));
  const overview = scenarioMap(rows, rows[0], false, false);
  assert.equal(overview.count, 6);
  assert.equal(overview.edges.size, 7);
  assert.equal(overview.edges.get('account0/hub').impact, -0.1);
  assert.ok(!overview.edges.has('account1/hub'));
  const focused = scenarioMap(rows, rows[0], true, true);
  assert.equal(focused.count, 1);
  assert.equal(focused.edges.size, 2);
  assert.equal(scenarioMap(rows, null, false, true).count, 8);
  assert.ok(impactStyle(-0.85).opacity > impactStyle(-0.1).opacity);
  assert.ok(impactStyle(-0.85).width > impactStyle(-0.1).width);
  assert.deepEqual(impactStyle(-0.5), impactStyle(0.5));
});

test('seeded plan is repeatable, and company data changes the arrangement', () => {
  const plan = arrangement(nvidia, 0.75, 0, 42);
  assert.deepEqual(plan, arrangement(nvidia, 0.75, 0, 42));
  assert.notEqual(plan.hash, arrangement(nvidia, 0.75, 0, 43).hash);
  assert.notEqual(plan.weight, arrangement(amd, 0.75, 0, 42).weight);
  assert.notEqual(plan.genre, arrangement(microsoft, 0.75, 0, 42).genre);
});

test('missing fields are inactive, and Butterfly impact activates effects', () => {
  const broadcom = fixture.companies.find(({ id }) => id === 'avgo');
  const plan = arrangement(broadcom, 0.75, 0, 42);
  assert.equal(plan.density, null);
  assert.equal(plan.intent, null);
  assert.deepEqual(stepsFor(plan, 0)[5], []);
  assert.deepEqual(stepsFor({ ...plan, impact: 0.5 }, 3)[5], [12, 14, 15]);
  assert.deepEqual(stepsFor({ ...plan, impact: 0.5 }, 4)[5], [12]);
});

test('a genre and pack override the palette while retaining company-driven controls', () => {
  const pack = { id: 'lofi-1', bpm: 88, key: 'E minor', root: 52 };
  const plan = arrangement(nvidia, 0.75, 0.4, 42, { genre: 'Lo-fi', pack });
  assert.equal(plan.genre, 'Lo-fi');
  assert.equal(plan.bpm, 88);
  assert.equal(plan.weight, arrangement(nvidia, 0.75, 0.4, 42).weight);
  assert.deepEqual(stepsFor(plan, 0)[0], [0, 8, 11]);
});

test('full loop playback schedules the mix and scenario effects on separate tracks', () => {
  const pack = { id: 'house-1', bpm: 124, key: 'A minor', root: 45 };
  const plan = arrangement(nvidia, 0.75, 0.4, 42, { genre: 'House', pack, full: true });
  const playback = new Playback(() => {}, () => {});
  assert.equal(playback.playablePlan(plan).full, false);
  playback.samples['house-1/full'] = { duration: 8 * 240 / 124 };
  playback.plan = playback.playablePlan(plan);
  playback.context = { currentTime: 0 };
  playback.step = 0;
  playback.phraseStart = 0;
  playback.next = 0.07;
  const voices = [];
  playback.voice = (track, time, settings) => voices.push({ track, settings });
  playback.tick();
  assert.deepEqual(voices.map(({ track }) => track), [6]);
  assert.equal(voices[0].settings.offset, 0);
  playback.step = 12;
  playback.next = 0.07;
  playback.tick();
  assert.deepEqual(voices.map(({ track }) => track), [6, 5]);
  assert.ok(voices[1].settings.filter < voices[1].settings.filterEnd);
  playback.plan = { ...plan, impact: -0.4 };
  playback.step = 12;
  playback.next = 0.07;
  playback.tick();
  assert.ok(voices[2].settings.filter > voices[2].settings.filterEnd);
});

test('Generate keeps recorded stems in phase and uses the recorded groove in place of synthetic drums', () => {
  const roles = ['full', 'drums', 'bass', 'synth', 'atmosphere'];
  const pack = { id: 'house-1', bpm: 124, key: 'A minor', root: 45, roles };
  const plan = arrangement(nvidia, 1, 0, 42, { genre: 'House', pack });
  const playback = new Playback(() => {}, () => {});
  const bar = 240 / pack.bpm;
  for (const role of roles.slice(1)) playback.samples[pack.id + '/' + role] = { duration: 8 * bar };
  assert.deepEqual(stepsFor(playback.playablePlan(plan), 0), [[], [0], [0], [0], [0], [], []]);

  const mixBar = (company, recipe, phraseBar = 1, intensity = 1) => {
    playback.plan = playback.playablePlan(arrangement(company, intensity, 0, 42, { genre: 'House', pack, recipe }));
    playback.context = { currentTime: 0 };
    playback.phraseStart = 3;
    playback.step = (playback.phraseStart + phraseBar) * 16;
    playback.next = 0.07;
    const voices = [];
    playback.voice = (track, time, settings) => voices.push({ track, ...settings });
    playback.tick();
    return voices;
  };
  const voices = mixBar(nvidia, 0);
  assert.deepEqual(voices.map(({ track }) => track), [1, 2, 3, 4]);
  assert.ok(voices.every(({ sample, offset, duration }) => sample !== 'house-1/full' && offset === bar && duration === bar));
  assert.notEqual(voices[1].volume, mixBar(amd, 0)[1].volume);
  assert.notEqual(voices[3].volume, mixBar(nvidia, 2)[3].volume);
  const groove = mixBar(nvidia, 0, 2);
  const turnaround = mixBar(nvidia, 0, 7);
  assert.ok(voices[1].volume < groove[1].volume);
  assert.ok(turnaround[1].volume < groove[1].volume);
  assert.ok(turnaround[3].volume > groove[3].volume);
  assert.equal(voices[2].filterEnd, groove[2].filter);
  assert.deepEqual(mixBar(nvidia, 0, 8).map(({ volume }) => volume), mixBar(nvidia, 0, 0).map(({ volume }) => volume));
  assert.equal(mixBar(nvidia, 0, 7, 0)[1].volume, mixBar(nvidia, 0, 2, 0)[1].volume);
  playback.samples['house-1/drums'] = { duration: 8 * bar - 0.04 };
  const [drums] = mixBar(nvidia, 0);
  assert.equal(drums.offset, bar - 0.005);
  assert.ok(drums.rate < 1);
  delete playback.samples['house-1/drums'];
  assert.deepEqual(stepsFor(playback.playablePlan(plan), 0)[0], [0, 4, 8, 12]);
});

test('waveform reads the analyser during playback and clears when stopped', () => {
  const playback = new Playback(() => {}, () => {});
  const data = new Float32Array(4);
  playback.analysers = [{ getFloatTimeDomainData: (points) => points.fill(0.5) }];
  playback.timer = 1;
  playback.waveform(0, data);
  assert.deepEqual([...data], [0.5, 0.5, 0.5, 0.5]);
  playback.timer = null;
  playback.waveform(0, data);
  assert.deepEqual([...data], [0, 0, 0, 0]);
});

test('sample leveling raises quiet takes, limits hot peaks, and leaves silence finite', () => {
  const buffer = (values) => ({
    numberOfChannels: 1, sampleRate: 44100, getChannelData: () => Float32Array.from(values),
  });
  assert.equal(sampleLevel(buffer([0, 0, 0])), 1);
  assert.ok(sampleLevel(buffer([0.05, -0.05, 0.05])) > 1);
  assert.ok(sampleLevel(buffer([0.8, -0.8, 1])) < 1);
  assert.ok(sampleLevel(buffer([0, 1, ...Array(300).fill(0)])) <= 0.94);
});

test('each selectable genre has three musically distinct recipes', () => {
  assert.ok(Object.hasOwn(genrePalettes, 'EDM'));
  for (const genre of Object.keys(genrePalettes)) {
    const styles = recipes[genre];
    const plans = styles.map((_, recipe) => arrangement(nvidia, 0.75, 0, 42, { genre, recipe }));
    assert.equal(plans.length, 3, genre);
    assert.equal(new Set(plans.map((plan) => plan.style.name)).size, 3, genre);
    assert.equal(new Set(plans.map((plan) => JSON.stringify(stepsFor(plan, 0)))).size, 3, genre);
    assert.equal(new Set(plans.map((plan) => JSON.stringify(plan.style.shape))).size, 3, genre);
  }
});

test('adaptive arrangements use the company metrics for sample selection and section changes', () => {
  const library = [
    ...['kick', 'hat', 'clap', 'perc'].flatMap((role) =>
      Array.from({ length: 12 }, (_, index) => ({ role, id: role + index, genre: 'EDM' }))),
    { role: 'melody', id: 'lead', genre: 'EDM', pitch: 7, mode: 'minor', bpm: 136 },
    { role: 'break', id: 'beat', genre: 'EDM', bpm: 130 },
    { role: 'bassHit', id: 'sub', genre: 'EDM', pitch: 4 },
  ];
  const build = (company, seed = 42) => arrangement(company, 0.75, 0, seed, { library });
  const plan = build(nvidia);
  assert.deepEqual(plan.generation, build({ ...nvidia, id: 'same-metrics' }).generation);
  assert.notEqual(plan.generation.assets.kick.id, build(amd).generation.assets.kick.id);
  assert.notEqual(plan.generation.code, build(nvidia, 43).generation.code);
  assert.equal(plan.key, 'G minor');
  assert.equal(plan.bpm, 136);
  const buffers = Object.fromEntries(library.map(({ id, bpm }) =>
    ['instrument/' + id, { duration: bpm ? 4 * 240 / bpm : 0.4 }]));
  const voices = (bar, step) => arrangedVoices(plan, bar, step, stepsFor(plan, bar), buffers);
  const hook = voices(2, 0).find(({ track }) => track === 3);
  assert.equal(hook.settings.sample, 'instrument/lead');
  const turnaround = voices(7, 0).find(({ track }) => track === 1);
  assert.equal(turnaround.settings.sample, 'instrument/beat');
  assert.equal(turnaround.settings.rate, 136 / 130);
  assert.ok(voices(0, 0).some(({ track, settings }) => track === 0 && settings.sample.startsWith('instrument/kick')));
});

test('Butterfly Before and After keep the same arrangement identity while changing the groove', () => {
  const build = (comparison, impact = 0) => arrangement(nvidia, 0.75, impact, 42, { comparison });
  const before = build('before', -0.35);
  const downside = build('after', -0.35);
  const upside = build('after', 0.35);
  for (const plan of [downside, upside]) {
    assert.equal(plan.bpm, before.bpm);
    assert.equal(plan.key, before.key);
    assert.deepEqual(plan.generation, before.generation);
  }
  assert.equal(before.impact, 0);
  assert.deepEqual(stepsFor(before, 0), stepsFor(build('after'), 0));
  assert.ok(stepsFor(downside, 0)[1].length < stepsFor(before, 0)[1].length);
  assert.ok(stepsFor(upside, 0)[1].length > stepsFor(before, 0)[1].length);
  const firstVoice = (plan, track) => {
    const pattern = stepsFor(plan, 0);
    return arrangedVoices(plan, 0, pattern[track][0], pattern, {}).find((voice) => voice.track === track).settings;
  };
  assert.ok(firstVoice(downside, 2).volume < firstVoice(before, 2).volume);
  assert.ok(firstVoice(upside, 2).volume > firstVoice(before, 2).volume);
  assert.ok(firstVoice(downside, 3).filter < firstVoice(before, 3).filter);
  assert.ok(firstVoice(upside, 3).filter > firstVoice(before, 3).filter);
});

test('every fixture company fits in its sector on the overview', () => {
  const { positions, areas, height } = sectorLayout(fixture.companies);
  assert.equal(areas.length, 6);
  assert.equal(positions.size, 50);
  assert.equal(new Set([...positions.values()].map((point) => point.join())).size, 50);
  for (const company of fixture.companies) {
    const [x, y] = positions.get(company.id);
    const area = areas.find(({ sector }) => sector === company.industry);
    assert.ok(x >= area.x && x <= area.x + area.width);
    assert.ok(y >= area.y && y + 24 <= area.y + area.height && y < height);
  }
});
