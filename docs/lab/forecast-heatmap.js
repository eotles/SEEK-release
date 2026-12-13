// Token positions are true model draws. Elapsed time and clinical event spans
// come from the same matcher used for the five patient-level estimates.
import { mountTokenMatrix, tokenFamilies, tokenFamily, tokensThroughHorizon } from './forecast-matrix.js';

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

const statusNames = {present:'Present', absent:'Absent', unknown:'Unresolved'};

function statusSummary(states, all) {
  if (!all) {
    const {label, status} = states[0];
    return {short:{present:'✓ Yes', absent:'− No', unknown:'? Unknown'}[status],
      label:label + ' · ' + statusNames[status], status};
  }
  const present = states.filter(item => item.status === 'present').length;
  const unknown = states.filter(item => item.status === 'unknown').length;
  return {
    short:present + ' found' + (unknown ? ' ?' : ''),
    label:present + ' present, ' + (states.length - present - unknown) + ' absent, ' + unknown + ' unresolved',
    status:present ? 'present' : unknown ? 'unknown' : 'absent',
  };
}

function spanLabel(event) {
  return event.start === event.end ? 'Token ' + (event.start + 1) : 'Tokens ' + (event.start + 1) + '–' + (event.end + 1);
}

function prepare(patient, trace, vocabulary, tasks) {
  if (trace.patientId !== patient.id || trace.draws.length !== patient.runs.length) {
    throw new Error('Saved paths differ from the selected forecasts.');
  }
  const allowed = new Set(tasks.map(task => task.key));
  const draws = trace.draws.map((draw, row) => {
    const length = draw.tokenIds.length;
    if (length !== draw.elapsedSeconds.length || length !== patient.runs[row].tokens) {
      throw new Error('Saved path length mismatch.');
    }
    const events = draw.events.filter(event => allowed.has(event.key));
    const spanAt = new Array(length);
    for (let col = 0; col < length; col++) {
      if (!vocabulary[draw.tokenIds[col]] || !Number.isFinite(draw.elapsedSeconds[col]) || draw.elapsedSeconds[col] < 0) {
        throw new Error('Unknown token or time in saved path.');
      }
      if (col && draw.elapsedSeconds[col] < draw.elapsedSeconds[col - 1]) {
        throw new Error('The token clock runs backward in this draw.');
      }
    }
    for (const event of events) {
      if (!Number.isInteger(event.start) || !Number.isInteger(event.end) ||
          event.start < 0 || event.start > event.end || event.end >= length) throw new Error('Invalid event span.');
      for (let col = event.start; col <= event.end; col++) spanAt[col] = event;
    }
    return { ...draw, events, spanAt };
  });
  return draws;
}

