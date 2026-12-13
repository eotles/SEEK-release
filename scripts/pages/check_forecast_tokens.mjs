// Audit the shipped heatmap data without installing the model or its dependencies.
// Run with node scripts/pages/check_forecast_tokens.mjs [--trace-dir PATH] [--strict].
import assert from 'node:assert/strict';
import {access, readFile} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {createTokenAxis, tokenCellCenter, tokenFamily, tokensThroughHorizon} from '../../docs/lab/forecast-matrix.js';
import {prepareForecasts} from '../../docs/lab/forecast-analytics.js';
import {loadForecastTokens} from '../../docs/lab/forecast-tokens.js';

const readJson = async url => JSON.parse(await readFile(url, 'utf8'));
const lab = new URL('../../docs/lab/', import.meta.url);
const {values} = parseArgs({options: {'trace-dir': {type: 'string'}, strict: {type: 'boolean'}}});
const directory = values['trace-dir'] ?? fileURLToPath(new URL('forecast-tokens/', lab));
globalThis.fetch = async url => ({ok: true, json: () => readJson(join(directory, basename(fileURLToPath(url))))});
const raw = await readJson(new URL('forecast-samples.json', lab));
const {vocabulary} = await readJson(new URL('cases.json', lab));
for (const {category} of vocabulary) assert.ok(tokenFamily(category), 'Missing matrix color for ' + category);
const {classify} = prepareForecasts(raw);
const day = 86400;
const maxDay = Math.max(...raw.horizons);
const maxSeconds = maxDay * day;
const roundDays = seconds => Number((seconds / day).toFixed(9));
const units = {m: 60, h: 3600, d: day, w: 7 * day, mo: 30 * day};
const singleCodes = new Map(raw.outcomes.flatMap(task => task.codes.map(code => [code, task.id])));
const terminals = new Map([['[DEATH]', 'death'], ['[TIMELINE_END]', 'timeline_end'], ['[PATIENT_SEPARATOR]', 'patient_boundary']]);

function seconds(text) {
  const [, count, unit] = /^(\d+)(mo|w|d|h|m)$/.exec(text);
  return Number(count) * units[unit];
}

// Release time buckets are explicit ranges. A run consisting only of the
// largest bucket uses 0.75 of its upper bound for a singleton, or n upper
// bounds for a repeated run (see IncrementalFutureSemanticMatcher).
function clockFor(tokens) {
  const stamps = [];
  let committed = 0;
  let gaps = [];
  for (const token of tokens) {
    if (token.startsWith('TIME//')) {
      gaps.push(token.slice(6));
      const value = gaps.every(gap => gap === '3mo-6mo')
        ? (gaps.length === 1 ? 0.75 : gaps.length) * seconds('6mo')
        : gaps.reduce((sum, gap) => {
            const [low, high] = gap.split('-');
            return sum + (seconds(low) + seconds(high)) / 2;
          }, 0);
      stamps.push(committed + value);
    } else {
      committed = stamps.at(-1) ?? 0;
      gaps = [];
      stamps.push(committed);
    }
  }
  return stamps;
}

function outcomesFor(tokens, stamps) {
  const events = [];
  for (let start = 0; start < tokens.length; start++) {
    if (stamps[start] <= 0 || stamps[start] > maxSeconds) continue;
    let end = start;
    let code = tokens[start];
    const first = /^(ICD10CM|ATC)\/\/1-3\/\/(.+)$/.exec(code);
    if (first) {
      const [, system, prefix] = first;
      let value = prefix;
      for (const part of ['4-5', '6-7']) {
        const next = tokens[end + 1];
        const header = system + '//' + part + '//';
        if (!next?.startsWith(header)) break;
        value += next.slice(header.length);
        end++;
      }
      if (system === 'ICD10CM' && value.length > 3) value = value.slice(0, 3) + '.' + value.slice(3);
      code = system + '//' + value;
    }
    const key = /^ATC\/\/[A-Z]\d{2}[A-Z]{2}\d{2}$/.test(code) ? 'medication' : singleCodes.get(code);
    if (key) events.push({start, end, key});
  }
  return events;
}

