import { arrangement, companyGenre, genrePalettes, Playback, recipes, stemSection, stepsFor, tracks } from './audio.js';
import { impactStyle, pathViewBox, relationshipKey, scenarioMap, sectorLayout } from './network.js';

const $ = (id) => document.getElementById(id);
const format = new Intl.NumberFormat('en-US');
const percent = (value) => Math.round(value * 100) + '%';
const signed = (value) => {
  const score = Math.round(Math.abs(value) * 100);
  return score ? (value > 0 ? '+' : '−') + score : '0';
};
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
const colors = {
  Semiconductors: '#bf182a', 'Cloud platforms': '#176486', 'Enterprise software': '#6548a3',
  Automotive: '#9a4e16', Healthcare: '#137366', 'Financial services': '#9c3c70',
};
let layout;
const scenarioPresets = {
  chip: { origin: 'nvda', event: 'Technology disruption', magnitude: '.8', depth: '2', uncertainty: '.35' },
  vehicle: { origin: 'tm', event: 'Demand surge', magnitude: '.7', depth: '3', uncertainty: '.30' },
  health: { origin: 'mdt', event: 'Geographic expansion', magnitude: '.65', depth: '3', uncertainty: '.40' },
};
const views = {
  guide: ['PROJECT PULSE', 'How to use', 'Explore the network, build a sound, and hear what changes.'],
  pulse: ['MARKET INTELLIGENCE / 01', 'The Living Economy', 'See how a market shock could reach your accounts, then hear what changes.'],
  mixer: ['GENERATIVE WORKSTATION / 02', 'Pulse Mixer', 'Inspect the arrangement and hear how each track responds to company data.'],
  butterfly: ['SCENARIO LABORATORY / 03', 'Project Butterfly', 'Trace a hypothetical event through the corporate network and surface accounts to investigate.'],
  data: ['TRANSPARENCY / 04', 'Data Lab', 'Inspect the sources, assumptions and controls behind the experience.'],
};

const demoSteps = [
  { view: 'pulse', action: 'nvda', target: '[data-company="nvda"]', title: 'Select NVIDIA',
    cue: 'Pick NVIDIA on the map to see its company data and connections.' },
  { view: 'mixer', action: 'generate', target: '#generate-mode', title: 'Generate an arrangement',
    cue: 'Choose Generate to turn company data into drums, bass, and synth.' },
  { view: 'mixer', action: 'play', target: '#play', title: 'Start audio', audio: true,
    cue: 'Listen to NVIDIA’s arrangement. You can also follow the demo with audio off.' },
  { view: 'mixer', action: 'waveforms', target: '#wave-view', title: 'Show waveforms',
    cue: 'Switch to Waveforms to see what each track plays.' },
  { view: 'pulse', action: 'msft', target: '[data-company="msft"]', title: 'Select Microsoft',
    cue: 'Pick Microsoft and listen for a different tempo and palette.' },
  { view: 'butterfly', action: 'chip', target: '[data-scenario="chip"]', title: 'Run AI chip disruption',
    cue: 'Run the preset to trace a supply shock through documented company relationships.' },
  { view: 'butterfly', action: 'before', target: '#scenario-before', title: 'Play Before', audio: true,
    cue: 'Play the affected company’s baseline arrangement.' },
  { view: 'butterfly', action: 'after', target: '#scenario-after', title: 'Play After', audio: true,
    cue: 'Once Before is playing, choose After to hear the modeled impact at the same tempo and key.' },
  { view: 'butterfly', action: 'brief', target: '#go-account-brief', title: 'Review action plan',
    cue: 'See what a seller should verify with Microsoft before acting on the modeled impact.' },
  { view: 'butterfly', action: 'path', target: '#show-account-path', title: 'Show the path on the map',
    cue: 'Trace the impact back to NVIDIA. The account brief shows the evidence, who should verify it, and when to advance.' },
];
let demoIndex = -1;
let highlightedDemoControl;
let demoHidesContacts = false;
let state;
let recordings = {};
let selected = 'nvda';
const fixtureSignals = {
  nvda: [['Dec 8', 'AI infrastructure buyer interest'], ['Dec 4', 'Data center expansion activity']],
  amd: [['Dec 7', 'Accelerator evaluation activity']],
  msft: [['Dec 8', 'Cloud capacity planning']],
  snow: [['Dec 6', 'Data platform evaluation activity']],
  tm: [['Dec 7', 'Vehicle supply planning']],
  unh: [['Dec 5', 'Regional care platform planning']],
  jpm: [['Dec 5', 'Risk infrastructure evaluation']],
  v: [['Dec 3', 'Payment platform capacity planning']],
};
let view = 'pulse';
let scenario = [];
let scenarioOrigin;
let scenarioEvent;
let scenarioTitle;
let scenarioMagnitude = 0;
let appliedScenario;
let reviewedAccount;
let pathFocused = false;
let showAllLinks = false;
let showAllScenarioPaths = false;
let researchSelection;
let researchRequest = 0;
let scenarioRequest = 0;
let scenarioController;
let scenarioAudio = null;
let active = false;
let pendingPlayback = false;
let impact = 0;
let sequence = [];
let waveforms = [];
let waveformFrame;
let waveView = false;
let audioSelection = 0;
let generatedGenre = '';
let soundLoading = false;
let fullLoopMode = false;
const playback = new Playback(renderSteps, renderTransport);

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? 'Request failed'), {
    needsConnection: data.needsConnection === true,
  });
  return data;
}

function setOptions(element, items) {
  element.replaceChildren(...items.map(([value, label]) => new Option(label, value)));
}

function plan() {
  const comparison = view === 'butterfly' ? scenarioAudio : null;
  const intensity = Number($('intensity').value);
  const seed = Number($('seed').value);
  const recipe = Number($('mix-recipe').value);
  const synth = arrangement(state.companies.find((company) => company.id === selected),
    intensity, comparison === 'after' ? impact : 0, seed, {
      genre: comparison ? generatedGenre : $('mix-genre').value,
      pack: comparison ? undefined : state.packs.find(({ id }) => id === $(fullLoopMode ? 'mix-loop' : 'mix-pack').value),
      recipe,
      full: !comparison && fullLoopMode,
      library: comparison || (!fullLoopMode && $('mix-pack').value === 'adaptive') ? state.instruments : undefined,
      comparison,
    });
  if (seed !== 42 || recipe !== 0 || intensity !== 0.72 || $('mix-genre').value) return synth;
  const originalDisruption = scenarioOrigin === 'nvda' && scenarioEvent === 'Technology disruption' &&
    impact === recordings['microsoft-after']?.impact;
  const recording = selected === 'nvda' && !comparison ? recordings.nvidia
    : selected === 'msft' && (!comparison || originalDisruption)
      ? recordings[comparison === 'after' ? 'microsoft-after' : 'microsoft-before'] : null;
  return recording ? { ...synth, bpm: recording.bpm, key: recording.key, genre: recording.genre,
    recording, full: false, generation: null } : synth;
}