function clipToHorizon(source, horizonSeconds) {
  const draws = source.map(draw => {
    const limit = tokensThroughHorizon(draw.elapsedSeconds, horizonSeconds);
    return {
      tokenIds: draw.tokenIds.slice(0, limit),
      elapsedSeconds: draw.elapsedSeconds.slice(0, limit),
      spanAt: draw.spanAt.slice(0, limit),
      events: draw.events.filter(event => event.start < limit),
    };
  });
  return {draws, maxLength: Math.max(0, ...draws.map(draw => draw.tokenIds.length))};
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

  let patient, horizon, seq = 0, fullDraws = [], paths = null, terms, describe, occurrences = [];
  let hitsByRow = [], statesByRow = [], rowSummaries = [], inspectedRow = -1;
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
  const matrix = mountTokenMatrix(chart, move, describePreview);
  const statusColumn = node('div', null, 'mh-status-column');
  const overview = node('div', null, 'mh-overview');
  overview.append(chart, statusColumn);
  const caption = node('p', '', 'mh-caption');
  const instructions = node('p', 'Hover to preview a token. Click, tap or use the arrow keys to select it. You can also enter a draw and position below.', 'mh-keys');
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
  const evidence = node('section', null, 'mh-evidence');
  evidence.setAttribute('aria-labelledby', 'mh-evidence-title');
  const local = node('details', null, 'mh-local-drawer');
  local.append(node('summary', 'Use your own draws'));
  const localPanel = node('div', null, 'mh-state');
  local.append(localPanel);
  body.append(filterBar, legend, overview, caption, instructions, locator, readout, evidence, local);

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
    inspectedRow = -1;
    const all = filter === 'all';
    const tasks = data.tasks.filter(task => all || task.key === filter);
    statesByRow = displayedRuns.map(run => tasks.map(({key, label}) =>
      ({key, label, status:data.classify(run, key, horizon).status})));
    rowSummaries = statesByRow.map(states => statusSummary(states, all));
    hitsByRow = paths.draws.map((draw, r) => draw.events
      .filter(event => draw.elapsedSeconds[event.start] > 0 && (all || filter === event.key))
      .map(event => ({...event, row:r})));
    occurrences = hitsByRow.flat();
    occurrences.sort((a, b) => a.start - b.start || a.row - b.row);
    const matchedDraws = new Set(occurrences.map(hit => hit.row)).size;
    matchCount.textContent = plural(occurrences.length, 'occurrence') + ' across ' +
      plural(matchedDraws, 'draw') + ' by day ' + horizon;
    previous.disabled = next.disabled = !occurrences.length;
    statusColumn.replaceChildren(node('span', all ? 'Outcomes' : 'Outcome', 'mh-column-title'));
    drawSelect.replaceChildren();
    for (const [r, summary] of rowSummaries.entries()) {
      const label = 'Draw ' + (r + 1) + ' · ' + summary.label;
      const option = document.createElement('option');
      option.value = String(r);
      option.textContent = (r + 1) + ' · ' + summary.short;
      option.setAttribute('aria-label', label);
      drawSelect.append(option);
      const mark = button(summary.short, label);
      mark.className = 'mh-row-status';
      mark.dataset.status = summary.status;
      mark.tabIndex = -1; // The Draw selector and canvas arrows navigate all rows from one tab stop.
      mark.title = label;
      mark.addEventListener('click', () => move(r, hitsByRow[r][0]?.start ?? 0));
      statusColumn.append(mark);
    }
    const mapKey = 'A diamond marks an outcome’s first token. An underline joins a multi-token match.';
    caption.textContent = paths.maxLength
      ? 'Showing tokens through day ' + horizon + '. ' + mapKey + ' ' + (all
        ? 'Each row counts distinct outcomes found. A ? means at least one outcome is unresolved.'
        : 'Yes means the outcome occurred. No means follow-up covers the window without a match. ? means follow-up ended early.')
      : 'No generated tokens fall within the ' + horizon + '-day window for any draw. Select a draw below to see its outcome status.';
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

  function tokenInfo(r, c) {
    const draw = paths.draws[r], id = draw.tokenIds[c];
    const {token, category} = terms[id];
    const description = describe(id, terms);
    const timing = approximateTime(draw.elapsedSeconds[c]);
    const event = draw.spanAt[c];
    const matched = event && draw.elapsedSeconds[event.start] > 0;
    let meaning = matched
      ? spanLabel(event) + ' · Counts toward ' + labels.get(event.key) + '.'
      : 'No tracked outcome uses this token.';
    if (filter !== 'all' && (!matched || event.key !== filter)) {
      meaning = (matched ? meaning + ' ' : '') + 'No match for ' + labels.get(filter).toLowerCase() + ' here.';
    }
    return {id, token, category, description, timing, meaning};
  }

  function describePreview(r, c) {
    const {id, description, timing, meaning} = tokenInfo(r, c);
    const context = ['Draw ' + (r + 1) + ' · Token ' + (c + 1) + ' · ID ' + id,
      description.detail, timing, meaning].filter(Boolean).join('\n');
    return {label:description.label, context};
  }

  function renderEvidence() {
    if (inspectedRow === row) return;
    inspectedRow = row;
    const states = statesByRow[row];
    evidence.hidden = !states;
    if (!states) return;
    const heading = node('h4', 'Draw ' + (row + 1) + ' · ' + (filter === 'all' ? 'All outcomes' : labels.get(filter)));
    heading.id = 'mh-evidence-title';
    evidence.replaceChildren(heading);
    if (filter === 'all') {
      for (const status of ['present', 'absent', 'unknown']) {
        const group = states.filter(result => result.status === status);
        if (!group.length) continue;
        const line = node('p', null, 'mh-outcome-line');
        line.append(node('strong', statusNames[status] + ' by day ' + horizon + ' · '),
          document.createTextNode(group.map(result => result.label).join(', ')));
        evidence.append(line);
      }
    } else {
      const {status} = states[0];
      const line = node('p', null, 'mh-outcome-line');
      line.append(node('strong', statusNames[status] + ' by day ' + horizon + '. '),
        document.createTextNode({
          present:'This draw counts once in the estimate, even if the outcome repeats.',
          absent:'Follow-up covers the window with no match. This draw counts as a known negative.',
          unknown:'Follow-up ended before the horizon with no match. This draw is excluded from the estimate.',
        }[status]));
      evidence.append(line);
    }
    const hits = hitsByRow[row];
    if (!hits.length) return;
    const group = node(hits.length > 3 ? 'details' : 'div', null, 'mh-spans');
    group.append(node(hits.length > 3 ? 'summary' : 'p', plural(hits.length, 'matching token span')));
    const list = node('ul');
    for (const hit of hits) {
      const item = node('li');
      const select = button(spanLabel(hit));
      select.addEventListener('click', () => move(row, hit.start));
      item.append(select);
      if (filter === 'all') item.append(document.createTextNode(' · ' + labels.get(hit.key)));
      list.append(item);
    }
    group.append(list);
    evidence.append(group);
  }

  function renderReadout() {
    const draw = paths.draws[row], position = col + 1;
    if (!draw) {
      readout.replaceChildren(node('p', 'No draws are available for this patient.'));
      return;
    }
    readout.replaceChildren(node('p', 'Draw ' + (row + 1) +
      (draw.tokenIds.length ? ' · Token ' + position : ''), 'mh-location'));
    if (!draw.tokenIds.length) {
      readout.append(node('h4', 'No tokens through day ' + horizon));
      const firstTime = fullDraws[row].elapsedSeconds[0];
      if (firstTime != null) readout.append(node('p', 'The first generated token occurs ' + approximateTime(firstTime).toLowerCase() + '.'));
    } else {
      const {id, token, category, description, timing, meaning} = tokenInfo(row, col);
      readout.append(node('h4', description.label));
      if (description.detail && description.detail !== token) readout.append(node('p', description.detail));
      const raw = node('p', null, 'mh-token-id');
      const entry = node('a', 'ID ' + id);
      entry.href = new URL('../dictionary.html#token-' + id, import.meta.url).href;
      raw.append(node('code', token), entry, node('span', category.replaceAll('_', ' ')));
      readout.append(raw);
      readout.append(node('p', timing + '. ' + meaning));
    }
  }

  function move(nextRow, nextCol) {
    if (!paths) return;
    statusColumn.children[row + 1]?.removeAttribute('aria-current');
    row = Math.max(0, Math.min(paths.draws.length - 1, nextRow));
    statusColumn.children[row + 1]?.setAttribute('aria-current', 'true');
    const length = paths.draws[row]?.tokenIds.length ?? 0;
    col = Math.max(0, Math.min(length - 1, nextCol));
    drawSelect.value = String(row);
    drawSelect.disabled = paths.draws.length === 0;
    position.disabled = length === 0;
    position.max = String(Math.max(1, length));
    position.value = length ? String(col + 1) : '';
    backToken.disabled = col === 0;
    nextToken.disabled = col + 1 >= length;
    matrix.select(row, col);
    renderReadout();
    renderEvidence();
  }

  function setFilter(key) {
    filter = key;
    outcomeSelect.value = key;
    if (!paths) return;
    refreshMatches();
    matrix.update(paths, families, hitsByRow);
    if (occurrences.length && key !== 'all') move(occurrences[0].row, occurrences[0].start);
    else move(row, col);
  }

  function render(reset) {
    paths = clipToHorizon(fullDraws, horizon * daySeconds);
    overview.hidden = legend.hidden = instructions.hidden = paths.maxLength === 0;
    refreshMatches();
    state.hidden = true; body.hidden = false;
    matrix.update(paths, families, hitsByRow);
    if (reset) move(occurrences[0]?.row ?? Math.max(0, paths.draws.findIndex(draw => draw.tokenIds.length)), occurrences[0]?.start ?? 0);
    else move(row, col);
  }

  function accept(asset) {
    const runs = asset.runs ?? patient.runs;
    const prepared = prepare({ ...patient, runs }, asset.trace, asset.vocabulary, data.tasks);
    fullDraws = prepared; terms = asset.vocabulary; describe = asset.describeToken; displayedRuns = runs;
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
