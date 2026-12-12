// Token positions are true model draws. Elapsed time and clinical event spans
// come from the same matcher used for the five patient-level estimates.
import { mountTokenMatrix, tokenFamilies, tokenFamily } from './forecast-matrix.js';

const daySeconds = 86400;

function node(tag, value, className) {
  const item = document.createElement(tag);
  if (value != null) item.textContent = value;
  if (className) item.className = className;
  return item;
}

function button(label, title) {
  const control = node('button', label);
  control.type = 'button';
  if (title) control.setAttribute('aria-label', title);
  return control;
}

let language;
function loadLanguage() {
  if (!language) {
    language = Promise.all([
      fetch(new URL('./cases.json', import.meta.url)).then(response => {
        if (!response.ok) throw new Error('Could not load the released vocabulary.');
        return response.json();
      }),
      import('./decode.js'),
    ]).then(([data, decoder]) => ({ vocabulary: data.vocabulary, describeToken: decoder.describeToken }))
      .catch(error => { language = null; throw error; });
  }
  return language;
}

async function loadAsset(patientId) {
  const [adapter, terms] = await Promise.all([import('./forecast-tokens.js'), loadLanguage()]);
  return { trace: await adapter.loadForecastTokens(patientId), ...terms };
}

function plural(n, singular) {
  return `${n} ${singular}${n === 1 ? '' : 's'}`;
}

function approximateTime(seconds) {
  if (seconds === 0) return 'At discharge';
  if (seconds < 3600) return 'About ' + plural(Math.round(seconds / 60), 'minute') + ' after discharge';
  if (seconds < daySeconds) return 'About ' + Number((seconds / 3600).toFixed(1)) + ' hours after discharge';
  return 'About ' + Number((seconds / daySeconds).toFixed(2)) + ' days after discharge';
}

function prepare(patient, trace, vocabulary, tasks) {
  if (trace.patientId !== patient.id || trace.draws.length !== patient.runs.length) {
    throw new Error('Saved paths differ from the selected forecasts.');
  }
  const allowed = new Set(tasks.map(task => task.key));
  const draws = trace.draws.map((draw, row) => {
    const length = draw.tokenIds.length;
    if (!length || length !== draw.elapsedSeconds.length || length !== patient.runs[row].tokens) {
      throw new Error('Saved path length mismatch.');
    }
    const events = draw.events.filter(event => allowed.has(event.key));
    const spanAt = new Array(length);
    for (let col = 0; col < length; col++) {
      if (!vocabulary[draw.tokenIds[col]] || !Number.isFinite(draw.elapsedSeconds[col]) || draw.elapsedSeconds[col] < 0) {
        throw new Error('Unknown token or time in saved path.');
      }
    }
    for (const event of events) {
      if (!Number.isInteger(event.start) || !Number.isInteger(event.end) ||
          event.start < 0 || event.start > event.end || event.end >= length) throw new Error('Invalid event span.');
      for (let col = event.start; col <= event.end; col++) spanAt[col] = event;
    }
    return { ...draw, events, spanAt };
  });
  return { draws, maxLength: Math.max(...draws.map(draw => draw.tokenIds.length)) };
}