function renderGraph(focusId) {
  const visible = $('industry').value;
  const byId = Object.fromEntries(state.companies.map((company) => [company.id, company]));
  const matches = filteredCompanies();
  const matching = new Set(matches.map(({ id }) => id));
  const filtering = view === 'pulse' && Boolean(visible || $('company-search').value.trim());
  const allLinks = view === 'pulse' && showAllLinks;
  const scenarioActive = view === 'butterfly' && Boolean(scenarioOrigin);
  const reviewPath = view === 'butterfly' && pathFocused ? reviewedAccount?.path ?? [] : [];
  const focusedPath = reviewPath.length > 1;
  const pathNodes = new Set(reviewPath);
  const modeled = scenarioMap(scenarioActive ? scenario : [], scenarioActive ? reviewedAccount : null,
    focusedPath, showAllScenarioPaths);
  const tone = (impact) => impact < 0 ? 'downside' : impact > 0 ? 'upside' : 'neutral';
  const svg = $('graph');
  svg.setAttribute('viewBox', pathViewBox(layout, reviewPath).join(' '));
  svg.classList.toggle('focused-path', focusedPath);
  svg.classList.toggle('scenario-map', scenarioActive);
  svg.setAttribute('aria-label', focusedPath
    ? 'Modeled path to ' + reviewedAccount.company + ' from ' + reviewedAccount.pathNames[0]
    : 'Interactive corporate network');
  const areas = layout.areas.map(({ sector, x, y, width, height }) =>
    '<g class="sector-area' + (view === 'pulse' && visible && visible !== sector ? ' muted' : '') +
    '" aria-hidden="true" style="--sector:' + colors[sector] + '"><rect x="' + x + '" y="' + y +
    '" width="' + width + '" height="' + height + '" rx="10"/><text x="' + (x + 12) +
    '" y="' + (y + 22) + '">' + escape(sector) + '</text></g>').join('');
  const links = state.edges.flatMap(({ from: left, to: right, type, evidence }) => {
    if (!evidence) return [];
    const exposure = modeled.edges.get(relationshipKey(left, right));
    const near = left === selected || right === selected;
    const sectorLink = view === 'pulse' && visible && byId[left].industry === visible && byId[right].industry === visible;
    if (scenarioActive ? !exposure : !allLinks && !near && !sectorLink) return [];
    const reverse = exposure?.from === right;
    const a = layout.positions.get(reverse ? right : left);
    const b = layout.positions.get(reverse ? left : right);
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const inset = focusedPath ? 17 / distance : 0;
    const x2 = b[0] - (b[0] - a[0]) * inset;
    const y2 = b[1] - (b[1] - a[1]) * inset;
    const path = exposure
      ? 'M ' + a.join(' ') + ' Q ' + (a[0] + x2) / 2 + ' ' +
        ((a[1] + y2) / 2 - Math.min(48, distance * 0.14)) + ' ' + x2 + ' ' + y2
      : 'M ' + a.join(' ') + ' L ' + x2 + ' ' + y2;
    const faded = filtering && !matching.has(left) && !matching.has(right);
    const emphasis = exposure ? impactStyle(exposure.impact) : null;
    const style = emphasis ? '--impact-opacity:' + emphasis.opacity + ';--impact-width:' + emphasis.width : '';
    const description = exposure ? byId[exposure.from].name + ' → ' + byId[exposure.to].name + ' · ' +
      signed(exposure.impact) + ' exposure points at this hop · ' : '';
    return '<path fill="none" class="network-line ' + (exposure ? 'exposure ' + tone(exposure.impact) : near ? 'near' : '') +
      (faded ? ' faded' : '') + '" style="' + style + '" d="' + path + '"' +
      (focusedPath ? ' marker-end="url(#map-arrow-' + tone(exposure.impact) + ')"' : '') + '><title>' +
      escape(description + type + ' · ' + evidence.summary) + '</title></path>';
  }).join('');
  const nodes = Object.values(byId).map(({ id, name, symbol, industry }) => {
    const xy = layout.positions.get(id);
    const current = id === selected;
    const exposure = modeled.nodes.get(id);
    const origin = scenarioActive && id === scenarioOrigin;
    const faded = focusedPath ? !pathNodes.has(id) : filtering && !matching.has(id);
    const step = focusedPath ? reviewPath.indexOf(id) : -1;
    const end = focusedPath && id === reviewedAccount.id;
    const role = origin ? ' · Scenario origin' : end ? ' · Selected account' : step > 0 ? ' · Hop ' + step : '';
    const label = name + role + (exposure === undefined ? '' : ' · ' + signed(exposure) + ' exposure points');
    return '<g role="button" tabindex="' + (faded ? '-1' : '0') + '" aria-label="' + escape(label) +
      '" aria-pressed="' + current + '" data-company="' + id + '" class="node' +
      (current ? ' selected' : '') + (exposure !== undefined ? ' exposure-node ' + tone(exposure) : '') +
      (scenarioActive && !origin && exposure === undefined && !current ? ' map-background' : '') +
      (step >= 0 ? ' path-node' : '') + (origin ? ' path-origin' : end ? ' path-destination' : '') +
      (faded ? ' faded' : '') +
      '" transform="translate(' + xy.join(' ') + ')" style="--color:' + colors[industry] +
      ';--impact-opacity:' + (exposure === undefined ? 0 : impactStyle(exposure).opacity) + '"><title>' + escape(label) +
      '</title><circle class="halo" r="' +
      (current ? 16 : 12) + '"/>' + (end ? '<circle class="path-target-ring" r="15"/>' : '') + '<circle r="' + (current ? 10 : 7) +
      '"/><text y="' + (current ? 24 : 21) + '">' + escape(symbol) + '</text>' +
      (step >= 0 ? '<circle class="path-step" cx="13" cy="-14" r="9"/><text class="path-step-text" x="13" y="-11">' +
        (step === 0 ? 'O' : end ? 'A' : step) + '</text>' : '') + '</g>';
  }).join('');
  const arrow = '<defs>' + ['downside', 'upside', 'neutral'].map((kind) =>
    '<marker id="map-arrow-' + kind + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" ' +
    'markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="' + kind +
    '" d="M 0 0 L 10 5 L 0 10 z"/></marker>').join('') + '</defs>';
  svg.innerHTML = arrow + areas + links + nodes;
  $('map-link-scope').hidden = view !== 'pulse';
  $('map-link-scope').setAttribute('aria-pressed', allLinks);
  $('relationship-key').hidden = scenarioActive;
  $('impact-key').hidden = !scenarioActive || !modeled.edges.size;
  $('scenario-path-scope').hidden = !scenarioActive || focusedPath || scenario.length <= 5;
  $('scenario-path-scope').setAttribute('aria-pressed', showAllScenarioPaths);
  $('clear-map-path').hidden = !focusedPath;
  $('return-account-brief').hidden = !focusedPath;
  $('graph-caption').textContent = focusedPath
    ? 'Selected account: ' + reviewedAccount.company + ' · Origin: ' + reviewedAccount.pathNames[0] +
      ' · ' + (reviewPath.length - 1) + (reviewPath.length === 2 ? ' hop' : ' hops')
    : scenarioActive ? 'Showing ' + modeled.count + ' of ' + scenario.length + ' affected account paths'
    : allLinks ? state.edges.length + ' documented links' + (filtering ? ' · ' + matches.length + ' matching companies' : '')
    : filtering ? matches.length + ' matching companies'
      : 'Showing links for the selected company';
  if (focusId) svg.querySelector('[data-company="' + focusId + '"]')?.focus({ preventScroll: true });
  if (demoSteps[demoIndex]?.view === view) highlightDemoControl();
}

const profileSections = {
  'Company overview': ['name', 'website', 'domain', 'type', 'ticker', 'foundedYear', 'businessModel',
    'industry', 'primaryIndustry', 'industries', 'primaryIndustryCode', 'primarySubIndustryCode', 'industryCodes'],
  'Headquarters and footprint': ['street', 'city', 'state', 'zipCode', 'country', 'metroArea', 'location',
    'locationCount', 'locationMatch', 'phone', 'domainList', 'socialMediaUrls', 'logo'],
  'Workforce and financials': ['employeeCount', 'employeeRange', 'employeeCountByDepartment', 'revenue',
    'revenueRange', 'departmentBudgets', 'companyFunding', 'recentFundingAmount', 'recentFundingDate', 'totalFundingAmount'],
  'Corporate structure and status': ['id', 'parentId', 'parentName', 'ultimateParentId', 'ultimateParentName',
    'ultimateParentRevenue', 'ultimateParentEmployees', 'subUnitType', 'subUnitIndustries', 'companyStatus',
    'companyStatusDate', 'isDefunct', 'numberOfContactsInZoomInfo', 'createdDate', 'lastUpdatedDate',
    'certificationDate', 'certified', 'matchStatus', 'warnings'],
};

