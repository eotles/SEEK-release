import { patientProfiles } from './patient-profiles.js';
import {saveForecastSelection, selectedHorizon} from './forecast-location.js';
import { mountForecastHeatmap } from './forecast-heatmap.js';

// Per-patient estimates use the same saved trajectories for every task.
function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function selectControl(labelText, options, value) {
  const label = el('label', labelText);
  const select = el('select');
  for (const [key, name] of options) select.append(new Option(name, String(key)));
  select.value = String(value);
  label.append(select);
  return { label, select };
}

function dayText(value) {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return 'At the start of follow-up';
  if (value < 1) return 'During the first day';
  return 'Day ' + Number(value.toFixed(1));
}

function statusText(status, observed) {
  if (status === 'present') return observed ? 'Observed' : 'Present';
  if (status === 'absent') return 'Absent';
  return 'Unresolved';
}

function statusClass(status) {
  if (status === 'present') return 'mt-yes';
  if (status === 'absent') return 'mt-no';
  return 'mt-incomplete';
}

function addHeading(row, text, scope) {
  const th = el('th', text);
  th.scope = scope;
  row.append(th);
  return th;
}

function percent(numerator, denominator) {
  if (!denominator) return null;
  return Math.round(100 * numerator / denominator);
}

function helpBlock(tasks) {
  const details = el('details');
  details.append(el('summary', 'Patient histories and outcome definitions'));
  details.append(el('p', 'Age is calculated from the synthetic birth and discharge dates. Visit descriptions use records linked to that ED encounter through discharge. Earlier conditions come from entries dated before the encounter began.'));
  details.append(el('p', 'One future can contain a visit, an A1c measurement and a diagnosis. Each contributes once to its own outcome estimate, even if it occurs several times in that future.'));
  const defs = el('ul', null, 'mt-definitions');
  for (const task of tasks) {
    const li = el('li');
    li.append(el('strong', task.label + '. '), document.createTextNode(task.description));
    defs.append(li);
  }
  details.append(defs);
  return details;
}