function checkMatrixGeometry(draws, horizonSeconds, expectedBreakpoint) {
  const lengths = draws.map(draw => tokensThroughHorizon(draw.elapsedSeconds, horizonSeconds));
  const longest = Math.max(...lengths);
  for (const width of [270, 1100]) {
    const axis = createTokenAxis(lengths, width);
    assert.equal(axis.maxLength, longest);
    if (expectedBreakpoint !== undefined) assert.equal(axis.breakpoint, expectedBreakpoint);
    assert.equal(axis.columnAt(-1), -1);
    assert.equal(axis.columnAt(width), -1);
    if (!longest) {
      assert.equal(axis.columnAt(width / 2), -1);
      continue;
    }
    assert.equal(axis.columnAt(axis.edge(longest)), -1);
    if (axis.breakpoint !== null) {
      const split = axis.breakpoint;
      assert.ok(split > 0 && split < longest);
      assert.ok(axis.edge(split + 1) - axis.edge(split) < axis.edge(1) - axis.edge(0));
    }
    // The first and last half of a cell must both map to its token, including
    // the two cells adjacent to a scale change and positions in a dense tail.
    for (let col = 0; col < longest; col++) {
      const x0 = axis.edge(col), x1 = axis.edge(col + 1);
      assert.ok(x1 > x0);
      assert.equal(axis.columnAt(x0), col);
      assert.equal(axis.columnAt(x0 + .25 * (x1 - x0)), col);
      assert.equal(axis.columnAt(x1 - .25 * (x1 - x0)), col);
    }
    for (const [row, draw] of draws.entries()) {
      for (const {start, end} of draw.events) {
        if (start >= lengths[row]) continue;
        const {x, y} = tokenCellCenter(row, start, axis);
        assert.equal(x, (axis.edge(start) + axis.edge(start + 1)) / 2);
        assert.equal(axis.columnAt(x), start, 'Marker must select its first token');
        assert.equal(x, tokenCellCenter(0, start, axis).x, 'Draws must share a token axis');
        assert.equal(y, tokenCellCenter(row, end, axis).y, 'One outcome must stay in its row');
        if (row > 0) assert.ok(y > tokenCellCenter(row - 1, start, axis).y);
      }
    }
  }
}

// ED-01 and ED-26 have a few very long in-window draws. ED-08 has many
// similarly long draws and retains a uniform scale at the same horizon.
const exampleBreakpoints = {'ED-01/90': 30, 'ED-26/30': 90, 'ED-08/30': null};
let paths = 0, tokenCount = 0, eventCount = 0;
for (const patient of raw.patients) {
  // An alternate trace directory may contain only a subset of the cohort.
  if (values['trace-dir'] && !values.strict) {
    try {
      await access(join(directory, patient.id + '.json'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      console.log(patient.id + ' has no trace in the supplied directory.');
      continue;
    }
  }
  const detail = await loadForecastTokens(patient.id);
  assert.equal(detail.draws.length, patient.draws.length);
  for (const h of raw.horizons) {
    checkMatrixGeometry(detail.draws, h * day, exampleBreakpoints[`${patient.id}/${h}`]);
  }
  for (const [j, trace] of detail.draws.entries()) {
    const archived = patient.draws[j];
    const tokens = trace.tokenIds.map(id => vocabulary[id].token);
    const stamps = clockFor(tokens);
    assert.equal(tokens.length, archived.tokens);
    assert.deepEqual(trace.elapsedSeconds, stamps);
    const events = outcomesFor(tokens, stamps);
    assert.deepEqual(trace.events, events);
    assert.deepEqual(events.map(({start, key}) => [roundDays(stamps[start]), key]), archived.events);
    assert.ok(tokens.slice(0, -1).every((t, i) => !terminals.has(t) && stamps[i] <= maxSeconds));
    const last = stamps.at(-1);
    const stop = terminals.get(tokens.at(-1)) ?? (last > maxSeconds ? 'horizon' : 'token_cap');
    if (stop === 'token_cap') assert.equal(tokens.length, 512);
    const coverage = stop === 'death' || stop === 'horizon' ? maxSeconds : last;
    assert.equal(archived.status, stop);
    assert.equal(archived.clockDays, roundDays(last));
    assert.equal(archived.coverageDays, roundDays(coverage));
    for (const h of raw.horizons) {
      // A gap token is dated when it finishes. Ties at the cutoff are included,
      // even when several subsequent clinical tokens share that timestamp.
      const horizonSeconds = h * day;
      const inWindow = stamps.filter(stamp => stamp <= horizonSeconds).length;
      const visible = tokensThroughHorizon(trace.elapsedSeconds, horizonSeconds);
      assert.equal(visible, inWindow, `${patient.id}, draw ${j + 1}, day ${h}`);
      for (const {start, end} of events) {
        assert.equal(start < visible, stamps[start] <= horizonSeconds);
        assert.equal(end < visible, start < visible, 'Horizon cuts through an outcome');
      }
      for (const {id} of raw.outcomes) {
        const hit = events.find(e => e.key === id && stamps[e.start] <= h * day);
        assert.deepEqual(classify(archived, id, h), {
          status: hit ? 'present' : coverage >= h * day ? 'absent' : 'unknown',
          hitDay: hit ? roundDays(stamps[hit.start]) : null,
        });
      }
    }
    paths++;
    eventCount += events.length;
    tokenCount += tokens.length;
  }
}
console.log(`Verified ${tokenCount} generated tokens, ${eventCount} outcome spans, ${paths} stop reasons, and clipped matrix coordinates at all four horizons.`);