function profileLabel(key) {
  const label = key.replace(/([a-z])([A-Z])/g, '$1 $2');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function profileText(value) {
  if (Array.isArray(value)) return value.map(profileText).filter(Boolean).join(' · ');
  if (value && typeof value === 'object') {
    return Object.entries(value).map(([key, entry]) => profileLabel(key) + ' ' + profileText(entry)).join(', ');
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value == null ? '' : String(value);
}

function renderEnrichment(enrichment) {
  if (!enrichment) return '';
  const { profile, retrievedAt } = enrichment;
  const sections = Object.entries(profileSections).map(([name, keys]) => {
    const rows = keys.map((key) => {
      const value = profile[key];
      const display = ['revenue', 'ultimateParentRevenue', 'recentFundingAmount', 'totalFundingAmount'].includes(key)
        && value !== '' && value != null && Number.isFinite(Number(value))
        ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(value))
        : profileText(value);
      return [key, display];
    }).filter(([, value]) => value);
    if (!rows.length) return '';
    return '<h3>' + name + '</h3><dl>' + rows.map(([key, value]) =>
      '<div><dt>' + escape(profileLabel(key)) + '</dt><dd>' + escape(value) + '</dd></div>'
    ).join('') + '</dl>';
  }).join('');
  return '<details class="company-enrichment"><summary>Full ZoomInfo company profile</summary>' +
    '<div class="profile-content"><p>Retrieved ' + escape(new Date(retrievedAt).toLocaleString()) + '</p>' +
    (profile.description ? '<p>' + escape(profile.description) + '</p>' : '') + sections + '</div></details>';
}

function renderCompany() {
  const company = state.companies.find((entry) => entry.id === selected);
  const value = (amount, transform) => amount == null ? 'Unavailable' : transform(amount);
  const fields = [
    ['Revenue', value(company.revenue, (amount) => '$' + format.format(amount) + 'B')],
    ['Employees', value(company.employees, (amount) => format.format(amount))],
    ['Employee growth', value(company.growth, percent)],
    [company.provenance ? 'Peak buyer intent (30 days)' : 'Buyer intent', value(company.intent, percent)],
  ];
  $('detail').innerHTML = '<div class="label">SELECTED COMPANY</div><h2>' + escape(company.name) +
    '</h2><p class="tag">' + escape(company.symbol + ' / ' + company.industry) + '</p><dl>' +
    fields.map(([name, amount]) => '<div><dt>' + name + '</dt><dd>' + escape(amount) + '</dd></div>').join('') +
    '</dl><p>' + (company.provenance
      ? escape(company.provenance.provider) + ' · ' + escape(company.provenance.retrievedAt) + ' · curated palette category'
      : state.mode === 'live' ? 'ZoomInfo metrics unavailable for this company.'
        : 'Illustrative fixture values for the audio and scenario demo.') + '</p>' + researchButton(company) +
    renderEnrichment(company.enrichment) + renderIntelligence(company) + renderConnections(company.id);
}

function researchButton(company, scenario = false) {
  if (demoHidesContacts) return '';
  if (!company?.provenance) return '';
  return '<button class="research-button" type="button" data-research-company="' + escape(company.id) + '"' +
    (scenario ? ' data-scenario-research' : '') + '>Account research</button>';
}

function appendResearchInline(parent, text) {
  const inline = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`/gi;
  let offset = 0;
  for (const match of text.matchAll(inline)) {
    parent.append(text.slice(offset, match.index));
    const [, label, url, bold, emphasis, code] = match;
    const element = document.createElement(url ? 'a' : bold ? 'strong' : emphasis ? 'em' : 'code');
    if (url) {
      element.href = url;
      element.target = '_blank';
      element.rel = 'noopener noreferrer';
    }
    element.textContent = label ?? bold ?? emphasis ?? code;
    parent.append(element);
    offset = match.index + match[0].length;
  }
  parent.append(text.slice(offset));
}

function renderResearchBody(text) {
  const body = document.createElement('div');
  body.className = 'research-body';
  const lines = String(text ?? '').replace(/\\([#*_.&[\]()\-])/g, '$1').split(/\r?\n/);
  const addBlock = (tag, content, parent = body) => {
    const block = document.createElement(tag);
    appendResearchInline(block, content);
    parent.append(block);
  };
  let paragraph = [];
  let list;
  const flush = () => {
    if (paragraph.length) addBlock('p', paragraph.join('\n'));
    paragraph = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const item = /^(?:(\d+)\.\s+|[-*+]\s+)(.+)$/.exec(line);
    if (heading || !line || /^-{3,}$/.test(line)) {
      flush();
      list = undefined;
      if (heading) addBlock('h' + Math.min(6, Math.max(3, heading[1].length + 1)), heading[2]);
    } else if (item) {
      flush();
      const type = item[1] ? 'ol' : 'ul';
      if (list?.localName !== type) {
        list = document.createElement(type);
        if (item[1] && Number(item[1]) !== 1) list.start = Number(item[1]);
        body.append(list);
      }
      addBlock('li', item[2], list);
    } else {
      list = undefined;
      paragraph.push(line);
    }
  }
  flush();
  return body;
}

function displayResearch({ brief, enabled }) {
  const panel = $('research-brief');
  const status = $('research-status');
  panel.replaceChildren();
  status.textContent = brief ? '' : 'No saved brief for this account and context.';
  if (brief) {
    const meta = document.createElement('p');
    meta.className = 'research-meta';
    meta.textContent = brief.source + ' · ' + new Date(brief.retrievedAt).toLocaleDateString();
    const context = document.createElement('p');
    context.textContent = brief.context
      ? 'Scenario: ' + brief.context.event + ' at ' + brief.context.originName + ' · ' + brief.context.direction
      : 'General account brief';
    const validation = document.createElement('p');
    validation.className = 'research-validation';
    validation.textContent = brief.validation;
    const body = renderResearchBody(brief.body);
    panel.append(meta, context, validation);
    if (brief.question) {
      const question = document.createElement('p');
      question.textContent = 'Research question: ' + brief.question;
      panel.append(question);
    }
    panel.append(body);
    const links = document.createElement('ul');
    links.className = 'source-list';
    const inlineUrls = new Set([...body.querySelectorAll('a')].map((link) => link.href));
    for (const source of brief.sources ?? []) {
      if (!/^https:\/\//i.test(source.url ?? '')) continue;
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = source.url;
      if (inlineUrls.has(link.href)) continue;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = source.title;
      item.append(link);
      links.append(item);
    }
    if (links.childElementCount) panel.append(links);
  }
  setResearchAccess(enabled);
}

function setResearchAccess(enabled) {
  $('connect-account-research').hidden = enabled;
  $('research-question-label').hidden = !enabled;
  $('run-account-research').hidden = !enabled;
  $('run-account-research').disabled = !enabled;
  $('research-credit-note').textContent = enabled
    ? 'Run one new ZoomInfo Account Research query for this selection. AI credit use varies by query.'
    : 'Use the ProjectPulseDemo client credentials to open your ZoomInfo sign-in. Connecting uses no AI credits.';
}

async function openResearch(button) {
  const company = state.companies.find(({ id }) => id === button.dataset.researchCompany);
  if (!company) return;
  const selection = { company: company.id };
  if (button.hasAttribute('data-scenario-research') && reviewedAccount?.id === company.id && scenarioEvent) {
    Object.assign(selection, { origin: scenarioOrigin, event: scenarioEvent,
      direction: reviewedAccount.impact < 0 ? 'downside' : reviewedAccount.impact > 0 ? 'upside' : 'neutral' });
  }
  researchSelection = selection;
  const version = ++researchRequest;
  $('research-title').textContent = company.name;
  $('research-status').textContent = 'Loading saved brief…';
  $('research-brief').replaceChildren();
  $('research-credit-note').textContent = '';
  $('connect-account-research').hidden = true;
  $('research-question-label').hidden = true;
  $('research-question').value = '';
  $('run-account-research').hidden = true;
  $('run-account-research').disabled = true;
  $('research-dialog').showModal();
  try {
    const result = await request('/api/account-research?' + new URLSearchParams(selection));
    if (version === researchRequest) displayResearch(result);
  } catch {
    if (version === researchRequest) $('research-status').textContent =
      'Account research could not load. Restart Project Pulse to load the current server.';
  }
}

async function connectAccountResearch(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  if (submit.disabled || !researchSelection) return;
  const version = ++researchRequest;
  const selection = { ...researchSelection };
  const data = Object.fromEntries(new FormData(form));
  form.elements.clientSecret.value = '';
  submit.disabled = true;
  $('research-status').textContent = 'Complete ZoomInfo sign-in in the new tab, then return here.';
  try {
    await request('/api/account-research/connect', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await request('/api/account-research?' + new URLSearchParams(selection));
    if (version === researchRequest) displayResearch(result);
  } catch (error) {
    if (version === researchRequest) $('research-status').textContent = error.message;
  } finally {
    submit.disabled = false;
  }
}

async function runAccountResearch() {
  const run = $('run-account-research');
  if (run.disabled || !researchSelection) return;
  const version = ++researchRequest;
  run.disabled = true;
  $('research-status').textContent = 'ZoomInfo is researching this account…';
  try {
    const data = await request('/api/account-research', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...researchSelection, question: $('research-question').value, confirmCreditUse: true }) });
    if (version === researchRequest) displayResearch(data);
  } catch (error) {
    if (version === researchRequest) {
      $('research-status').textContent = error.message;
      setResearchAccess(!error.needsConnection);
    }
  }
}

function renderIntelSignals(signals) {
  return signals.map(({ date, types, sourceType, title, summary, url, publisher }) =>
    '<li><small>' + escape([date?.slice(0, 10), ...new Set([sourceType, ...types])].filter(Boolean).join(' · ')) +
    '</small>' + (title ? '<p><strong>' + escape(title) + '</strong></p>' : '') +
    (summary && summary !== title ? '<p>' + escape(summary) + '</p>' : '') +
    (/^https:\/\//i.test(url ?? '')
      ? '<a href="' + escape(url) + '" target="_blank" rel="noopener noreferrer">' +
        escape(publisher || 'Source') + '</a>' : '') + '</li>'
  ).join('');
}

function renderBuyerIntent(intent) {
  return intent.length ? '<ul class="source-list">' + intent.map(({ topic, date, score, audienceStrength }) =>
    '<li><strong>' + escape(topic) + '</strong><p>' +
    escape(['Score ' + score + '/100', audienceStrength && 'Audience ' + audienceStrength, date?.slice(0, 10)]
      .filter(Boolean).join(' · ')) + '</p></li>'
  ).join('') + '</ul>' : '<p>No buyer intent signals cached for this account.</p>';
}

function phoneLink(value, label) {
  const dial = String(value ?? '').replace(/[^\d+]/g, '');
  return /^\+?\d{7,15}$/.test(dial)
    ? '<a href="tel:' + dial + '">' + escape(label) + ' · ' + escape(value) + '</a>'
    : '';
}

function contactChannels({ workEmail, businessPhone, profileUrl, publicProfileUrl, phoneLabel }) {
  const email = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(workEmail ?? '')
    ? '<a href="mailto:' + encodeURIComponent(workEmail).replace('%40', '@') + '">' + escape(workEmail) + '</a>' : '';
  const phone = phoneLabel === 'Company main number' ? '' : phoneLink(businessPhone, phoneLabel ?? 'Work phone');
  const profile = /^https:\/\/(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/[a-zA-Z0-9_%.-]+\/?$/.test(profileUrl ?? '')
    ? '<a href="' + escape(profileUrl) + '" target="_blank" rel="noopener noreferrer">LinkedIn profile</a>' : '';
  const publicProfile = /^https:\/\//i.test(publicProfileUrl ?? '')
    ? '<a href="' + escape(publicProfileUrl) + '" target="_blank" rel="noopener noreferrer">Professional bio</a>' : '';
  return [email, phone, profile, publicProfile].filter(Boolean);
}

function renderContact(contact, channels) {
  const status = channels.length ? '' : contact.enrichmentCheckedAt
    ? '<small>Work details unavailable from ZoomInfo</small>'
    : '<small>Search preview · name and title</small>';
  return '<li class="contact-card"><strong>' + escape(contact.name) + '</strong>' +
    '<p>' + escape(contact.title) + '</p>' + status +
    (contact.refreshStatus ? '<small>' + escape(contact.refreshStatus) + '</small>' : '') +
    (channels.length ? '<div class="contact-links">' + channels.join('') + '</div>' : '') + '</li>';
}

function renderIntelligence(company) {
  if (state.reviewMode) return '';
  const intel = company?.intelligence;
  if (!intel) {
    return '<details class="company-enrichment"><summary>Contacts, intent and signals</summary>' +
      '<p>No ZoomInfo contacts are cached for this company.</p></details>';
  }
  const { contacts, intent, signals, source, signalRefresh } = intel;
  const rows = demoHidesContacts ? [] : contacts.map((contact) => ({ contact, links: contactChannels(contact) }));
  rows.sort((a, b) => b.links.length - a.links.length);
  const office = phoneLink(company.enrichment?.profile?.phone, 'Company main number');
  return '<details class="company-enrichment"><summary>' +
    (demoHidesContacts ? 'Intent and signals' : 'Contacts, intent and signals') + '</summary>' +
    '<div class="profile-content"><p>' + escape(source) + '</p>' +
    (demoHidesContacts ? '' : '<h3>' + contacts.length + ' matched contacts · ' + rows.filter(({ links }) => links.length).length +
    ' with work details</h3>' + (office ? '<p class="company-main-number">' + office + '</p>' : '') +
    '<ul class="source-list contact-list">' + rows.map(({ contact, links }) => renderContact(contact, links)).join('') +
    '</ul>') + '<h3>Buyer intent by topic</h3>' + renderBuyerIntent(intent) +
    '<h3>News and Scoops</h3>' + (signalRefresh ? '<p>' + escape(signalRefresh.source +
      ' · Refreshed ' + new Date(signalRefresh.retrievedAt).toLocaleDateString()) + '</p>' : '') +
    (signals.length ? '<ul class="source-list">' + renderIntelSignals(signals) + '</ul>'
      : '<p>No news or Scoops cached for this account.</p>') + '</div></details>';
}

function evidenceLink(source) {
  const citation = escape(source.publisher + (source.date ? ' · ' + source.date : ''));
  return /^https:\/\//i.test(source.url)
    ? '<a href="' + escape(source.url) + '" target="_blank" rel="noopener noreferrer">' + citation + '</a>'
    : citation;
}

function renderConnections(id) {
  const connections = state.edges.filter((edge) => edge.from === id || edge.to === id);
  if (!connections.length) return '<p>No documented connections for this company in the current graph.</p>';
  return '<details class="company-enrichment"><summary>Documented connections (' + connections.length +
    ')</summary><ul class="source-list">' + connections.map(({ from, to, type, evidence }) => {
      const related = state.companies.find((company) => company.id === (from === id ? to : from));
      return '<li><strong>' + escape(related.name + ' · ' + type) + '</strong><p>' + escape(evidence.summary) +
        '</p><span>' + evidenceLink(evidence) + '</span></li>';
    }).join('') + '</ul></details>';
}

function renderContext() {
  const company = state.companies.find((entry) => entry.id === selected);
  const entries = company.provenance || state.mode === 'live' ? [] : fixtureSignals[selected] ?? [];
  const intel = company.intelligence;
  $('signals').innerHTML = (intel?.signals.length || intel?.intent.length)
    ? (intel.signals.length ? '<h3>News and Scoops</h3><ul class="source-list">' +
      renderIntelSignals(intel.signals) + '</ul>' : '') +
      (intel.intent.length ? '<h3>Buyer intent</h3>' + renderBuyerIntent(intel.intent) : '')
    : entries.length ? entries.map(([date, signal]) => '<p><b>' + date + '</b> · ' + signal + ' <small>Fixture</small></p>').join('')
      : '<p>No signals cached for this company.</p>';
  const otherId = $('compare').value;
  setOptions($('compare'), [['', 'Choose a company'], ...state.companies
    .filter(({ id }) => id !== selected).map(({ id, name }) => [id, name])]);
  if (otherId && otherId !== selected) $('compare').value = otherId;
  const other = state.companies.find(({ id }) => id === $('compare').value);
  const describe = (item) => {
    const sound = arrangement(item, 1, 0, 42);
    return '<p><strong>' + escape(item.name) + '</strong> · ' + escape(sound.genre) + ' · ' +
      sound.bpm + ' BPM · bass ' + (sound.weight == null ? 'inactive' : percent(sound.weight)) + '</p>';
  };
  $('comparison').innerHTML = other ? describe(company) + describe(other) : '';
}

function renderMapping(arrangementPlan = plan()) {
  const stems = arrangementPlan.stems;
  const rows = [
    ['Revenue', 'Bass weight', arrangementPlan.weight],
    ['Employees', stems.includes('synth') ? 'Synth level' : 'Synth density', arrangementPlan.layers],
    ['Employee growth', stems.includes('drums') ? 'Drum groove level' : 'Percussion density', arrangementPlan.density],
    ['Buyer intent', arrangementPlan.generation ? 'Brightness and sample selection' : 'Synth filter',
      arrangementPlan.intent == null ? null : arrangementPlan.generation
        ? arrangementPlan.intent : arrangementPlan.cutoff + ' Hz'],
    ['Scenario exposure', 'Groove, bass and tone',
      arrangementPlan.comparison ? signed(arrangementPlan.impact) + ' pts' : null],
  ];
  $('mapping').innerHTML = '<h2>What the data changes</h2><div class="map-grid">' +
    rows.map(([field, control, amount]) => '<div class="map-cell"><p>' + field + '</p><strong>' + control +
      '</strong><b>' + (amount === null ? 'Inactive' : typeof amount === 'number' ? percent(amount) : amount) +
      '</b></div>').join('') + '</div>';
}

function renderTransport(current) {
  const sampledDrums = !current.full && current.stems.includes('drums');
  $('genre').textContent = current.genre;
  $('tempo').textContent = current.bpm + ' BPM · ' + current.key;
  $('mix-description').textContent = current.recording
    ? 'Drell stereo mix · Instrument timeline · Adjust overall volume with Master.'
    : current.full
    ? current.pack.label + ' plays as one track.'
    : current.generation
      ? [current.style?.name, ...[...new Set(Object.values(current.generation.assets).filter(Boolean)
        .map(({ pack }) => pack.replace(/\s*-\s*Zenhiser$/, '')))].slice(0, 3)].join(' · ')
      : [current.pack?.label, current.style?.name, 'Company signals shape the mix.'].filter(Boolean).join(' · ');
  $('phrase-position').hidden = current.full || (!current.stems.length && !current.generation && !current.recording);
  $('mix-tracks').classList.toggle('full-loop', current.full);
  $('mix-tracks').classList.toggle('recorded-mix', Boolean(current.recording));
  $('mix-tracks').querySelectorAll('[data-track]').forEach((control) => { control.disabled = Boolean(current.recording); });
  const [kick, percussion] = $('mix-tracks').children;
  kick.hidden = sampledDrums;
  const drumLabel = sampledDrums ? 'Drum groove' : 'Percussion';
  percussion.querySelector('h3').textContent = drumLabel;
  percussion.querySelector('canvas').setAttribute('aria-label', drumLabel + ' waveform');
  percussion.querySelector('input').setAttribute('aria-label', drumLabel + ' volume');
  for (const button of percussion.querySelectorAll('button')) {
    button.setAttribute('aria-label', (button.dataset.level === 'mute' ? 'Mute ' : 'Solo ') + drumLabel);
  }
  $('mapping').hidden = current.full || Boolean(current.recording) || ['data', 'guide'].includes(view);
  if (!current.full && !current.recording) renderMapping(current);
  if (!active) renderSteps(-1, 0, stepsFor(current, 0));
  renderScenarioAudio(current);
}

function renderSteps(step, bar, pattern, elapsedBars = 0) {
  const phrase = $('phrase-position');
  if (!phrase.hidden && step <= 0) {
    const generated = playback.plan?.generation || playback.plan?.recording;
    const part = elapsedBars % 8;
    const section = generated
      ? (elapsedBars % 16 < 8
        ? ['Intro', 'Build', 'Hook', 'Hook', 'Hook', 'Hook', 'Breakdown', 'Turnaround'][part]
        : ['Reprise', 'Build', 'Second hook', 'Second hook', 'Second hook', 'Fill', 'Breakdown', 'Turnaround'][part])
      : stemSection(elapsedBars).label;
    const length = generated ? 16 : 8;
    phrase.textContent = section + ' · Bar ' + (elapsedBars % length + 1) + ' of ' + length;
  }
  sequence.forEach((row, track) => row.forEach((cell, index) => {
    cell.classList.toggle('current', index === step);
    cell.classList.toggle('hit', pattern[track]?.includes(index));
  }));
}

function renderMixer() {
  const mapping = ['Generated rhythm', 'Groove and fills', 'Revenue', 'Employees and intent', 'Industry palette', 'Transitions and scenario impact', 'Premixed audio'];
  $('mix-tracks').innerHTML = tracks.map((track, index) => '<div class="track"><div><h3>' + track + '</h3><p>' +
    mapping[index] + '</p></div><div class="steps" aria-hidden="true">' + '<i></i>'.repeat(16) +
    '</div><canvas class="waveform" width="640" height="36" aria-label="' + track + ' waveform" role="img"></canvas><input aria-label="' + track + ' volume" data-track="' + index +
    '" type="range" min="0" max="1" step=".01" value=".8"><button aria-label="Mute ' +
    track + '" aria-pressed="false" data-track="' + index + '" data-level="mute">M</button><button aria-label="Solo ' +
    track + '" aria-pressed="false" data-track="' + index + '" data-level="solo">S</button></div>').join('');
  sequence = Array.from(document.querySelectorAll('.steps'), (row) => Array.from(row.children));
  waveforms = Array.from(document.querySelectorAll('.waveform'), (canvas) => ({
    canvas, context: canvas.getContext('2d'), points: new Float32Array(1024),
  }));
}

function drawWaveforms() {
  for (const [track, { canvas, context, points }] of waveforms.entries()) {
    if (!canvas.offsetWidth || !context) continue;
    playback.waveform(track, points);
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#bf182a';
    context.beginPath();
    for (let x = 0; x < width; x++) {
      const sample = points[Math.floor(x * points.length / width)];
      const y = height / 2 * (1 - Math.max(-1, Math.min(sample * 2, 1)));
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }
  waveformFrame = active ? requestAnimationFrame(drawWaveforms) : undefined;
}

function updateWaveformView() {
  cancelAnimationFrame(waveformFrame);
  waveformFrame = undefined;
  $('mix-tracks').classList.toggle('wave-view', waveView);
  $('step-view').setAttribute('aria-pressed', !waveView);
  $('wave-view').setAttribute('aria-pressed', waveView);
  if (waveView && view === 'mixer') drawWaveforms();
}

function updateSoundOptions(previousSource, keepKit = true) {
  const genre = $('mix-genre').value;
  const company = state.companies.find(({ id }) => id === selected);
  const oldRecipe = $('mix-recipe').value;
  setOptions($('mix-recipe'), recipes[genre || companyGenre(company)].map(({ name }, index) => [index, name]));
  $('mix-recipe').value = oldRecipe || '0';

  const oldPack = keepKit ? $('mix-pack').value : '';
  const kits = state.packs.filter((pack) => pack.genre === genre && pack.kit);
  const adaptive = state.instruments?.length > 0;
  setOptions($('mix-pack'), [...(adaptive ? [['adaptive', 'Adaptive Drell library']] : []),
    ...kits.map(({ id, label }) => [id, label]),
    ['built-in', genre ? 'Built-in palette' : 'Company palette']]);
  const oldKit = kits.find(({ id }) => id === oldPack);
  const stemCount = ({ roles }) => ['drums', 'bass', 'synth', 'atmosphere'].filter((role) => roles.includes(role)).length;
  const bestKit = [...kits].sort((left, right) => stemCount(right) - stemCount(left))[0];
  $('mix-pack').value = oldPack === 'built-in' ? oldPack :
    oldKit?.id ?? (adaptive ? 'adaptive' : bestKit?.id ?? 'built-in');
  $('mix-pack').disabled = !adaptive && !kits.length;

  const oldLoop = $('mix-loop').value;
  const loops = state.packs.filter((pack) => pack.genre === genre && pack.full);
  setOptions($('mix-loop'), loops.map(({ id, label, bpm, key }) => [id, label + ' · ' + bpm + ' BPM · ' + key]));
  const chosenLoop = loops.find(({ id }) => id === previousSource) ?? loops.find(({ id }) => id === oldLoop)
    ?? loops.find(({ id }) => id === 'house-1') ?? loops[0];
  if (chosenLoop) $('mix-loop').value = chosenLoop.id;
}

function syncAudioControls() {
  const loopAvailable = state.packs.some(({ full, genre }) => full && (!$('mix-genre').value || genre === $('mix-genre').value));
  if (!loopAvailable) fullLoopMode = false;
  $('full-mode').disabled = !loopAvailable;
  $('generate-mode').setAttribute('aria-pressed', !fullLoopMode);
  $('full-mode').setAttribute('aria-pressed', fullLoopMode);
  for (const id of ['recipe-control', 'pack-control', 'seed-control']) $(id).hidden = fullLoopMode;
  $('loop-control').hidden = !fullLoopMode;
}

function selectAudioMode(full, followCompany = false) {
  const previousSource = $(fullLoopMode ? 'mix-loop' : 'mix-pack').value;
  if (followCompany || (fullLoopMode && !full && $('mix-pack').value === 'adaptive')) {
    $('mix-genre').value = followCompany ? '' : generatedGenre;
  }
  fullLoopMode = full;
  if (full && !$('mix-genre').value) {
    const firstGenre = state.packs.find(({ full: available }) => available)?.genre;
    if (firstGenre) $('mix-genre').value = firstGenre;
  }
  updateSoundOptions(previousSource);
  changeSound();
}

async function changeSound() {
  syncAudioControls();
  const version = ++audioSelection;
  let next = plan();
  soundLoading = active;
  if (next.comparison) renderScenarioAudio();
  if (soundLoading) await playback.prepare(next, state.localAudio);
  if (version !== audioSelection) return;
  if (active && next.full && !playback.playablePlan(next).full) {
    fullLoopMode = false;
    $('status').textContent = 'This full loop could not load. Using the generated arrangement.';
    syncAudioControls();
    next = plan();
    await playback.prepare(next, state.localAudio);
    if (version !== audioSelection) return;
  }
  soundLoading = false;
  try { playback.update(next); }
  catch {
    $('status').textContent = 'The recorded mix could not load. Try starting playback again.';
    return;
  }
  if (next.comparison) renderScenarioAudio();
}

function filteredCompanies() {
  const sector = $('industry').value;
  const query = $('company-search').value.trim().toLowerCase();
  return state.companies.filter(({ industry, name, symbol }) =>
    (!sector || sector === industry) && (!query || (name + ' ' + symbol).toLowerCase().includes(query)));
}

function updateCompanyPicker() {
  const companies = filteredCompanies();
  setOptions($('company'), companies.length
    ? companies.map(({ id, name, symbol }) => [id, name + ' (' + symbol + ')'])
    : [['', 'No matches']]);
  $('company').disabled = !companies.length;
  return companies;
}

function selectCompany(id, focus = false) {
  selected = id;
  const result = scenario.find((row) => row.id === id);
  impact = result?.impact ?? (id === scenarioOrigin ? scenarioMagnitude : 0);
  if (!result) scenarioAudio = null;
  if (view === 'butterfly' && result && reviewedAccount !== result) {
    pathFocused = false;
    reviewedAccount = result;
    renderAccountBrief();
  }
  if ([...$('company').options].some((option) => option.value === id)) $('company').value = id;
  else {
    $('industry').value = '';
    $('company-search').value = '';
    updateCompanyPicker();
    $('company').value = id;
  }
  if (!scenarioOrigin) $('origin').value = id;
  renderGraph(focus ? id : undefined);
  renderCompany();
  renderContext();
  if (!fullLoopMode && !$('mix-genre').value) updateSoundOptions();
  renderScenarioAudio();
  changeSound();
}

async function showDiagnostics() {
  $('diagnostics').textContent = 'Loading diagnostics…';
  try {
    const data = await request('/api/diagnostics');
    if (data.reviewMode) {
      const rows = [
        ['Company data', data.companyCount + ' illustrative profiles. A configured Project Pulse workspace uses cached ZoomInfo company profiles, contacts, intent and signals.'],
        ['Relationship evidence', data.documentedRelationships + ' documented links connect ' + data.connectedCompanies +
          ' companies. Follow a Butterfly path to see the public disclosure at each hop.'],
        ['Scenario model', 'Exposure uses a relative scale from −100 to +100. The score estimates how strongly a hypothetical event could travel along the documented path. The sensitivity band varies assumed transmission.'],
        ['Audio', (data.cachedAudio ? 'The Drell playback cache supplies full loops, kits, and instruments.' :
          recordings.nvidia ? 'The featured NVIDIA and Microsoft mixes were rendered with Drell sounds. Other takes use built-in instruments.' :
            'Built-in sounds translate company metrics into an arrangement.') + ' Before and After share a tempo, key and seed.'],
      ];
      renderDiagnostics(rows);
      return;
    }
    const { credits, coverage, cachedProfiles, companyCount, samples } = data;
    const label = { revenue: 'Revenue', employees: 'Headcount', growth: 'Employee growth', intent: 'Buyer intent' };
    const failure = {
      authentication: 'ZoomInfo rejected the bearer token.',
      'access-denied': 'The MCP endpoint denied access. Check the app’s scopes and the account’s API entitlement.',
      'rate-limit': 'ZoomInfo rate-limited the refresh.',
      'provider-unavailable': 'The provider could not be reached or returned an HTTP error.',
      'provider-response': 'The provider returned no usable profile or an unexpected response.',
      network: 'The request could not connect to ZoomInfo.',
      dns: 'The refresh could not resolve the ZoomInfo hostname.',
      tls: 'The refresh could not establish a verified TLS connection to ZoomInfo.',
      timeout: 'The request to ZoomInfo timed out.',
      'local-write': 'The local snapshot could not be saved.',
    };
    const latest = credits.latest;
    const reason = latest?.httpStatus === 403 ? 'access-denied' : latest?.reason;
    const refresh = latest ? {
      started: 'The latest refresh has no recorded outcome.',
      succeeded: 'The latest refresh saved a profile.',
      failed: (failure[reason] ?? 'The latest refresh failed.') +
        (latest.stage ? ' Stage ' + latest.stage + '.' : '') +
        (latest.httpStatus ? ' HTTP ' + latest.httpStatus + '.' : ''),
    }[latest.outcome] + ' ' + new Date(latest.time).toLocaleString()
      : 'No standalone refresh has been recorded.';
    const cache = cachedProfiles.map(({ name, source, retrievedAt, fields }) =>
      name + ' · ' + source + ' · Retrieved ' + new Date(retrievedAt).toLocaleString() +
      ' · ' + fields.map((field) => label[field]).join(', ')).join(' ');
    const inventory = samples.files === undefined ? '' : ' Last inventory counted ' + format.format(samples.files) +
      ' files' + (samples.bytes === undefined ? '' : ' (' + (samples.bytes / 1e9).toFixed(1) + ' GB)') +
      (samples.indexed === undefined ? '.' : ', with metadata indexed for ' + format.format(samples.indexed) + '.');
    const contacts = state.companies.flatMap(({ intelligence }) => intelligence?.contacts ?? []);
    const signalProfiles = state.companies.map(({ intelligence }) => intelligence).filter(Boolean);
    const hasSignal = (type) => signalProfiles.filter(({ signals }) =>
      signals.some(({ sourceType }) => sourceType === type)).length;
    const withIntent = signalProfiles.filter(({ intent }) => intent.length).length;
    const withWorkDetails = contacts.filter((contact) => contactChannels(contact).length).length;
    const rows = [
      ['Company data', data.mode === 'live'
        ? cachedProfiles.length + '/' + companyCount + ' companies with cached ZoomInfo metrics. See each company for source and retrieval time.'
        : data.mode === 'mixed' ? 'ZoomInfo snapshot + fixtures. ' + cache
          : 'Fixture mode · ' + companyCount + ' illustrative company profiles.'],
      ['Standalone ZoomInfo', refresh + ' ' + data.discoveries + ' company identities previously verified through the Codex connector.'],
      ['Company enrichment', data.enrichedProfiles + '/' + companyCount + ' companies with standard ZoomInfo profiles.' +
        (data.enrichmentUsage?.profiles
          ? ' Maximum estimated use ' + data.enrichmentUsage.maximumDataCredits + ' Data credits. Actual use was unavailable.'
          : '')],
      ['Signal coverage', 'ZoomInfo News ' + hasSignal('News') + '/' + companyCount +
        ' · Scoops ' + hasSignal('Scoop') + '/' + companyCount +
        ' · Buyer intent ' + withIntent + '/' + companyCount + ' companies.'],
      ['Matched contacts', data.accountIntelligenceProfiles + ' companies have matched contacts.'],
      ['Contact enrichment', data.contactEnrichment?.matched
        ? withWorkDetails + '/' + contacts.length + ' contacts have a work email, direct work number, or professional profile. ' +
          data.contactEnrichment.matched + ' records matched in enrichment. Maximum estimated use ' +
          data.contactEnrichment.maximumDataCredits + ' Data credits. Actual use was unavailable.'
        : 'No contact enrichment cached.'],
      ['Data coverage', Object.entries(coverage).map(([field, count]) => label[field] + ' ' + count + '/' + companyCount).join(' · ') +
        (data.mode === 'live' ? '. Counts reflect the ZoomInfo snapshots.' : '. Counts include fixture values.')],
      ['Standalone refresh credits', credits.completed + ' completed refreshes out of ' + credits.attempts +
        ' recorded attempts. Estimated use ' + credits.estimated.data + ' data and ' + credits.estimated.ai +
        ' AI. Provider-confirmed usage unavailable. Standalone refreshes use free search. Discovery limits are ' +
        credits.discoveryLimits.data + ' data and ' + credits.discoveryLimits.ai + ' AI. Reserve targets are ' +
        credits.reserves.data + ' data and ' + credits.reserves.ai + ' AI.' +
        (credits.ignoredEntries ? ' Skipped ' + credits.ignoredEntries + ' unreadable or invalid ledger entries.' : '')],
      ['Audio library', samples.palettes + ' local palettes and ' + samples.fullLoops + ' full loops available.' + inventory],
      ['Relationship evidence', data.documentedRelationships + ' documented links connect ' + data.connectedCompanies +
        ' of ' + companyCount + ' companies. Open an account’s documented connections to inspect each source.'],
      ['Scenario model', 'Exposure is a relative index from −100 to +100. A shock keeps its direction along a path and fades at each hop. The sensitivity band varies the estimated transmission. Path support comes from relationship weights.'],
    ];
    if (data.rosterRefresh?.retrievedAt) {
      const refresh = data.rosterRefresh;
      rows.unshift(['Latest roster refresh', new Date(refresh.retrievedAt).toLocaleString() + ' · ' +
        refresh.companyProfiles + ' company profiles, ' + refresh.signalProfiles + ' signal profiles and ' +
        refresh.contactsVerified + '/' + refresh.contactSubmissions + ' contacts reverified. Up to ' +
        refresh.maximumChargeableDataCredits + ' Data credits of the ' + refresh.authorizedDataCreditLimit +
        ' authorized. ZoomInfo did not report the actual debit.']);
    }
    renderDiagnostics(rows);
  } catch { $('diagnostics').textContent = 'Diagnostics are unavailable.'; }
}

function renderDiagnostics(rows) {
  $('diagnostics').innerHTML = rows.map(([title, detail]) => '<div class="diagnostic"><h3>' +
    title + '</h3><p>' + escape(detail) + '</p></div>').join('');
}

function showView(next) {
  const leavingComparison = scenarioAudio && next !== 'butterfly';
  if (leavingComparison) scenarioAudio = null;
  view = next;
  const [section, heading, subtitle] = views[view];
  $('section').textContent = section;
  $('title').innerHTML = heading + '<span>.</span>';
  $('subtitle').textContent = subtitle;
  $('intro-buttons').hidden = view !== 'pulse';
  $('network-subtitle').textContent = view === 'butterfly'
    ? 'Select an affected company to review the path and its action plan.'
    : 'Select an account to explore its data and hear its mix in Generate mode.';
  $('network-panel').hidden = !['pulse', 'butterfly'].includes(view);
  const current = playback.timer ? playback.plan : plan();
  $('mapping').hidden = ['data', 'guide'].includes(view) || current.full || Boolean(current.recording);
  $('context').hidden = view !== 'pulse';
  for (const id of ['guide', 'mixer', 'butterfly', 'data']) $(id).hidden = view !== id;
  document.querySelectorAll('[data-view]').forEach((button) => {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  updateWaveformView();
  if (view === 'data') showDiagnostics();
  if (view === 'pulse' || view === 'butterfly') renderGraph();
  if (leavingComparison) changeSound();
}

function renderScenarioAudio(current = playback.plan) {
  const actualMode = active ? current?.comparison : null;
  const actualCompany = actualMode && state.companies.find(({ id }) => id === current.companyId);
  const label = (mode) => mode === 'before' ? 'Before' : 'After';
  const footer = $('transport-account');
  footer.hidden = view !== 'butterfly' || !actualCompany;
  footer.textContent = actualCompany ? actualCompany.name + ' · ' + label(actualMode) : '';
  $('scenario-audio-stop').disabled = !active;
  const row = scenario.find(({ id }) => id === selected);
  $('scenario-audio').hidden = !row;
  if (!row) return;
  $('scenario-audio-company').textContent = row.company + ' · ' + signed(row.impact) + ' exposure points';
  $('scenario-before').setAttribute('aria-pressed', scenarioAudio === 'before');
  $('scenario-after').setAttribute('aria-pressed', scenarioAudio === 'after');
  const changes = row.impact < 0 ? 'After strips back percussion, softens bass and darkens the synth.'
    : row.impact > 0 ? 'After adds percussion, lifts bass and brightens the synth.'
      : 'This modeled result has no audio change.';
  const nowPlaying = actualCompany ? 'Playing ' + actualCompany.name + ' · ' + label(actualMode) + '.'
    : active ? 'The regular mix is playing.' : 'Audio stopped.';
  const sameMix = actualMode === scenarioAudio && actualCompany?.id === row.id;
  const pending = scenarioAudio && !sameMix && (soundLoading || pendingPlayback)
    ? ' Loading ' + row.company + ' · ' + label(scenarioAudio) + '…'
    : scenarioAudio && active && !sameMix
      ? ' Queued: ' + row.company + ' · ' + label(scenarioAudio) + ' starts on the next bar.' : '';
  $('scenario-audio-state').textContent = nowPlaying + pending;
  $('scenario-audio-detail').textContent = changes + ' Both versions use the same company, tempo, key and seed.';
  const guidedAfter = demoSteps[demoIndex]?.action === 'after';
  const waitingForBefore = guidedAfter && scenarioAudio === 'before' && (active || pendingPlayback) && !sameMix;
  $('scenario-after').disabled = waitingForBefore;
  if (guidedAfter) {
    $('walkthrough-next').disabled = waitingForBefore;
    $('walkthrough-feedback').textContent = waitingForBefore ? 'Waiting for the baseline to start.' : '';
  }
}

function renderAccountBrief() {
  const brief = $('account-brief');
  const row = reviewedAccount;
  brief.hidden = !row;
  $('scenario-decision').hidden = !row?.actionPlan;
  if (!row) {
    brief.replaceChildren();
    return;
  }
  const hops = (row.pathDetails ?? row.evidence.map((type) => ({ type }))).map((edge, index) =>
    '<li><strong>' + escape(row.pathNames[index] + ' → ' + row.pathNames[index + 1]) + '</strong><span>' +
    escape(edge.type) + (edge.weight === undefined ? '' : ' · ' + signed(edge.impact) +
      ' exposure points · Transmission weight ' + percent(edge.weight)) + '</span>' +
    (edge.source ? '<p>' + escape(edge.source.summary) + '</p><span>' + evidenceLink(edge.source) + '</span>' : '') +
    '</li>').join('');
  const plan = row.actionPlan;
  if (!plan) {
    brief.textContent = 'Restart the local Project Pulse server and run the scenario again to load its action plan.';
    return;
  }
  const steps = plan.steps.map(({ title, timing, owner, action }) =>
    '<li><h5>' + escape(title) + '</h5><p class="step-meta">' + escape(timing + ' · ' + owner) +
    '</p><p>' + escape(action) + '</p></li>').join('');
  const firstStep = plan.steps[0];
  const source = row.pathDetails?.at(-1)?.source;
  $('scenario-decision-title').textContent = row.company + ' · ' + signed(row.impact) + ' exposure points';
  $('scenario-decision-next').textContent = row.discoveryQuestion;
  brief.innerHTML = '<div class="brief-header"><div><p class="label">GTM ACTION PLAN · ' +
    escape(plan.priority) + '</p><h3 id="account-brief-title" tabindex="-1">' +
    escape(row.company) + '</h3><p class="score">' + signed(row.impact) + ' exposure points · ' +
    (row.hop === 1 ? 'Direct exposure' : row.hop + ' hops from origin') + ' · Sensitivity ' + signed(row.interval[0]) + ' to ' +
    signed(row.interval[1]) + '</p></div><div class="brief-actions">' +
    '<button id="show-account-path" type="button">Show path on map</button>' +
    '<button id="download-account-brief" type="button">Download brief</button>' +
    researchButton(state.companies.find(({ id }) => id === row.id), true) + '</div></div>' +
    '<div class="plan-objective"><h4>' + escape(plan.objective) + '</h4><p>' + escape(plan.whyNow) +
    '</p><p><strong>Who to involve</strong> · ' + escape(plan.stakeholders.join(' · ')) + '</p></div>' +
    '<div class="decision-grid"><section><h4>Start here</h4><p><strong>' + escape(firstStep.title) +
    '</strong></p><p>' + escape(firstStep.timing + ' · ' + firstStep.owner) + '</p></section>' +
    '<section><h4>Documented relationship</h4><p>' + (source ? evidenceLink(source) : 'See the modeled path') +
    '</p><p>' + escape(source?.summary) + '</p></section><section><h4>Advance when</h4><p>' +
    escape(plan.decisionGate) + '</p>' + (plan.holdIf ? '<p>' + escape(plan.holdIf) + '</p>' : '') + '</section></div>' +
    '<details class="plan-evidence" open><summary>Discovery plan</summary>' +
    '<ol class="plan-steps" aria-label="Action plan steps">' + steps + '</ol></details>' +
    '<details class="plan-evidence"><summary>Evidence and modeled path</summary><div class="brief-grid"><div>' +
    '<h4>Documented path</h4><ol class="source-list">' + hops +
    '</ol><p>Exposure is a relative index from −100 to +100. The sensitivity band reflects the model’s assumptions.</p></div>' +
    '<div><h4>What to verify</h4><p>' + escape(row.evidenceToCheck) + '</p></div></div></details>' +
    renderIntelligence(state.companies.find(({ id }) => id === row.id));
  for (const button of $('results').querySelectorAll('[data-result-company]')) {
    button.setAttribute('aria-pressed', button.dataset.resultCompany === row.id);
  }
  if (demoSteps[demoIndex]?.action === 'path') highlightDemoControl();
}

const priorityAccount = (row) => row.actionPlan?.priority === 'Validate this week';

function showResults() {
  const filter = $('scenario-queue-filter').value;
  const tests = { all: () => true, validate: priorityAccount, downside: (row) => row.impact < 0, upside: (row) => row.impact > 0 };
  const matches = scenario.filter(tests[filter]);
  $('scenario-triage').hidden = !scenario.length;
  $('scenario-queue-summary').textContent = scenarioTitle + ' · ' + scenario.length + ' affected in the model · ' +
    scenario.filter(priorityAccount).length + ' on the validation shortlist';
  $('results').innerHTML = scenario.length
    ? '<p class="result-summary">' + matches.length + ' shown · ranked by absolute impact</p>' +
      (matches.length ? matches.map(({ id, company, impact: score, actionPlan }) =>
        '<article class="result"><div><h3><button type="button" class="account-link" aria-controls="account-brief" ' +
        'aria-pressed="' + (reviewedAccount?.id === id) + '" data-result-company="' + escape(id) + '">' + escape(company) +
        '</button></h3><div class="score">' + signed(score) + ' exposure points</div></div><div><p>' +
        escape(actionPlan ? actionPlan.priority + ' · ' + actionPlan.objective : 'Action plan unavailable') +
        '</p><div class="exposure-track" aria-hidden="true"><i class="' + (score < 0 ? 'downside' : 'upside') +
        '" style="--exposure:' + Math.min(50, Math.abs(score) * 50) + '%"></i></div></div></article>').join('')
        : '<p>No accounts match this filter.</p>')
    : '<p>No documented links from this origin within the selected depth.</p>';
}

function downloadBrief(row) {
  const plan = row.actionPlan;
  const sources = row.pathDetails.map(({ source }, index) =>
    '- ' + row.pathNames[index] + ' → ' + row.pathNames[index + 1] + ' | ' + source.publisher +
    (source.date ? ' · ' + source.date : '') + '\n  ' + source.url);
  const lines = [
    '# ' + row.company + ' | Project Butterfly', '', 'Scenario: ' + scenarioTitle,
    describeRun(appliedScenario), '',
    'Exposure index (−100 to +100): ' + signed(row.impact) + ' | Sensitivity range: ' +
    signed(row.interval[0]) + ' to ' + signed(row.interval[1]),
    'Priority: ' + plan.priority, '', plan.whyNow, '', '## Discovery plan', '',
    ...plan.steps.map(({ title, timing, owner, action }, i) =>
      (i + 1) + '. **' + title + '** (' + timing + ' · ' + owner + ')\n   ' + action),
    '', 'Advance when: ' + plan.decisionGate, ...(plan.holdIf ? ['', plan.holdIf] : []),
    '', '## Relationship evidence', '', ...sources, '',
  ];
  const link = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })),
    download: 'butterfly-' + row.id + '-brief.md',
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function applyScenarioPreset(key) {
  const form = $('scenario');
  toggleCustomScenario(false);
  form.elements.namedItem('title').value = '';
  form.elements.namedItem('direction').value = 'default';
  form.elements.namedItem('relationship').value = '';
  for (const [name, value] of Object.entries(scenarioPresets[key])) {
    const field = form.elements.namedItem(name);
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }
}

function toggleCustomScenario(open) {
  $('custom-scenario').hidden = !open;
  $('custom-scenario').disabled = !open;
  $('custom-scenario-button').setAttribute('aria-expanded', open);
  if (open) $('scenario-title').focus();
  renderRunSummary();
}

function describeRun(params) {
  const origin = state.companies.find(({ id }) => id === params.get('origin'))?.name;
  const depth = params.get('depth');
  const scope = params.get('relationship') || 'all documented links';
  const direction = params.get('direction');
  return [origin + ' · ' + params.get('event'), percent(Number(params.get('magnitude'))) + ' severity',
    'Up to ' + depth + (depth === '1' ? ' hop' : ' hops'), percent(Number(params.get('uncertainty'))) + ' sensitivity',
    scope, direction && direction !== 'default' ? direction : 'template direction'].join(' · ');
}

function renderRunSummary() {
  const summary = $('scenario-run-summary');
  summary.hidden = !appliedScenario;
  if (!appliedScenario) return;
  const draft = new URLSearchParams(new FormData($('scenario')));
  const edited = [...appliedScenario.keys()].some((key) => appliedScenario.get(key) !== draft.get(key)) ||
    [...draft.keys()].some((key) => appliedScenario.get(key) !== draft.get(key));
  summary.textContent = (edited ? 'Inputs changed. Run the scenario to update these results. Last run · ' : 'Last run · ') +
    describeRun(appliedScenario);
}

async function runScenario(form) {
  const version = ++scenarioRequest;
  const params = new URLSearchParams(new FormData(form));
  const status = $('scenario-status');
  const guided = demoSteps[demoIndex]?.action === 'chip';
  const setStatus = (message, pending = false) => {
    status.textContent = message;
    if (guided && demoSteps[demoIndex]?.action === 'chip') {
      $('walkthrough-feedback').textContent = message;
      $('walkthrough-next').disabled = pending;
    }
  };
  if (!Array.isArray(state.relationshipTypes)) {
    setStatus('The local server is running an older build. Restart Project Pulse and reload to run this scenario.');
    return false;
  }
  scenarioController?.abort();
  const controller = new AbortController();
  scenarioController = controller;
  const timeout = setTimeout(() => controller.abort(), 12000);
  setStatus('Running scenario…', true);
  try {
    const data = await request('/api/scenario?' + params.toString(), { signal: controller.signal });
    if (version !== scenarioRequest) return false;
    if (data.model !== 'signed-exposure') {
      setStatus('This server is using an older scenario model. Restart Project Pulse and try again.');
      return false;
    }
    scenario = data.results;
    scenarioAudio = null;
    pathFocused = false;
    showAllScenarioPaths = false;
    scenarioOrigin = params.get('origin');
    scenarioEvent = params.get('event');
    scenarioMagnitude = Number(params.get('magnitude'));
    reviewedAccount = scenario[0];
    scenarioTitle = data.title ?? scenarioEvent;
    appliedScenario = params;
    renderRunSummary();
    $('scenario-queue-filter').value = scenario.some(priorityAccount) ? 'validate' : 'all';
    showResults();
    renderAccountBrief();
    selectCompany(reviewedAccount?.id ?? scenarioOrigin);
    setStatus('');
    if (guided && demoSteps[demoIndex]?.action === 'chip') {
      showDemoStep(scenario.length ? demoIndex + 1 : demoSteps.length);
    }
    return true;
  } catch {
    if (version === scenarioRequest) {
      setStatus(controller.signal.aborted
        ? 'The scenario took too long. Try running it again.'
        : 'Scenario could not run. Check the inputs and try again.');
    }
    return false;
  } finally {
    clearTimeout(timeout);
    if (scenarioController === controller) scenarioController = undefined;
  }
}

function resetScenario() {
  scenarioRequest++;
  scenarioController?.abort();
  $('walkthrough-feedback').textContent = '';
  $('walkthrough-next').disabled = false;
  scenario = [];
  scenarioAudio = null;
  scenarioOrigin = null;
  scenarioEvent = null;
  scenarioTitle = null;
  scenarioMagnitude = 0;
  appliedScenario = null;
  renderRunSummary();
  reviewedAccount = null;
  pathFocused = false;
  showAllScenarioPaths = false;
  $('scenario-status').textContent = '';
  $('results').textContent = '';
  $('scenario-triage').hidden = true;
  renderAccountBrief();
  selectCompany(selected);
}

function highlightDemoControl() {
  const step = demoSteps[demoIndex];
  const selector = step?.action === 'play' && active ? null : step?.target;
  const target = selector && document.querySelector(selector);
  if (highlightedDemoControl === target) return;
  if (highlightedDemoControl) {
    highlightedDemoControl.classList.remove('demo-target');
    const ids = highlightedDemoControl.getAttribute('aria-describedby')?.split(/\s+/)
      .filter((id) => id !== 'walkthrough-cue').join(' ');
    if (ids) highlightedDemoControl.setAttribute('aria-describedby', ids);
    else highlightedDemoControl.removeAttribute('aria-describedby');
  }
  highlightedDemoControl = target || null;
  if (target) {
    target.classList.add('demo-target');
    target.setAttribute('aria-describedby', [target.getAttribute('aria-describedby'), 'walkthrough-cue'].filter(Boolean).join(' '));
  }
}

function showDemoStep(index) {
  demoIndex = index;
  const step = demoSteps[index];
  $('walkthrough').hidden = index < 0;
  if (step && view !== step.view) showView(step.view);
  if (step?.action === 'chip') applyScenarioPreset('chip');
  highlightDemoControl();
  if (index < 0) return;
  const done = !step;
  const alreadyPlaying = step?.action === 'play' && active;
  $('walkthrough-progress').textContent = done ? 'DEMO COMPLETE' : 'STEP ' + (index + 1) + ' OF ' + demoSteps.length;
  $('walkthrough-title').textContent = step?.title ?? 'Follow the evidence';
  $('walkthrough-cue').textContent = done
    ? scenario.length
      ? 'You traced a modeled impact from data to sound to an account action plan. Data Lab shows the sources and assumptions.'
      : 'This scenario found no documented paths. Data Lab shows the available sources and assumptions.'
    : alreadyPlaying ? 'Audio is already playing. Continue to the Waveforms view.' : step.cue;
  $('walkthrough-feedback').textContent = '';
  $('walkthrough-back').disabled = index === 0;
  $('walkthrough-skip').hidden = !step?.audio || alreadyPlaying;
  $('walkthrough-next').disabled = false;
  $('walkthrough-next').textContent = done ? 'Open Data Lab' : alreadyPlaying ? 'Continue' : step.title;
  if (step?.action === 'after') renderScenarioAudio();
  const focus = highlightedDemoControl ?? $('walkthrough-next');
  if (highlightedDemoControl) focus.scrollIntoView({ block: 'center', inline: 'nearest' });
  focus.focus({ preventScroll: true });
}

function advanceDemo(action) {
  if (demoSteps[demoIndex]?.action === action) showDemoStep(demoIndex + 1);
}

function startDemo() {
  demoHidesContacts = $('demo-hide-contacts').checked;
  $('industry').value = '';
  $('company-search').value = '';
  updateCompanyPicker();
  renderCompany();
  showDemoStep(0);
}

function navigate(next) {
  showDemoStep(-1);
  $('scenario-after').disabled = false;
  if (demoHidesContacts) {
    demoHidesContacts = false;
    renderCompany();
    renderAccountBrief();
  }
  showView(next);
  $('title').focus();
}

function wireEvents() {
  document.querySelectorAll('[data-view]').forEach((button) => button.onclick = () => navigate(button.dataset.view));
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-research-company]');
    if (button) openResearch(button);
  });
  $('run-account-research').onclick = runAccountResearch;
  $('connect-account-research').onsubmit = connectAccountResearch;
  $('research-dialog').addEventListener('close', () => { researchRequest++; });
  const svg = $('graph');
  const selectNode = (event) => {
    const node = event.target.closest('[data-company]');
    if (!node || node.classList.contains('faded')) return;
    selectCompany(node.dataset.company, true);
    advanceDemo(node.dataset.company);
  };
  svg.addEventListener('click', selectNode);
  svg.addEventListener('keydown', (event) => {
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); selectNode(event); }
  });
  $('compare').onchange = renderContext;
  $('company').onchange = (event) => {
    if (!event.target.value) return;
    selectCompany(event.target.value);
    advanceDemo(event.target.value);
  };
  $('company-search').oninput = () => {
    const matches = updateCompanyPicker();
    $('company').value = matches.some(({ id }) => id === selected) ? selected : '';
    if (matches.length && !$('company').value) $('company').prepend(new Option('Choose a match', '', true, true));
    renderGraph();
  };
  $('company-search').onkeydown = (event) => {
    if (event.key === 'Enter') {
      const [first] = filteredCompanies();
      if (first) selectCompany(first.id);
    }
  };
  $('industry').onchange = (event) => {
    $('company-search').value = '';
    const visible = updateCompanyPicker();
    selectCompany(visible.some(({ id }) => id === selected) ? selected : visible[0].id);
  };
  document.querySelectorAll('[data-open-view]').forEach((button) => {
    button.onclick = () => navigate(button.dataset.openView);
  });
  $('mix-genre').onchange = () => {
    if (fullLoopMode && !$('mix-genre').value) fullLoopMode = false;
    if (!fullLoopMode) generatedGenre = $('mix-genre').value;
    updateSoundOptions(undefined, false);
    changeSound();
  };
  $('generate-mode').onclick = () => {
    selectAudioMode(false, demoSteps[demoIndex]?.action === 'generate');
    advanceDemo('generate');
  };
  $('full-mode').onclick = () => selectAudioMode(true);
  $('mix-pack').onchange = $('mix-recipe').onchange = $('mix-loop').onchange = changeSound;
  $('step-view').onclick = () => { waveView = false; updateWaveformView(); };
  $('wave-view').onclick = () => {
    waveView = true;
    updateWaveformView();
    advanceDemo('waveforms');
  };
  $('intensity').oninput = () => { if (!soundLoading) playback.update(plan()); };
  $('seed').onchange = changeSound;
  $('new-take').onclick = () => {
    $('seed').value = (Number($('seed').value) + 1) % 2147483648;
    changeSound();
  };
  $('master').oninput = (event) => playback.setVolume(Number(event.target.value));
  $('mix-tracks').addEventListener('input', (event) => {
    playback.levels[Number(event.target.dataset.track)].volume = Number(event.target.value);
    playback.useVolumes();
  });
  $('mix-tracks').addEventListener('click', (event) => {
    const { level, track } = event.target.dataset;
    if (!level) return;
    const config = playback.levels[Number(track)];
    config[level] = !config[level];
    event.target.setAttribute('aria-pressed', config[level]);
    playback.useVolumes();
  });
  $('play').onclick = async () => {
    if (pendingPlayback) return;
    $('status').textContent = '';
    if (active) {
      playback.stop();
      active = false;
      audioSelection++;
      soundLoading = false;
      renderTransport(plan());
    } else {
      if (view === 'butterfly' && !scenarioAudio && scenario.some(({ id }) => id === selected)) scenarioAudio = 'before';
      pendingPlayback = true;
      $('play').textContent = 'Loading audio…';
      if (scenarioAudio) renderScenarioAudio();
      try {
        await playback.start(plan(), state.localAudio);
        active = true;
        if (plan().full && !playback.plan.full) {
          fullLoopMode = false;
          $('status').textContent = 'This full loop could not load. Using the generated arrangement.';
          syncAudioControls();
          await playback.prepare(plan(), state.localAudio);
          playback.update(plan());
        }
        changeSound();
        renderTransport(playback.plan);
      } catch { $('status').textContent = 'Audio could not start. Try another browser or sound output.'; }
      finally { pendingPlayback = false; }
    }
    $('play').textContent = active ? '■ Stop audio' : '▶ Start audio';
    $('play').setAttribute('aria-pressed', active);
    $('meter').classList.toggle('playing', active);
    renderScenarioAudio();
    updateWaveformView();
    if (active) advanceDemo('play');
  };
  for (const id of ['magnitude', 'uncertainty']) $(id).oninput = (event) => {
    document.querySelector('output[for="' + id + '"]').value = percent(Number(event.target.value));
  };
  document.querySelectorAll('[data-scenario]').forEach((button) => {
    button.onclick = () => {
      applyScenarioPreset(button.dataset.scenario);
      $('scenario').requestSubmit();
    };
  });
  $('custom-scenario-button').onclick = () => toggleCustomScenario($('custom-scenario').hidden);
  $('try-butterfly').onclick = async () => {
    navigate('butterfly');
    applyScenarioPreset('chip');
    if (await runScenario($('scenario')) && view === 'butterfly') $('scenario-decision-title').focus();
  };
  $('start-walkthrough').onclick = startDemo;
  $('close-walkthrough').onclick = () => navigate('guide');
  $('walkthrough-back').onclick = () => showDemoStep(demoIndex - 1);
  $('walkthrough-skip').onclick = () => showDemoStep(demoIndex + 1);
  $('walkthrough-next').onclick = () => {
    const step = demoSteps[demoIndex];
    if (!step) navigate('data');
    else if (step.action === 'play' && active) advanceDemo('play');
    else if (highlightedDemoControl?.dataset.company) {
      selectCompany(step.action, true);
      advanceDemo(step.action);
    } else highlightedDemoControl?.click();
  };
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && demoIndex >= 0 && !$('research-dialog').open) navigate('guide');
  });
  $('results').onclick = (event) => {
    const button = event.target.closest('[data-result-company]');
    if (!button) return;
    selectCompany(button.dataset.resultCompany);
    $('account-brief-title')?.focus();
  };
  $('scenario-queue-filter').onchange = showResults;
  $('go-account-brief').onclick = () => {
    if (demoSteps[demoIndex]?.action === 'brief') advanceDemo('brief');
    else $('account-brief-title')?.focus();
  };
  $('go-account-queue').onclick = () => $('scenario-queue-title').focus();
  $('return-account-brief').onclick = () => $('account-brief-title')?.focus();
  $('account-brief').onclick = (event) => {
    if (event.target.closest('#download-account-brief') && reviewedAccount) downloadBrief(reviewedAccount);
    if (!event.target.closest('#show-account-path') || !reviewedAccount) return;
    pathFocused = true;
    selectCompany(reviewedAccount.id, true);
    $('network-title').focus();
    advanceDemo('path');
  };
  $('clear-map-path').onclick = () => {
    pathFocused = false;
    renderGraph(selected);
  };
  $('map-link-scope').onclick = () => {
    showAllLinks = !showAllLinks;
    renderGraph();
  };
  $('scenario-path-scope').onclick = () => {
    showAllScenarioPaths = !showAllScenarioPaths;
    renderGraph();
  };
  $('scenario').onsubmit = (event) => {
    event.preventDefault();
    runScenario(event.target);
  };
  $('scenario').addEventListener('input', renderRunSummary);
  $('reset-scenario').onclick = resetScenario;
  $('scenario-audio-stop').onclick = () => { if (active) $('play').click(); };
  for (const mode of ['before', 'after']) {
    $('scenario-' + mode).onclick = () => {
      scenarioAudio = mode;
      renderScenarioAudio();
      if (active) changeSound();
      else $('play').click();
      advanceDemo(mode);
    };
  }
}

async function start() {
  try {
    state = await request('/api/state');
    if (state.reviewMode && !state.cachedAudio) {
      recordings = await request('/recordings/manifest.json').catch(() => ({}));
    }
    if (!Array.isArray(state.relationshipTypes)) {
      state.edges = [];
      $('status').textContent = 'Restart the local Project Pulse server to load the documented network and new scenario controls.';
    }
    layout = sectorLayout(state.companies);
    $('mode').textContent = state.reviewMode ? 'REVIEW MODE · FIXTURE DATA' :
      {live: 'ZOOMINFO COMPANY DATA', mixed: 'ZOOMINFO SNAPSHOT + FIXTURES', fixture: 'FIXTURE MODE'}[state.mode];
    if (state.reviewMode) {
      $('demo-hide-contacts').closest('label').hidden = true;
    }
    if (state.reviewMode || state.guideImages === false) {
      document.querySelectorAll('.guide-feature-grid figure').forEach((figure) => figure.remove());
    }
    $('company-count').textContent = state.companies.length;
    $('edge-count').textContent = state.edges.length;
    const options = state.companies.map(({ id, name }) => [id, name]);
    setOptions($('company'), options);
    setOptions($('origin'), options);
    setOptions($('event'), state.events.map((event) => [event, event]));
    const types = state.relationshipTypes ?? [...new Set(state.edges.map(({ type }) => type).filter(Boolean))];
    setOptions($('custom-scenario').querySelector('[name="relationship"]'),
      [['', 'All documented links'], ...types.map((type) => [type, type])]);
    [...new Set(state.companies.map(({ industry }) => industry))].forEach((industry) => $('industry').add(new Option(industry)));
    for (let i = 0; i < 33; i++) {
      const bar = document.createElement('i');
      bar.style.setProperty('--height', (8 + (i * 27) % 23) + 'px');
      bar.style.setProperty('--delay', (i * 29) + 'ms');
      $('meter').append(bar);
    }
    for (const genre of Object.keys(genrePalettes)) $('mix-genre').add(new Option(genre));
    const firstLoop = state.packs.find(({ id, full }) => id === 'house-1' && full) ?? state.packs.find(({ full }) => full);
    if (firstLoop) {
      $('mix-genre').value = firstLoop.genre;
      fullLoopMode = true;
    }
    updateSoundOptions(firstLoop?.id);
    syncAudioControls();
    renderMixer();
    wireEvents();
    selectCompany(selected);
    $('start-walkthrough').disabled = false;
    $('try-butterfly').disabled = false;
  } catch { $('status').textContent = 'Project data could not load. Restart the local server and refresh.'; }
}

start();