// Returning an update function keeps selection in this component. The caller
// can reuse the same mounted grid when the patient or horizon changes.
export function mountForecastHeatmap(host, data, loader = loadAsset, onSource = () => {}, localOptions = {}) {
  const root = node('section', null, 'mh');
  const title = node('h3', 'Every draw, token by token');
  title.id = 'mh-title';
  root.setAttribute('aria-labelledby', title.id);
  root.append(title, node('p', 'Each row is one sampled future. Each column is one generated token position. The same position can fall on different days across draws.', 'mh-intro'));
  const state = node('div', null, 'mh-state');
  state.setAttribute('role', 'status');
  const body = node('div');
  body.hidden = true;
  const sourceBar = node('div', null, 'mh-source-bar');
  sourceBar.hidden = true;
  root.append(state, sourceBar, body);
  host.replaceChildren(root);

  let patient, horizon, seq = 0, paths = null, terms, describe, occurrences = [];
  let filter = 'all', row = 0, col = 0, families = [];
  let disposeFallback, displayedRuns;
  let sourceMode = 'archive';
  const labels = new Map(data.tasks.map(task => [task.key, task.label]));

  const filterBar = node('div', null, 'mh-nav');
  const filterLabel = node('label', 'Mark outcomes');
  const outcomeSelect = node('select');
  outcomeSelect.setAttribute('aria-label', 'Mark outcomes');
  outcomeSelect.append(new Option('All outcomes', 'all'));
  for (const [key, label] of labels) outcomeSelect.append(new Option(label, key));
  filterLabel.append(outcomeSelect);
  outcomeSelect.addEventListener('change', () => setFilter(outcomeSelect.value));
  const jump = node('div', null, 'mh-jump');
  const previous = button('Previous', 'Previous outcome occurrence');
  const next = button('Next', 'Next outcome occurrence');
  previous.addEventListener('click', () => jumpMatch(-1));
  next.addEventListener('click', () => jumpMatch(1));
  const matchCount = node('span', '', 'mh-match-count');
  matchCount.setAttribute('role', 'status');
  jump.append(matchCount, previous, next);
  filterBar.append(filterLabel, jump);

  const legend = node('div', null, 'mh-legend');
  legend.setAttribute('aria-label', 'Token types');
  for (const family of tokenFamilies) {
    const item = node('span', family.label);
    const swatch = node('i', '', 'mh-mini');
    swatch.style.backgroundColor = family.color;
    swatch.setAttribute('aria-hidden', 'true');
    item.prepend(swatch);
    legend.append(item);
  }
  const chart = node('div', null, 'mh-chart');
  const matrix = mountTokenMatrix(chart, move);
  const caption = node('p', '◆ marks an outcome within the selected horizon. Faded tokens fall after the horizon. White space follows the last token in a draw.', 'mh-caption');
  const instructions = node('p', 'Tap the map or use its arrow keys to inspect a token. You can also enter a draw and position below.', 'mh-keys');
  instructions.id = 'mh-keys';

  const locator = node('div', null, 'mh-locator');
  const drawLabel = node('label', 'Draw');
  const drawSelect = node('select');
  drawSelect.setAttribute('aria-label', 'Draw');
  drawLabel.append(drawSelect);
  drawSelect.addEventListener('change', () => move(Number(drawSelect.value), col));
  const positionLabel = node('label', 'Token position');
  const position = node('input');
  position.type = 'number'; position.min = '1'; position.step = '1';
  positionLabel.append(position);
  function setPosition() {
    move(row, Number.isSafeInteger(position.valueAsNumber) ? position.valueAsNumber - 1 : col);
  }
  position.addEventListener('change', setPosition);
  position.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); setPosition(); }
  });
  const backToken = button('‹', 'Previous token');
  const nextToken = button('›', 'Next token');
  backToken.addEventListener('click', () => move(row, col - 1));
  nextToken.addEventListener('click', () => move(row, col + 1));
  const stepper = node('div', null, 'mh-stepper');
  stepper.append(backToken, nextToken);
  locator.append(drawLabel, positionLabel, stepper);

  const readout = node('div', null, 'mh-readout');
  readout.setAttribute('role', 'status');
  readout.setAttribute('aria-atomic', 'true');
  const local = node('details', null, 'mh-local-drawer');
  local.append(node('summary', 'Use your own draws'));
  const localPanel = node('div', null, 'mh-state');
  local.append(localPanel);
  body.append(filterBar, legend, chart, caption, instructions, locator, readout, local);

  let drawerVersion = 0;
  function clearLocalControls() {
    drawerVersion++;
    disposeFallback?.();
    disposeFallback = null;
    localPanel.replaceChildren();
  }
  local.addEventListener('toggle', async () => {
    if (!paths || !local.open) {
      if (paths) clearLocalControls();
      return;
    }
    const version = ++drawerVersion;
    localPanel.textContent = 'Loading local options…';
    try {
      const {mountForecastFallback} = await import('./forecast-local-view.js');
      if (version !== drawerVersion || !paths || !local.open) return;
      disposeFallback = mountForecastFallback(localPanel, {
        ...localOptions, patient, language:localOptions.language ?? loadLanguage,
        onResult: asset => { if (version === drawerVersion) accept(asset); },
      });
    } catch {
      if (version === drawerVersion) localPanel.textContent = 'Local sampling could not load. Close and reopen these controls to try again.';
    }
  });

  function refreshMatches() {
    occurrences = [];
    for (const [r, draw] of paths.draws.entries()) {
      for (const event of draw.events) {
        const at = draw.elapsedSeconds[event.start];
        if (at > 0 && at <= horizon * daySeconds && (filter === 'all' || filter === event.key)) {
          occurrences.push({ ...event, row: r });
        }
      }
    }
    occurrences.sort((a, b) => a.start - b.start || a.row - b.row);
    const matchedDraws = new Set(occurrences.map(hit => hit.row)).size;
    matchCount.textContent = plural(occurrences.length, 'occurrence') + ' across ' +
      plural(matchedDraws, 'draw') + ' by day ' + horizon;
    previous.disabled = next.disabled = !occurrences.length;
  }

  function jumpMatch(direction) {
    if (!occurrences.length) return;
    const onSpan = paths.draws[row].spanAt[col];
    const start = onSpan?.start ?? col;
    const index = direction > 0
      ? occurrences.findIndex(hit => hit.start > start || (hit.start === start && hit.row > row))
      : occurrences.findLastIndex(hit => hit.start < start || (hit.start === start && hit.row < row));
    const hit = occurrences[index < 0 ? (direction > 0 ? 0 : occurrences.length - 1) : index];
    move(hit.row, hit.start);
  }

  function renderReadout() {
    const draw = paths.draws[row], position = col + 1;
    readout.replaceChildren(node('p', `Draw ${row + 1} · Token ${position}`, 'mh-location'));
    if (col >= draw.tokenIds.length) {
      readout.append(node('h4', 'Draw ended'), node('p', `This draw ended after ${plural(draw.tokenIds.length, 'generated token')}.`));
    } else {
      const id = draw.tokenIds[col], { token, category } = terms[id];
      const description = describe(id, terms);
      const event = draw.spanAt[col];
      const timing = approximateTime(draw.elapsedSeconds[col]);
      const beyond = draw.elapsedSeconds[col] > horizon * daySeconds;
      const outcome = event && draw.elapsedSeconds[event.start] > 0 && !beyond ? labels.get(event.key) : null;
      readout.append(node('h4', description.label));
      if (description.detail && description.detail !== token) readout.append(node('p', description.detail));
      const raw = node('p', null, 'mh-token-id');
      const entry = node('a', 'ID ' + id);
      entry.href = new URL('../dictionary.html#token-' + id, import.meta.url).href;
      raw.append(node('code', token), entry, node('span', category.replaceAll('_', ' ')));
      readout.append(raw);
      let detail = timing + '.';
      if (beyond) detail += ' This position falls beyond the selected horizon.';
      if (outcome) {
        detail += ' Counts toward ' + outcome.toLowerCase() + '.';
        if (event.end > event.start) detail += ` Positions ${event.start + 1}–${event.end + 1} encode one occurrence.`;
      }
      readout.append(node('p', detail));
    }
    const statuses = data.tasks.map(task => [task.label, data.classify(displayedRuns[row], task.key, horizon).status]);
    const hits = statuses.filter(([, status]) => status === 'present').map(([label]) => label);
    const unresolved = statuses.filter(([, status]) => status === 'unknown').length;
    const contribution = hits.length ? 'Outcomes in this draw · ' + hits.join(' · ') + '.' : 'No tracked outcome occurred during the available follow-up within this horizon.';
    readout.append(node('p', contribution + (unresolved ? ' ' + plural(unresolved, 'outcome') + ' unresolved.' : ''), 'mh-contribution'));
  }

  function move(nextRow, nextCol) {
    if (!paths) return;
    row = Math.max(0, Math.min(paths.draws.length - 1, nextRow));
    col = Math.max(0, Math.min(paths.maxLength - 1, nextCol));
    drawSelect.value = String(row);
    position.value = String(col + 1);
    backToken.disabled = col === 0;
    nextToken.disabled = col === paths.maxLength - 1;
    matrix.select(row, col);
    renderReadout();
  }

  function setFilter(key) {
    filter = key;
    outcomeSelect.value = key;
    if (!paths) return;
    refreshMatches();
    matrix.update(paths, families, occurrences, horizon * daySeconds);
    if (occurrences.length && key !== 'all') move(occurrences[0].row, occurrences[0].start);
    else move(row, col);
  }

  function render(reset) {
    if (reset) {
      drawSelect.replaceChildren(...paths.draws.map((_, i) => new Option(String(i + 1), String(i))));
      position.max = String(paths.maxLength);
    }
    refreshMatches();
    state.hidden = true; body.hidden = false;
    matrix.update(paths, families, occurrences, horizon * daySeconds);
    if (reset) move(occurrences[0]?.row ?? 0, occurrences[0]?.start ?? 0);
    else move(row, col);
  }

  function accept(asset) {
    const runs = asset.runs ?? patient.runs;
    const prepared = prepare({ ...patient, runs }, asset.trace, asset.vocabulary, data.tasks);
    paths = prepared; terms = asset.vocabulary; describe = asset.describeToken; displayedRuns = runs;
    families = terms.map(entry => tokenFamily(entry.category));
    sourceMode = asset.mode ?? 'archive';
    clearLocalControls(); local.open = false;
    sourceBar.hidden = sourceMode === 'archive';
    sourceBar.replaceChildren();
    if (!sourceBar.hidden) {
      const label = sourceMode === 'fresh'
        ? `Fresh browser sample · Seed ${asset.seed}. The heatmap and patient estimates use these 32 new draws.`
        : 'Local trace file · Draw lengths, event clocks and outcomes match the archived summaries.';
      const restore = button('Restore archived draws');
      restore.addEventListener('click', () => {
        paths = null; displayedRuns = patient.runs; sourceMode = 'archive';
        onSource(null);
        loadSaved();
      });
      sourceBar.append(node('p', label), restore);
    }
    render(true);
    if (sourceMode !== 'archive') onSource({ patientId:patient.id, runs, mode:sourceMode, seed:asset.seed });
  }

  async function showFallback(request) {
    paths = null; body.hidden = sourceBar.hidden = true; state.hidden = false;
    state.removeAttribute('role'); state.textContent = 'Loading local options…';
    try {
      const {mountForecastFallback} = await import('./forecast-local-view.js');
      if (request !== seq) return;
      disposeFallback?.();
      disposeFallback = mountForecastFallback(state, {
        ...localOptions, patient, language:localOptions.language ?? loadLanguage,
        onRetry: () => loadSaved(),
        onResult: asset => { if (request === seq) accept(asset); },
      });
    } catch {
      if (request !== seq) return;
      const retry = button('Retry saved paths');
      retry.addEventListener('click', loadSaved, {once:true});
      const guide = node('a', 'Reproduce the token traces');
      guide.href = 'https://github.com/eotles/SEEK-release/blob/main/docs/project-page.md#forecast-experiments';
      state.replaceChildren(node('p', 'The archived estimates are available. Token details could not be loaded.'), retry, guide);
    }
  }

  async function loadSaved() {
    const request = ++seq;
    clearLocalControls(); local.open = false;
    paths = null; body.hidden = sourceBar.hidden = true; state.hidden = false;
    state.setAttribute('role', 'status');
    state.textContent = 'Loading generated tokens…';
    try {
      const asset = await loader(patient.id);
      if (request === seq) accept(asset);
    } catch {
      if (request === seq) await showFallback(request);
    }
  }

  async function update(nextPatient, nextHorizon) {
    const changed = patient?.id !== nextPatient.id;
    patient = nextPatient; horizon = nextHorizon;
    if (!changed) { if (paths) render(false); return; }
    displayedRuns = patient.runs;
    sourceMode = 'archive';
    await loadSaved();
  }
  function highlight(key) {
    if (!labels.has(key)) return;
    setFilter(key);
    if (paths) {
      outcomeSelect.focus({preventScroll: true});
      root.scrollIntoView({block: 'start'});
    }
  }
  return { update, highlight };
}