export function mountMultitask(host, data, initialPatientId) {
  const { patients, horizons, tasks, classify } = data;
  const section = el('section', null, 'mt-workbench');
  section.setAttribute('aria-label', 'Forecast for a synthetic patient');
  if (!patients.length || !horizons.length || !tasks.length) {
    section.append(el('p', 'No patient trajectories are available for this release.'));
    host.replaceChildren(section);
    return;
  }

  const example = patients.find(p => p.id === 'ED-08') ?? patients[0];
  function selectedPatient(query) {
    const id = query.get('patient') ?? initialPatientId;
    return patients.find(p => p.id === id) ?? example;
  }
  const query = new URLSearchParams(window.location.search);
  let patient = selectedPatient(query);
  let localSource = null;
  let horizon = selectedHorizon(horizons, query);

  const controls = el('div', null, 'mt-control-bar');
  function profileAge(profile) {
    const years = profile.age.match(/^(\d+) years?$/);
    return years ? 'Age ' + years[1] : 'Age ' + profile.age;
  }

  const choices = patients.map(p => {
    const profile = patientProfiles[p.sourceCaseId];
    return [p.id, profile ? [p.label, profile.title, profileAge(profile)].join(' · ') : p.label];
  });
  const patientControl = selectControl('Synthetic patient', choices, patient.id);
  const horizonControl = selectControl('Prediction horizon', horizons.map(h => [h, h + ' days']), horizon);
  controls.append(patientControl.label, horizonControl.label);
  const caseNote = el('div', '', 'mt-case-note');
  section.append(controls, caseNote);

  const panel = el('div', null, 'mt-table-wrap');
  const table = el('table', null, 'mt-outcomes');
  const caption = el('caption', '', 'sr-only');
  const head = table.createTHead().insertRow();
  const tbody = table.createTBody();
  for (const name of ['Outcome', 'Sampled futures', 'Observed record']) addHeading(head, name, 'col');
  table.prepend(caption);
  panel.append(table);
  const countsNote = el('p', '', 'mt-counts-note');
  const estimates = el('section', '', 'mt-estimates');
  const estimateHeading = el('h2');
  estimates.append(estimateHeading, panel, countsNote);

  const heatmapHost = el('div');
  const heatmap = mountForecastHeatmap(heatmapHost, data, undefined, source => {
    if (source && source.patientId !== patient.id) return;
    localSource = source;
    renderSummary(true, false);
  });
  const analysis = el('div', '', 'mt-analysis');
  analysis.append(estimates, heatmapHost);
  section.append(analysis, helpBlock(tasks));

  const live = el('p', null, 'sr-only');
  live.setAttribute('role', 'status');
  section.append(live);

  function renderSummary(announce = false, updateMap = true) {
    const selectedRuns = localSource?.runs ?? patient.runs;
    const scored = tasks.map(task => ({
      task, runs: selectedRuns.map(path => classify(path, task.key, horizon)),
      observed: classify(patient.observed, task.key, horizon),
    }));
    const n = selectedRuns.length;
    let anyUnknown = false;
    const profile = patientProfiles[patient.sourceCaseId];
    caseNote.replaceChildren();
    if (profile) {
      caseNote.append(el('h2', profile.title, 'mt-profile-title'),
        el('p', profileAge(profile) + ' at discharge · ' + profile.month, 'mt-profile-meta'),
        el('p', profile.summary, 'mt-profile-story'));
    }
    if (patient.history) caseNote.append(el('p', patient.history, 'mt-profile-counts'));
    const fresh = localSource?.mode === 'fresh';
    estimateHeading.textContent = (fresh ? 'New sample outcomes within ' : 'Outcomes within ') + horizon + ' days';
    caption.textContent = patient.label + ', ' + horizon + '-day outcomes across ' + n + (fresh ? ' new browser draws.' : ' archived SEEK-T draws.');
    tbody.replaceChildren();
    for (const { task, runs, observed } of scored) {
      const hits = runs.filter(result => result.status === 'present').length;
      const unknown = runs.filter(result => result.status === 'unknown').length;
      anyUnknown ||= unknown > 0;
      const known = n - unknown;
      const estimate = percent(hits, known);
      const row = tbody.insertRow();
      const outcomeHeading = addHeading(row, '', 'row');
      const showOutcome = el('button', task.label, 'mt-show-outcome');
      showOutcome.type = 'button';
      showOutcome.setAttribute('aria-label', 'Highlight ' + task.label.toLowerCase() + ' in the token heatmap');
      showOutcome.addEventListener('click', () => heatmap.highlight(task.key));
      outcomeHeading.append(showOutcome);

      const sampled = row.insertCell();
      const frequency = el('div', null, 'mt-frequency');
      const value = el('strong', estimate == null ? 'Unknown' : estimate + '%');
      frequency.append(value);
      if (estimate != null) {
        const meter = el('span', null, 'mt-meter');
        meter.setAttribute('aria-hidden', 'true');
        const fill = el('span');
        fill.style.width = estimate + '%';
        meter.append(fill);
        frequency.append(meter);
      }
      sampled.append(frequency);
      const supporting = el('small', hits + ' / ' + known + ' known draws', 'mt-support');
      if (unknown) supporting.append(el('span', unknown + ' unresolved of ' + n + ' · range ' +
        percent(hits, n) + '–' + percent(hits + unknown, n) + '%'));
      sampled.append(supporting);

      const actual = row.insertCell();
      const status = el('span', statusText(observed.status, true), 'mt-observed ' + statusClass(observed.status));
      actual.append(status);
      if (observed.status === 'present' && dayText(observed.hitDay)) {
        actual.append(el('small', dayText(observed.hitDay), 'mt-support'));
      }
    }
    countsNote.textContent = (fresh ? 'New browser sample (seed ' + localSource.seed + '). ' : '') +
      'All outcomes use the same ' + n + ' draws. ' + (anyUnknown
      ? 'Percentages use draws with known outcomes. The range shows the limits if every unresolved draw lacked or contained the event.'
      : 'The observed column follows one synthetic patient record.');
    if (updateMap) heatmap.update(patient, horizon);
    if (announce) live.textContent = caption.textContent;
  }

  patientControl.select.addEventListener('change', () => {
    patient = patients.find(p => String(p.id) === patientControl.select.value);
    localSource = null;
    saveForecastSelection({patient:patient.id, horizon});
    renderSummary(true);
  });
  horizonControl.select.addEventListener('change', () => {
    horizon = Number(horizonControl.select.value);
    saveForecastSelection({patient:patient.id, horizon});
    renderSummary(true);
  });
  window.addEventListener('popstate', () => {
    const query = new URLSearchParams(window.location.search);
    const next = selectedPatient(query), days = selectedHorizon(horizons, query);
    if (patient === next && horizon === days) return;
    if (patient !== next) localSource = null;
    patient = next;
    horizon = days;
    patientControl.select.value = patient.id;
    horizonControl.select.value = String(horizon);
    renderSummary(true);
  });
  renderSummary();
  host.replaceChildren(section);
}
