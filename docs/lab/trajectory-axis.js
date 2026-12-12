const DAY = 86400;
const LONG_GAP = 'TIME//3mo-6mo';
const units = {m: 60, h: 3600, d: DAY, w: 7 * DAY, mo: 30 * DAY};

function midpoint(token) {
  const [, low, lowUnit, high, highUnit] = /^TIME\/\/(\d+)(mo|[mhdw])-(\d+)(mo|[mhdw])$/.exec(token);
  return (Number(low) * units[lowUnit] + Number(high) * units[highUnit]) / 2;
}

// Clinical timestamps use the release's representative duration for each complete
// gap. Evaluate mixed runs as a whole so their intermediate positions stay monotone.
export function timelineClock(ids, vocabulary) {
  const clock = [0];
  for (let start = 0; start < ids.length;) {
    const first = vocabulary[ids[start]].token;
    if (!first.startsWith('TIME//')) {
      clock.push(clock.at(-1));
      start++;
      continue;
    }
    let end = start + 1;
    while (end < ids.length && vocabulary[ids[end]].token.startsWith('TIME//')) end++;
    const repeatedLong = end - start > 1 && ids.slice(start, end).every(id => vocabulary[id].token === LONG_GAP);
    for (let i = start; i < end; i++) {
      let duration = midpoint(vocabulary[ids[i]].token);
      if (repeatedLong && i > start) duration = (i === start + 1 ? 225 : 180) * DAY;
      clock.push(clock.at(-1) + duration);
    }
    start = end;
  }
  return clock;
}

const number = value => Number(value.toPrecision(3)).toLocaleString('en-US', {maximumFractionDigits: 3});

function unitFor(seconds) {
  if (seconds >= 2 * 365 * DAY) return {seconds: 365 * DAY, short: 'yr', long: 'year'};
  if (seconds >= DAY) return {seconds: DAY, short: 'd', long: 'day'};
  if (seconds >= 3600) return {seconds: 3600, short: 'h', long: 'hour'};
  return {seconds: 60, short: 'min', long: 'minute'};
}

function timeTicks(low, high, scale, width) {
  if (low === high) return [{x: scale(0), label: '0'}];
  const unit = unitFor(high - low);
  const minimum = (high - low) / unit.seconds / Math.max(2, Math.floor(width / 85));
  const magnitude = 10 ** Math.floor(Math.log10(minimum));
  const step = [1, 2, 5, 10].find(value => value * magnitude >= minimum) * magnitude;
  const ticks = [];
  for (let i = Math.ceil(low / unit.seconds / step); i <= Math.floor(high / unit.seconds / step); i++) {
    const value = i * step;
    const label = value ? `${value < 0 ? '−' : '+'}${number(Math.abs(value))} ${unit.short}` : '0';
    ticks.push({x: scale(value * unit.seconds), label});
  }
  return ticks;
}

export function trajectoryAxis({mode, prompt, vocabulary, paths, left, right}) {
  const boundary = prompt.length;
  const history = timelineClock(prompt, vocabulary);
  const cutoff = history[boundary];
  const predicted = new Map();
  let high = 0;
  for (const path of paths) {
    const clock = timelineClock([...prompt, ...path.ids], vocabulary);
    const relative = clock.slice(boundary).map(value => value - clock[boundary]);
    predicted.set(path.key, relative);
    high = Math.max(high, relative.at(-1));
  }
  const low = -cutoff;
  const time = mode === 'time';
  const span = right - left;
  const scale = value => high === low ? (right + left) / 2 : left + span * (value - low) / (high - low);
  const maxPosition = boundary + Math.max(1, ...paths.map(path => path.ids.length));
  function elapsed(key, position) {
    return position <= boundary ? history[position] - cutoff : predicted.get(key)?.[position - boundary];
  }
  function x(position, key) {
    return time ? scale(elapsed(key, position)) : left + span * position / maxPosition;
  }
  function elapsedLabel(key, position) {
    const seconds = elapsed(key, position);
    if (!Number.isFinite(seconds)) return '';
    if (!seconds) return 'At the sampling point';
    const unit = unitFor(Math.abs(seconds));
    const value = number(Math.abs(seconds) / unit.seconds);
    return `About ${value} ${unit.long}${value === '1' ? '' : 's'} ${seconds < 0 ? 'before' : 'after'} sampling`;
  }
  let ticks;
  if (time) {
    ticks = timeTicks(low, high, scale, span);
  } else {
    const positions = new Set([1, boundary]);
    if (x(maxPosition) - x(boundary) >= 24) positions.add(maxPosition);
    const step = span < 420 ? 16 : 8;
    for (let i = boundary + step; i < maxPosition; i += step) if (x(maxPosition) - x(i) > 25) positions.add(i);
    ticks = [...positions].map(pos => ({x: x(pos), label: String(pos)}));
  }
  return {time, x, ticks, elapsedLabel, elapsed};
}
