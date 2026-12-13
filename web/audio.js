const lanes = {
  Semiconductors: 'EDM', 'Cloud platforms': 'Future garage', 'Enterprise software': 'House',
  Automotive: 'Trap', Healthcare: 'Lo-fi', 'Financial services': 'House',
};

const keys = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const hash = (text) => Array.from(text).reduce((n, char) =>
  Math.imul(n ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
const draw = (seed, label) => hash(seed + ':' + label) / 4294967296;
const pick = (pool, seed, label) => pool[Math.floor(draw(seed, label) * pool.length)];
const slot = (asset) => 'instrument/' + asset.id;
const isGenre = (asset, genre) => asset.genre === genre ||
  (genre === 'Future garage' && asset.pack.startsWith('Groova'));

export const companyGenre = (company) => lanes[company.industry] || 'House';

// Measure the playable portion and leave transient headroom for the kick and breaks.
export function sampleLevel(buffer, target = 0.19) {
  let peak = 0;
  let energy = 0;
  let count = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    const end = Math.min(data.length, buffer.sampleRate * 8);
    const stride = Math.max(1, Math.floor(end / 24000));
    for (let i = 0; i < end; i += stride) {
      const sample = data[i];
      peak = Math.max(peak, Math.abs(sample));
      energy += sample * sample;
      count++;
    }
  }
  if (!peak || !count) return 1;
  return Math.min(clamp(target / Math.sqrt(energy / count), 0.45, 1.65), 0.94 / peak);
}

export function compose(company, genre, seed, recipe, palette, library) {
  const resolved = genre || companyGenre(company);
  const recency = company.intelligence?.intent?.[0]?.score;
  const intent = company.intent ?? (recency == null ? null : recency / 100);
  // Similar input values land in the same bins and share timbres and phrases.
  const metrics = [
    company.revenue == null ? 'na' : Math.round(Math.log1p(company.revenue) * 4),
    company.employees == null ? 'na' : Math.round(Math.log1p(company.employees) * 3),
    company.growth == null ? 'na' : Math.round(company.growth * 25),
    intent == null ? 'na' : Math.round(intent * 8),
  ];
  const code = hash([company.industry, resolved, seed, recipe, ...metrics].join('|'));
  const genreAssets = library.filter((asset) => isGenre(asset, resolved));
  const preferredTempo = palette.bpm + (draw(code, 'tempo') - 0.5) * 12 +
    clamp(company.growth ?? 0, -0.2, 0.3) * 24;
  const melodies = genreAssets.filter(({ role, bpm }) =>
    role === 'melody' && Math.abs(Math.log(bpm / preferredTempo)) < 0.23);
  const hook = pick(melodies, code, 'hook');
  const bpm = hook?.bpm ?? Math.round(preferredTempo);
  const root = hook ? 48 + hook.pitch : palette.root;
  const mode = hook?.mode ?? 'minor';
  const nearest = (role) => genreAssets.filter((asset) => asset.role === role);
  const instrument = (role) => pick(nearest(role), code, role);
  const tuned = (role) => {
    const local = nearest(role);
    return pick(local.length ? local : library.filter((asset) => asset.role === role), code, role);
  };
  const texture = pick(nearest('texture').filter((asset) => asset.pitch === root % 12 &&
    asset.mode === mode && asset.bpm === bpm), code, 'texture');
  const breakLoop = pick(nearest('break').filter((asset) => Math.abs(Math.log(asset.bpm / bpm)) < 0.09),
    code, 'break');
  const bassLoop = pick(nearest('bassLoop').filter((asset) => asset.pitch === root % 12 &&
    asset.mode === mode && asset.bpm === bpm), code, 'bassLoop');
  const drum = Object.fromEntries(['kick', 'clap', 'hat', 'perc', 'fx'].map((role) => [role, instrument(role)]));
  return {
    code, bpm, root, key: keys[root % 12] + ' ' + mode, genre: resolved, intent,
    swing: 0.045 + draw(code, 'swing') * (resolved === 'Lo-fi' || resolved === 'Future garage' ? 0.26 : 0.13),
    assets: { ...drum, hook, texture, breakLoop, bassLoop, bassHit: tuned('bassHit'), synthHit: tuned('synthHit') },
  };
}

export function arrangedSteps(plan, bar) {
  const { generation: mix, style } = plan;
  const phrase = bar % 8;
  const response = bar % 16 >= 8;
  const sparse = phrase === 0 || phrase === 6;
  const fill = phrase === 3 || phrase === 7;
  const chance = (label) => draw(mix.code, bar + ':' + label);
  const backbeat = plan.genre === 'Trap' ? [8] : [4, 12];
  if (phrase === 7 && mix.assets.breakLoop) {
    return [[], [0], [], [], mix.assets.texture ? [0] : [], [0], []];
  }
  const decorate = (steps, label, space, chanceOfExtra) => [...new Set([...steps.filter((step) =>
    !sparse || step % 4 === 0 || chance(label + step) > space),
    ...(chance(label) < chanceOfExtra ? [fill ? 15 : [1, 5, 9, 13][Math.floor(chance(label + 'step') * 4)]] : [])])]
    .sort((a, b) => a - b);
  const density = (plan.density ?? 0) * plan.intensity;
  const hook = mix.assets.hook && phrase >= 2 && phrase <= 5;
  const bassLoop = mix.assets.bassLoop && (phrase === 1 || phrase === 6);
  const pressure = plan.scenarioMix;
  const tops = decorate(style.hats, 'tops', 0.45, density + 0.18);
  const changedTops = pressure < 0
    ? tops.filter((step, index) => index % 2 === 0 && (pressure > -0.55 || step % 2 === 0))
    : [...tops, ...(pressure > 0 ? [3, pressure > 0.55 ? 11 : 7] : [])];
  const fillSteps = fill && pressure >= 0 ? [13, 15] : [];
  const kicks = decorate(style.kick, 'kick', 0.45, density * 0.65 + (fill ? 0.28 : 0));
  return [
    response && phrase === 6 ? kicks.filter((step) => step < 8) : kicks,
    [...new Set([...changedTops, ...backbeat, ...fillSteps,
      ...(response && pressure >= 0 && phrase === 5 ? [11, 13, 15] : [])])].sort((a, b) => a - b),
    bassLoop ? [0] : decorate(style.bass, 'bass', 0.48, density * 0.5),
    hook ? (pressure <= -0.55 && phrase === 5 ? [] : [0])
      : bassLoop ? [] : decorate(style.melody, 'synth', 0.66, (plan.layers ?? 0) * 0.55),
    (!hook && !bassLoop && mix.assets.texture && phrase % 2 === 0) || (!mix.assets.texture && sparse) ? [0] : [],
    (Math.abs(plan.impact) > 0.01 || (fill && mix.assets.fx)) ? [12] : [],
    [],
  ];
}

export function sampleVoice(asset, buffers, duration, { offset = 0, rate = 1 } = {}) {
  const sample = asset && slot(asset);
  const buffer = buffers[sample];
  if (!buffer || buffer.duration <= offset + 0.004) return null;
  return { sample, offset, rate, duration: Math.min(duration, (buffer.duration - offset) / rate) };
}

export function arrangedVoices(plan, bar, step, pattern, buffers) {
  const { assets, code, swing } = plan.generation;
  const phrase = bar % 8;
  const beat = 60 / plan.bpm;
  const beatBar = beat * 4;
  const pressure = plan.scenarioMix;
  const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const offset = step % 2 ? beat * swing : 0;
  const velocity = 0.82 + draw(code, 'velocity:' + bar + ':' + step) * 0.34;
  const voice = (track, settings, delay = offset) => ({ track, delay, settings });
  const hit = (role, duration, options) => sampleVoice(assets[role], buffers, duration, options);
  const loop = (role) => {
    const asset = assets[role];
    if (!asset) return null;
    const rate = plan.bpm / asset.bpm;
    const sourceBar = beatBar * rate;
    const bars = Math.max(1, Math.floor(((buffers[slot(asset)]?.duration ?? 0) + 0.025) / sourceBar));
    return hit(role, beatBar, { rate, offset: (bar % bars) * sourceBar });
  };
  const noteRate = (role, midi) => {
    const pitchClass = assets[role]?.pitch ?? midi % 12;
    const offset = ((midi - pitchClass + 6) % 12 + 12) % 12 - 6;
    return 2 ** (offset / 12);
  };
  const voices = [];
  if (pattern[0].includes(step)) voices.push(voice(0, { frequency: 144, slide: 46, duration: 0.20,
    ...hit('kick', plan.genre === 'Trap' ? 0.34 : 0.28), volume: (step % 4 ? 0.38 : 0.57) * velocity }));
  if (pattern[1].includes(step)) {
    const backbeat = plan.genre === 'Trap' ? step === 8 : step % 8 === 4;
    const role = backbeat ? 'clap' : (step % 4 === 1 || step % 4 === 3) && assets.perc ? 'perc' : 'hat';
    const sample = phrase === 7 && assets.breakLoop ? loop('breakLoop') : hit(role, backbeat ? 0.29 : 0.14);
    if (sample || phrase !== 7 || !assets.breakLoop) voices.push(voice(1, {
      noise: true, duration: backbeat ? 0.14 : 0.06, filter: backbeat ? 1400 : 6500,
      ...sample, volume: (phrase === 7 && assets.breakLoop ? 0.64 : backbeat ? 0.29 : 0.17) * velocity,
    }));
  }
  const major = plan.key.endsWith(' major');
  if (pattern[2].includes(step)) {
    const note = plan.root - 12 + (phrase === 5 && step >= 10 ? 7 : bar % 16 >= 8 && phrase === 4 && step >= 10 ? 12 : 0);
    const sample = (phrase === 1 || phrase === 6) && step === 0 && loop('bassLoop') ||
      hit('bassHit', beat * 0.68, { rate: noteRate('bassHit', note) });
    voices.push(voice(2, { frequency: pitch(note), wave: 'triangle', filter: 230, duration: beat * 0.58,
      ...sample, volume: (0.17 + (plan.weight ?? 0) * 0.24 * plan.intensity) * (1 + pressure * 0.64) * velocity }));
  }
  if (pattern[3].includes(step)) {
    const shape = plan.style.shape;
    let interval = shape[(pattern[3].indexOf(step) + bar + code % shape.length) % shape.length];
    if (major && [3, 10].includes(interval)) interval++;
    const note = plan.root + 12 + interval;
    const sample = phrase >= 2 && phrase <= 5 ? loop('hook') : null;
    const endOfResponse = bar % 16 === 13 && sample;
    if (endOfResponse) sample.duration = Math.min(sample.duration, beat * 3);
    voices.push(voice(3, { frequency: pitch(note), wave: plan.wave, duration: beat * 0.58,
      ...(sample ?? hit('synthHit', beat * 0.8, { rate: noteRate('synthHit', note) })),
      filter: (sample ? 4100 + (plan.intent ?? 0) * 8300 : 650 + (plan.intent ?? 0) * 5300) *
        2 ** (pressure * 2.4),
      filterSample: true, volume: (sample ? 0.32 : 0.17) * velocity }));
  }
  if (pattern[4].includes(step)) {
    const sample = loop('texture');
    if (sample) voices.push(voice(4, { ...sample, volume: 0.22 }));
    else for (const interval of [0, major ? 4 : 3, 7]) voices.push(voice(4, {
      frequency: pitch(plan.root + 12 + interval), wave: 'triangle', duration: beatBar * 0.9, volume: 0.023,
    }));
  }
  if (pattern[5].includes(step)) {
    const sample = hit('fx', beat * 1.8);
    const rising = plan.impact >= 0;
    voices.push(voice(5, { noise: true, duration: beat * 0.5,
      ...sample, filterSample: true, filter: rising ? 900 : 6100, filterEnd: rising ? 6100 : 900,
      volume: 0.08 + Math.abs(plan.impact) * 0.12 }));
  }
  return voices;
}

export const tracks = ['Kick', 'Percussion', 'Bass', 'Synth', 'Atmosphere', 'Effects', 'Full loop'];
const palettes = {
  Semiconductors: { genre: 'Melodic techno', bpm: 128, root: 45, key: 'A minor', motif: 'cloudy', wave: 'sawtooth' },
  'Cloud platforms': { genre: 'Progressive house', bpm: 124, root: 48, key: 'C minor', motif: 'lucent', wave: 'triangle' },
  'Enterprise software': { genre: 'Deep house', bpm: 120, root: 50, key: 'D minor', motif: 'velour', wave: 'triangle' },
  Automotive: { genre: 'Trap', bpm: 142, root: 50, key: 'D minor', wave: 'triangle' },
  Healthcare: { genre: 'Lo-fi', bpm: 86, root: 52, key: 'E minor', wave: 'triangle' },
  'Financial services': { genre: 'Deep house', bpm: 122, root: 48, key: 'C minor', motif: 'lucent', wave: 'triangle' },
};
export const genrePalettes = {
  House: { bpm: 124, root: 45, key: 'A minor', wave: 'triangle' },
  'Lo-fi': { bpm: 88, root: 52, key: 'E minor', wave: 'triangle' },
  EDM: { bpm: 136, root: 47, key: 'B minor', wave: 'sawtooth' },
  Trap: { bpm: 150, root: 52, key: 'E minor', wave: 'triangle' },
  'Future garage': { bpm: 133, root: 47, key: 'B minor', wave: 'sawtooth' },
};
// Positions are sixteenth-note steps. Each recipe changes multiple voices.
export const recipes = {
  House: [
    { name: 'Deep groove', kick: [0, 4, 8, 12], hats: [2, 6, 10, 14], bass: [2, 6, 10, 14], melody: [3, 7, 11], shape: [0, 3, 7, 10], padEvery: 4 },
    { name: 'Piano drive', kick: [0, 4, 8, 12], hats: [2, 3, 6, 10, 14, 15], bass: [0, 6, 8, 14], melody: [0, 4, 8, 12], shape: [7, 12, 3, 10], padEvery: 2 },
    { name: 'After-hours shuffle', kick: [0, 4, 8, 12, 15], hats: [3, 6, 11, 14], bass: [1, 5, 9, 13], melody: [2, 5, 10, 15], shape: [0, 7, 3, 12], padEvery: 4 },
  ],
  'Lo-fi': [
    { name: 'Head-nod', kick: [0, 8, 11], hats: [2, 6, 10, 14], bass: [0, 7, 10], melody: [0, 6, 12], shape: [0, 3, 10, 7], padEvery: 2 },
    { name: 'Dusty break', kick: [0, 3, 10, 14], hats: [2, 5, 8, 13, 15], bass: [0, 6, 11, 14], melody: [1, 7, 9, 14], shape: [7, 10, 3, 0], padEvery: 4 },
    { name: 'Late-night keys', kick: [0, 10], hats: [2, 7, 10, 14], bass: [0, 9], melody: [0, 3, 8, 12, 15], shape: [12, 7, 10, 3], padEvery: 1 },
  ],
  EDM: [
    { name: 'Festival drive', kick: [0, 4, 8, 12], hats: [2, 6, 10, 14], bass: [2, 6, 10, 14], melody: [0, 3, 8, 11], shape: [0, 7, 12, 10], padEvery: 4 },
    { name: 'Broken drop', kick: [0, 7, 10, 12], hats: [3, 5, 8, 11, 15], bass: [0, 4, 7, 10, 13], melody: [2, 6, 12, 15], shape: [12, 10, 7, 3], padEvery: 2 },
    { name: 'Melodic build', kick: [0, 4, 8, 12, 14], hats: [2, 6, 9, 10, 13, 15], bass: [0, 6, 8, 14], melody: [0, 4, 7, 10, 14], shape: [3, 7, 10, 12], padEvery: 1 },
  ],
  Trap: [
    { name: 'Half-time 808', kick: [0, 7, 10], hats: [2, 6, 10, 14], bass: [0, 7, 10, 14], melody: [0, 6, 11], shape: [0, 3, 7, 12], padEvery: 4 },
    { name: 'Rolling hats', kick: [0, 3, 10, 13], hats: [2, 4, 5, 6, 7, 10, 12, 13, 14, 15], bass: [0, 3, 10, 13], melody: [1, 7, 14], shape: [7, 3, 10, 0], padEvery: 2 },
    { name: 'Sparse bells', kick: [0, 9], hats: [3, 6, 11, 15], bass: [0, 9, 13], melody: [1, 5, 10, 14], shape: [12, 10, 7, 3], padEvery: 4 },
  ],
  'Future garage': [
    { name: 'Two-step', kick: [0, 6, 11], hats: [2, 5, 10, 14], bass: [0, 6, 11, 14], melody: [3, 7, 11], shape: [0, 3, 7, 10], padEvery: 2 },
    { name: 'Broken shuffle', kick: [0, 3, 9, 14], hats: [2, 5, 7, 10, 13, 15], bass: [1, 6, 10, 14], melody: [1, 5, 9, 15], shape: [10, 7, 3, 12], padEvery: 4 },
    { name: 'Atmospheric step', kick: [0, 7, 10], hats: [3, 6, 11, 15], bass: [0, 8, 13], melody: [0, 8, 13], shape: [12, 7, 10, 3], padEvery: 1 },
  ],
};

const stemTracks = { drums: 1, bass: 2, synth: 3, atmosphere: 4 };
const packSlots = ['kick', 'hat', 'clap', ...Object.keys(stemTracks)];
const stemMixes = [
  { drums: 1, bass: 1, synth: 1, atmosphere: 1 },
  { drums: 1.12, bass: 1.14, synth: 0.86, atmosphere: 0.68 },
  { drums: 0.84, bass: 0.88, synth: 1.15, atmosphere: 1.25 },
];
const stemSections = {
  intro: { label: 'Intro', drums: 0.90, bass: 0.76, synth: 0.80, atmosphere: 1.10, tone: 0.75 },
  groove: { label: 'Full groove', drums: 1, bass: 1, synth: 1, atmosphere: 1, tone: 1 },
  turnaround: { label: 'Turnaround', drums: 0.86, bass: 0.62, synth: 0.86, atmosphere: 1.20, tone: 0.92 },
};
const audioSlots = ['kick', 'hat', 'clap', ...Object.values(palettes).filter(({ motif }) => motif).flatMap(({ motif }) =>
  ['bass', 'synth', 'atmosphere'].map((role) => motif + '-' + role))];
const bound = (number, min = 0, max = 1) => Math.max(min, Math.min(max, number));
const scale = (number, maximum) => number == null ? null : bound(Math.log1p(number) / Math.log1p(maximum));

export function stemSection(bar) {
  const phase = bar % 8;
  if (phase < 2) return stemSections.intro;
  return phase < 7 ? stemSections.groove : stemSections.turnaround;
}

export function arrangement(company, intensity, impact, seed, { genre, pack, recipe = 0, full = false, library,
  comparison = null } = {}) {
  const automatic = palettes[company.industry] ?? palettes.Semiconductors;
  const palette = genrePalettes[genre] ? { ...genrePalettes[genre], genre } : { ...automatic };
  if (pack) Object.assign(palette, { bpm: pack.bpm, root: pack.root, key: pack.key });
  const style = (recipes[genre || automatic.genre] ?? recipes.House)[recipe];
  const weight = scale(company.revenue, 650);
  const layers = scale(company.employees, 1600000);
  const density = company.growth == null ? null : bound(company.growth / 0.30);
  const generation = !full && (comparison || library?.length)
    ? compose(company, genre, seed, recipe, genrePalettes[genre || companyGenre(company)], library ?? [])
    : null;
  const rawIntent = generation?.intent ?? company.intent;
  const intent = rawIntent == null ? null : bound(rawIntent);
  const hash = Array.from(company.id).reduce((value, letter) => Math.imul(value ^ letter.charCodeAt(0), 16777619), seed | 0);
  return {
    ...palette, companyId: company.id, weight, layers, density, intent, impact: comparison === 'before' ? 0 : impact,
    intensity, hash, pack, full, generation, comparison,
    scenarioMix: comparison === 'after' && impact
      ? Math.sign(impact) * bound(Math.sqrt(Math.abs(impact)) * 1.65, 0.18, 1) : 0,
    ...(generation ? { genre: generation.genre, bpm: generation.bpm, root: generation.root, key: generation.key,
      wave: genrePalettes[generation.genre].wave, style: recipes[generation.genre][recipe] } : { style }),
    stems: (pack?.roles ?? []).filter((role) => Object.hasOwn(stemTracks, role)),
    stemMix: stemMixes[recipe] ?? stemMixes[0],
    phraseOffset: 4 * (Math.abs(seed - 42) % 4),
    cutoff: pack?.roles?.includes('synth')
      ? Math.round(3500 + (intent ?? 0) * 8500)
      : Math.round(650 + (intent ?? 0) * 1500),
    variation: Math.abs(hash % 3),
  };
}

export function stepsFor(plan, bar) {
  if (plan.recording) return plan.recording.patterns[bar % plan.recording.patterns.length];
  const change = bar % 4 === 3;
  const accents = (plan.density ?? 0) * plan.intensity + Math.abs(plan.impact) * 0.26 > 0.4;
  if (plan.full) return [[], [], [], [], [], Math.abs(plan.impact) > 0.01 ? [12] : [], [0]];
  if (plan.generation) return arrangedSteps(plan, bar);
  const style = plan.style ?? recipes.House[0];
  const stems = plan.stems ?? [];
  const backbeat = plan.genre === 'Trap' ? [8] : [4, 12];
  const percussion = [...new Set([...style.hats, ...backbeat, ...(accents ? [5, 13] : [])])];
  const synth = [...new Set([...style.melody, ...((plan.layers ?? 0) * plan.intensity > 0.45 ? [10, 14] : [])])];
  return [
    stems.includes('drums') ? [] : style.kick, stems.includes('drums') ? [0] : percussion,
    stems.includes('bass') ? [0] : style.bass, stems.includes('synth') ? [0] : synth,
    stems.includes('atmosphere') || bar % style.padEvery === 0 ? [0] : [],
    Math.abs(plan.impact) > 0.01 ? (change ? [12, 14, 15] : [12]) : [], [],
  ];
}

export class Playback {
  constructor(onStep, onPlan) {
    this.onStep = onStep;
    this.onPlan = onPlan;
    this.samples = {};
    this.sampleLevels = new WeakMap();
    this.voices = new Set();
    this.loading = new Map();
    this.levels = tracks.map(() => ({ volume: 0.8, mute: false, solo: false }));
  }

  connectGraph() {
    this.output = this.context.createGain();
    this.output.gain.value = 0;
    const limiter = this.context.createWaveShaper();
    limiter.curve = Float32Array.from({ length: 4097 }, (_, i) =>
      0.96 * Math.tanh((i / 2048 - 1) * 1.05) / Math.tanh(1.05));
    limiter.oversample = '2x';
    limiter.connect(this.output).connect(this.context.destination);
    const compressor = this.context.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.009;
    compressor.release.value = 0.16;
    compressor.connect(limiter);
    this.analysers = tracks.map(() => {
      const analyser = this.context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.connect(compressor);
      return analyser;
    });
    this.channels = this.analysers.map((analyser) => {
      const gain = this.context.createGain();
      gain.connect(analyser);
      return gain;
    });
    this.ducking = Object.fromEntries([2, 3].map((track) => {
      const gain = this.context.createGain();
      gain.connect(this.channels[track]);
      return [track, gain];
    }));
    this.noise = this.context.createBuffer(1, this.context.sampleRate, this.context.sampleRate);
    let state = 17;
    this.noise.getChannelData(0).forEach((_, index, data) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      data[index] = state / 2147483648 - 1;
    });
  }

  async start(plan, localAudio) {
    if (!this.context) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('Web Audio is unavailable');
      this.context = new Context();
      this.connectGraph();
    }
    // Invoke resume before any sample request to preserve the browser user gesture.
    await this.context.resume();
    await this.prepare(plan, localAudio);
    this.plan = this.playablePlan(plan);
    this.pending = null;
    this.step = 0;
    this.phraseStart = 0;
    this.next = this.context.currentTime + 0.07;
    this.useVolumes();
    this.setVolume(this.volume ?? 0.72);
    this.onPlan(this.plan);
    this.tick();
    this.timer = setInterval(() => this.tick(), 24);
  }

  async prepare(plan, localAudio) {
    const generatedSlots = (mix) => Object.values(mix?.generation?.assets ?? {}).filter(Boolean)
      .map(({ id }) => 'instrument/' + id);
    const slots = plan.recording ? ['rendered/' + plan.recording.id] : plan.generation ? generatedSlots(plan) : plan.pack
      ? (plan.full ? ['full'] : (plan.pack.roles ?? packSlots).filter((role) => role !== 'full'))
        .map((role) => plan.pack.id + '/' + role)
      : localAudio && plan.motif ? audioSlots : [];
    if (Object.keys(this.samples).length > 80) {
      const keep = new Set([...slots, ...generatedSlots(this.plan), ...generatedSlots(this.pending)]);
      Object.keys(this.samples).filter((id) => id.startsWith('instrument/') && !keep.has(id))
        .forEach((id) => delete this.samples[id]);
    }
    await Promise.all(slots.map((slot) => {
      if (this.samples[slot]) return;
      if (!this.loading.has(slot)) {
        const controller = new AbortController();
        const deadline = setTimeout(() => controller.abort(), 7000);
        const load = fetch('/sample/' + slot, { signal: controller.signal }).then(async (response) => {
          if (!response.ok) return;
          const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
          if (slot.startsWith('instrument/')) this.sampleLevels.set(buffer, sampleLevel(buffer));
          this.samples[slot] = buffer;
        }).catch(() => {}).finally(() => {
          clearTimeout(deadline);
          this.loading.delete(slot);
        });
        this.loading.set(slot, load);
      }
      return this.loading.get(slot);
    }));
  }

  playablePlan(plan) {
    if (plan.recording) {
      if (!this.samples['rendered/' + plan.recording.id]) throw new Error('Recorded mix unavailable');
      return plan;
    }
    if (plan.generation) {
      const assets = Object.fromEntries(Object.entries(plan.generation.assets).filter(([, asset]) => {
        const buffer = asset && this.samples['instrument/' + asset.id];
        return buffer && buffer.duration >= (asset.bpm ? 240 / asset.bpm - 0.03 : 0.02);
      }));
      return { ...plan, generation: { ...plan.generation, assets } };
    }
    const minDuration = 240 / plan.bpm - 0.03;
    const hasBar = (role) => this.samples[plan.pack?.id + '/' + role]?.duration >= minDuration;
    if (plan.full && hasBar('full')) return plan;
    const stems = (plan.stems ?? []).filter(hasBar);
    const cutoff = stems.includes('synth') ? plan.cutoff : Math.round(650 + (plan.intent ?? 0) * 1500);
    return { ...plan, full: false, stems, cutoff };
  }

  waveform(track, data) {
    const analyser = this.plan?.recording ? (track === 6 ? this.recordedAnalyser : null) : this.analysers?.[track];
    if (this.timer && analyser) analyser.getFloatTimeDomainData(data);
    else data.fill(0);
  }

  setVolume(value) {
    this.volume = value;
    if (this.output) this.output.gain.setTargetAtTime(value * 0.82, this.context.currentTime, 0.025);
  }

  useVolumes() {
    if (!this.channels) return;
    const visible = (index) => index === 5 || (this.plan.full ? index === 6 :
      index !== 6 && (index !== 0 || !this.plan.stems?.includes('drums')));
    const solo = this.levels.some((level, index) => visible(index) && level.solo);
    this.levels.forEach((level, index) => {
      const gain = !visible(index) || level.mute || (solo && !level.solo) ? 0 : level.volume;
      this.channels[index].gain.setTargetAtTime(gain, this.context.currentTime, 0.025);
    });
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.output?.gain.setTargetAtTime(0, this.context.currentTime, 0.015);
    this.switchRecording(null, 0, this.context.currentTime);
    for (const { gain } of Object.values(this.ducking ?? {})) {
      gain.cancelScheduledValues(this.context.currentTime);
      gain.setValueAtTime(1, this.context.currentTime);
    }
    this.voices.forEach((voice) => voice.stop(this.context.currentTime + 0.07));
  }

  update(plan) {
    if (this.timer) this.pending = this.playablePlan(plan);
    else this.onPlan(plan);
  }

  voice(track, time, { frequency, duration, volume, wave = 'sine', filter, filterEnd, slide, sample, noise = false, rate = 1, offset = 0, filterSample = false,
    duck = false }) {
    const buffer = this.samples[sample];
    const source = buffer || noise ? this.context.createBufferSource() : this.context.createOscillator();
    if (buffer || noise) {
      source.buffer = buffer || this.noise;
      source.playbackRate.value = rate;
    }
    else {
      source.type = wave;
      source.frequency.setValueAtTime(frequency, time);
      if (slide) source.frequency.exponentialRampToValueAtTime(slide, time + 0.11);
    }
    const gain = this.context.createGain();
    const attack = Math.min(duration * 0.25, buffer ? 0.003 : track === 4 ? 0.09 : 0.012);
    const level = volume * (buffer ? this.sampleLevels.get(buffer) ?? 1 : 1);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + attack);
    if (buffer && duration > 1) gain.gain.setValueAtTime(level, time + duration - 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    if (filter && (!buffer || filterSample)) {
      const tone = this.context.createBiquadFilter();
      tone.type = noise ? 'highpass' : 'lowpass';
      tone.frequency.setValueAtTime(filter, time);
      if (filterEnd) tone.frequency.exponentialRampToValueAtTime(filterEnd, time + duration);
      source.connect(tone).connect(gain);
    } else source.connect(gain);
    gain.connect((duck && this.ducking?.[track]) || this.channels[track]);
    this.voices.add(source);
    source.onended = () => this.voices.delete(source);
    if (buffer || noise) source.start(time, offset);
    else source.start(time);
    source.stop(time + duration + 0.02);
  }

  duckForKick(time, plan) {
    const kick = this.levels[0];
    if (!this.ducking || kick.mute || !kick.volume || (!kick.solo && this.levels.some((track) => track.solo))) return;
    const release = 60 / plan.bpm * (plan.genre === 'House' || plan.genre === 'EDM' ? 0.37 : 0.23);
    for (const [track, node] of Object.entries(this.ducking)) {
      const gain = node.gain;
      gain.cancelScheduledValues(time);
      gain.setValueAtTime(1, time);
      gain.linearRampToValueAtTime(1 - (track === '2' ? 0.42 : 0.19) * kick.volume, time + 0.008);
      gain.exponentialRampToValueAtTime(1, time + release);
    }
  }

  scheduleArrangement(plan, bar, step, pattern, time) {
    for (const { track, delay, settings } of arrangedVoices(plan, bar, step, pattern, this.samples)) {
      if (track === 0) this.duckForKick(time + delay, plan);
      this.voice(track, time + delay, { ...settings, duck: true });
    }
  }

  switchRecording(recording, bar, time) {
    if (this.recorded?.id === recording?.id) return;
    if (this.recorded) {
      const { source, gain } = this.recorded;
      gain.gain.setTargetAtTime(0, time, 0.004);
      source.stop(time + 0.02);
      this.recorded = null;
    }
    if (!recording) return;
    if (!this.recordedAnalyser) {
      this.recordedAnalyser = this.context.createAnalyser();
      this.recordedAnalyser.connect(this.output);
    }
    const source = this.context.createBufferSource();
    source.buffer = this.samples['rendered/' + recording.id];
    source.loop = true;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(1, time + 0.008);
    source.connect(gain).connect(this.recordedAnalyser);
    source.start(time, (bar % recording.patterns.length) * source.buffer.duration / recording.patterns.length);
    this.recorded = { id: recording.id, source, gain };
  }

  advance(step, bar, pattern, elapsedBars, time) {
    const generation = this.step++;
    setTimeout(() => { if (this.timer && this.step > generation) this.onStep(step, bar, pattern, elapsedBars); },
      Math.max(0, (time - this.context.currentTime) * 1000));
    this.next += 60 / this.plan.bpm / 4;
  }

  tick() {
    if (this.next < this.context.currentTime) this.next = this.context.currentTime + 0.035;
    while (this.next < this.context.currentTime + 0.105) {
      const step = this.step % 16;
      const bar = Math.floor(this.step / 16) % 16;
      if (step === 0 && this.pending) {
        if (this.pending.pack?.id !== this.plan.pack?.id || this.pending.full !== this.plan.full ||
            this.pending.genre !== this.plan.genre || this.pending.generation?.code !== this.plan.generation?.code ||
            Boolean(this.pending.recording) !== Boolean(this.plan.recording) ||
            (this.pending.recording && this.pending.companyId !== this.plan.companyId)) {
          this.phraseStart = this.step / 16;
        }
        this.plan = this.pending;
        this.pending = null;
        this.useVolumes();
        this.onPlan(this.plan);
      }
      const plan = this.plan;
      const time = this.next;
      const elapsedBars = Math.floor(this.step / 16) - this.phraseStart;
      const pattern = stepsFor(plan, plan.generation || plan.recording ? elapsedBars : bar);
      if (step === 0) this.switchRecording(plan.recording, elapsedBars, time);
      if (plan.recording) {
        this.advance(step, bar, pattern, elapsedBars, time);
        continue;
      }
      if (plan.generation) {
        this.scheduleArrangement(plan, elapsedBars, step, pattern, time);
        this.advance(step, bar, pattern, elapsedBars, time);
        continue;
      }
      const slot = (role) => {
        const id = plan.pack ? plan.pack.id + '/' + role :
          plan.motif ? (['kick', 'clap', 'hat'].includes(role) ? role : plan.motif + '-' + role) : null;
        return this.samples[id] ? id : null;
      };
      const stems = plan.stems ?? [];
      const bass = !plan.pack || stems.includes('bass') ? slot('bass') : null;
      const synth = !plan.pack || stems.includes('synth') ? slot('synth') : null;
      const atmosphere = !plan.pack || stems.includes('atmosphere') ? slot('atmosphere') : null;
      const rate = plan.pack ? 1 : plan.bpm / 124;
      const barSeconds = 240 / plan.bpm;
      const slice = (id, variation = plan.variation) => {
        const sourceBar = barSeconds * rate;
        const bars = Math.max(1, Math.floor((this.samples[id].duration + 0.03) / sourceBar));
        return ((elapsedBars + variation) % bars) * sourceBar;
      };
      const playPhrase = (track, role, volume, variation, filter, filterEnd) => {
        const sample = slot(role);
        const length = this.samples[sample].duration;
        const measuredBars = length / barSeconds;
        const nearestBar = Math.round(measuredBars);
        // Some WAVs miss the nominal phrase length by a few samples or milliseconds.
        const close = Math.abs(measuredBars - nearestBar) < 0.05;
        const bars = Math.max(1, close ? nearestBar : Math.floor(measuredBars));
        const sourceBar = close ? length / bars : barSeconds;
        const phraseBar = (elapsedBars + variation) % bars;
        this.voice(track, time, {
          sample, offset: phraseBar * sourceBar, rate: sourceBar / barSeconds, duration: barSeconds,
          volume, filter, filterEnd, filterSample: true,
        });
      };
      if (plan.full && step === 0) playPhrase(6, 'full', 0.63, 0);
      if (!plan.full && step === 0 && stems.length) {
        const intensity = plan.intensity;
        const section = stemSection(elapsedBars);
        const sectionGain = (role) => 1 + (section[role] - 1) * intensity;
        const tone = (bar) => {
          const toneScale = stemSection(bar).tone;
          return plan.cutoff * bound(1 + (toneScale - 1 + plan.impact * 0.22) * intensity, 0.55, 1.25);
        };
        const volume = {
          drums: 0.52 + (plan.density ?? 0) * 0.14 * intensity,
          bass: 0.18 + (plan.weight ?? 0) * 0.42 * intensity,
          synth: 0.16 + (plan.layers ?? 0) * 0.32 * intensity,
          atmosphere: 0.25,
        };
        for (const role of stems) {
          const isSynth = role === 'synth';
          const level = volume[role] * plan.stemMix[role] * sectionGain(role);
          playPhrase(stemTracks[role], role, level, plan.phraseOffset,
            isSynth ? tone(elapsedBars) : undefined, isSynth ? tone(elapsedBars + 1) : undefined);
        }
      }
      const tonalBank = bass || synth || atmosphere;
      const note = (midi) => 440 * 2 ** ((midi - 69) / 12) * (tonalBank ? rate : 1);
      const major = plan.key?.endsWith(' major');
      const scaleInterval = (interval) => major && (interval === 3 || interval === 10) ? interval + 1 : interval;
      const phraseRoot = plan.root + (tonalBank ? 0 : [0, 0, -4, -2][Math.floor(bar / 4)]);
      const phraseAccent = bar % 8 === 7 ? 1.25 : 1;
      if (pattern[0].includes(step)) this.voice(0, time, { frequency: 144, slide: 47, duration: 0.24, volume: 0.55, sample: slot('kick') });
      if (!stems.includes('drums') && pattern[1].includes(step)) {
        const backbeat = plan.genre === 'Trap' ? step === 8 : step % 8 === 4;
        this.voice(1, time, { duration: backbeat ? 0.135 : 0.065, volume: backbeat ? 0.19 : 0.12,
          filter: backbeat ? 1000 : 7200, sample: slot(backbeat ? 'clap' : 'hat'), noise: true });
      }
      const weight = (0.12 + (plan.weight ?? 0) * 0.23) * (0.6 + 0.4 * plan.intensity);
      if (bass && !stems.includes('bass') && pattern[2].includes(step)) this.voice(2, time, {
        sample: bass, offset: slice(bass) + step * barSeconds * rate / 16, rate,
        duration: Math.min(barSeconds / 4, (16 - step) * barSeconds / 16), volume: weight * 1.45, filter: 350, filterSample: true });
      if (!bass && pattern[2].includes(step)) this.voice(2, time, { frequency: note(phraseRoot - 12),
        wave: 'triangle', filter: 230, duration: plan.genre === 'Trap' ? 0.33 : 0.21, volume: weight });
      if (!stems.includes('synth') && pattern[3].includes(step)) {
        const cutoff = plan.cutoff * (0.9 + 0.12 * (step % 3));
        if (synth) this.voice(3, time, { sample: synth, rate, offset: slice(synth) + step * barSeconds * rate / 16,
          filter: cutoff, filterSample: true, duration: 0.22, volume: 0.23 * phraseAccent });
        else this.voice(3, time, {
          frequency: note(phraseRoot + 12 + scaleInterval((plan.style?.shape ?? [0, 3, 7, 10])[(pattern[3].indexOf(step) + plan.variation + bar) % 4])),
          wave: plan.wave, filter: cutoff, duration: 0.36, volume: 0.09 * phraseAccent });
      }
      if (atmosphere && !stems.includes('atmosphere') && pattern[4].includes(step)) this.voice(4, time, { sample: atmosphere, offset: slice(atmosphere), rate,
        duration: barSeconds, volume: 0.19, filter: 2300, filterSample: true });
      if (!atmosphere && pattern[4].includes(step)) [0, 3, 7].forEach((interval) => this.voice(4, time, {
        frequency: note(phraseRoot + scaleInterval(interval) + 12), wave: 'triangle', duration: 1.85, volume: 0.035 }));
      if (pattern[5].includes(step)) {
        const rising = plan.impact > 0;
        this.voice(5, time, { noise: true, filter: rising ? 1400 : 5300, filterEnd: rising ? 5300 : 1400,
          duration: 0.28, volume: 0.04 + Math.abs(plan.impact) * 0.16 });
      }
      this.advance(step, bar, pattern, elapsedBars, time);
    }
  }
}


// Render the same arrangement graph without the real-time clock or master attenuation.
export async function renderArrangement(plan, bars = 16) {
  const rate = 48000;
  const secondsPerStep = 15 / plan.bpm;
  const playback = new Playback();
  playback.context = new OfflineAudioContext(2, Math.round(rate * secondsPerStep * 16 * bars), rate);
  playback.connectGraph();
  playback.output.gain.value = 1;
  await playback.prepare(plan, true);
  playback.plan = playback.playablePlan(plan);
  playback.useVolumes();
  const patterns = [];
  for (let bar = 0; bar < bars; bar++) {
    const pattern = stepsFor(playback.plan, bar);
    patterns.push(pattern);
    for (let step = 0; step < 16; step++) {
      playback.scheduleArrangement(playback.plan, bar, step, pattern, (bar * 16 + step) * secondsPerStep);
    }
  }
  return { buffer: await playback.context.startRendering(), patterns,
    loaded: Object.keys(playback.plan.generation.assets) };
}
