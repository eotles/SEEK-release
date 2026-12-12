import {createMapTooltip} from './map-tooltip.js';

// Each family comes from the category stored for that ID in the fitted vocabulary.
// Related categories share a color; outcomes are a separate layer on the plot.
export const tokenFamilies = [
  { label: 'Time gap', color: '#9ca8b4', categories: ['time'] },
  { label: 'Visit boundary', color: '#23675c', categories: ['encounter_start', 'encounter_end'] },
  { label: 'Visit context', color: '#55a6a2', categories: ['department_specialty', 'chief_complaint', 'chief_complaint_body_location'] },
  { label: 'Diagnosis', color: '#c27532', categories: ['diagnosis'] },
  { label: 'Medication', color: '#9461a3', categories: ['medication'] },
  { label: 'Procedure', color: '#456fba', categories: ['procedure'] },
  { label: 'Lab or result', color: '#bc5360', categories: ['numeric_lab', 'quantile'] },
  { label: 'Record or demographics', color: '#867957', categories: ['special', 'age_start', 'race', 'sex'] },
];
const familyByCategory = new Map(tokenFamilies.flatMap(family => family.categories.map(category => [category, family])));
export function tokenFamily(category) {
  return familyByCategory.get(category);
}

const left = 34, right = 8, top = 22, rowHeight = 15;

// Recorded and locally generated clocks are nondecreasing. Keep events
// exactly on the boundary, including every token that shares that time.
export function tokensThroughHorizon(elapsedSeconds, horizonSeconds) {
  const firstLater = elapsedSeconds.findIndex(time => time > horizonSeconds);
  return firstLater < 0 ? elapsedSeconds.length : firstLater;
}

export function createTokenAxis(visibleLengths, width) {
  const nonempty = visibleLengths.filter(count => count > 0).sort((a, b) => a - b);
  const maxLength = nonempty.at(-1) ?? 0;
  const percentile = nonempty[Math.ceil(nonempty.length * .9) - 1] ?? 0;
  const rounded = Math.max(20, Math.ceil(percentile / 10) * 10);
  const breakpoint = nonempty.length >= 4 && maxLength >= 3 * rounded ? rounded : null;
  const span = Math.max(0, width - left - right);
  const prefixWidth = span * .65;

  function edge(index) {
    if (!maxLength) return left;
    if (index === maxLength) return left + span;
    if (breakpoint === null) return left + index * span / maxLength;
    if (index <= breakpoint) return left + index * prefixWidth / breakpoint;
    return left + prefixWidth + (index - breakpoint) * (span - prefixWidth) / (maxLength - breakpoint);
  }

  function columnAt(x) {
    if (!maxLength || x < left || x >= left + span) return -1;
    let first = 0, last = maxLength;
    while (last - first > 1) {
      const middle = Math.floor((first + last) / 2);
      if (x < edge(middle)) last = middle;
      else first = middle;
    }
    return first;
  }
  return {maxLength, breakpoint, edge, columnAt};
}

export function tokenCellCenter(row, col, axis) {
  return {x: (axis.edge(col) + axis.edge(col + 1)) / 2, y: top + (row + .5) * rowHeight};
}

function tickPositions(axis, wide) {
  const {maxLength, breakpoint} = axis;
  if (breakpoint !== null) {
    const ticks = [0, Math.floor((breakpoint - 1) / 2), breakpoint - 1];
    if (wide) ticks.push(Math.round((breakpoint + maxLength - 1) / 2));
    return [...ticks, maxLength - 1];
  }
  const count = Math.min(maxLength, wide ? 5 : 3);
  return Array.from({length: count}, (_, i) => Math.round((maxLength - 1) * i / Math.max(1, count - 1)));
}

function markerRadius(axis, col) {
  return Math.max(1.8, Math.min(3.5, .4 * (axis.edge(col + 1) - axis.edge(col))));
}

export function mountTokenMatrix(plot, onSelect, describeCell) {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute('aria-label', 'All sampled draws by generated token position');
  canvas.setAttribute('aria-describedby', 'mh-keys');
  const cursor = document.createElement('span');
  cursor.className = 'mh-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  const scaleNote = document.createElement('p');
  scaleNote.className = 'mh-scale-note';
  scaleNote.hidden = true;
  const tooltip = createMapTooltip(plot);
  tooltip.element.classList.add('mh-tooltip');
  const hover = document.createElement('span');
  hover.className = 'mh-preview';
  hover.hidden = true;
  hover.setAttribute('aria-hidden', 'true');
  plot.append(canvas, cursor, hover, tooltip.element, scaleNote);
  let paths, families, axis, hitsByRow = [], row = 0, col = 0, previewRow = -1, previewCol = -1;
  let touchTarget;

  function clearPreview() {
    previewRow = previewCol = -1;
    hover.hidden = true;
    tooltip.hide();
  }

  function preview(r, c) {
    if (!axis || c >= (paths?.draws[r]?.tokenIds.length ?? 0) || c < 0) return clearPreview();
    if (previewRow === r && previewCol === c) return;
    previewRow = r; previewCol = c;
    const {x, y} = tokenCellCenter(r, c, axis);
    hover.style.left = x + 'px';
    hover.style.top = y + 'px';
    hover.hidden = false;
    const {label, context} = describeCell(r, c);
    tooltip.show(label, context, hover.getBoundingClientRect());
  }

  function select(r, c) {
    row = r;
    col = c;
    const hasToken = paths && col >= 0 && col < (paths.draws[row]?.tokenIds.length ?? 0);
    cursor.hidden = !hasToken;
    canvas.setAttribute('aria-label', 'Sampled futures by token position. Draw ' + (r + 1) +
      (hasToken ? ', token ' + (c + 1) + '.' : ', no tokens in the selected horizon.'));
    if (!hasToken || !axis || canvas.clientWidth <= left + right) return;
    const {x, y} = tokenCellCenter(r, c, axis);
    cursor.style.left = x + 'px';
    cursor.style.top = y + 'px';
  }

  function paint() {
    clearPreview();
    if (!paths?.maxLength || canvas.clientWidth <= left + right) return;
    const width = canvas.clientWidth;
    axis = createTokenAxis(paths.draws.map(draw => draw.tokenIds.length), width);
    scaleNote.hidden = axis.breakpoint === null;
    if (axis.breakpoint !== null) {
      scaleNote.textContent = 'The dashed line follows position ' + axis.breakpoint +
        '. Positions ' + (axis.breakpoint + 1) + '–' + axis.maxLength + ' use a narrower scale.';
    }
    const height = top + paths.draws.length * rowHeight + 3;
    canvas.style.height = height + 'px';
    // Retain a pixel for every position even when the CSS width is smaller.
    const pixelRatio = window.devicePixelRatio || 1;
    const narrowest = axis.edge(axis.maxLength) - axis.edge(axis.maxLength - 1);
    canvas.width = Math.ceil(width * Math.max(pixelRatio, 1 / narrowest));
    canvas.height = Math.ceil(height * pixelRatio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#45595a';
    ctx.fillText('Draw', 1, 13);
    for (const position of tickPositions(axis, width >= 400)) {
      ctx.textAlign = axis.maxLength === 1 ? 'center' :
        position === 0 ? 'left' : position === axis.maxLength - 1 ? 'right' : 'center';
      ctx.fillText(String(position + 1), tokenCellCenter(0, position, axis).x, 13);
    }
    ctx.textAlign = 'left';
    for (const [r, draw] of paths.draws.entries()) {
      const y = top + r * rowHeight;
      ctx.fillStyle = '#45595a';
      ctx.fillText(String(r + 1).padStart(2, '0'), 4, y + 12);
      let activeColor;
      for (const [c, id] of draw.tokenIds.entries()) {
        const color = families[id].color;
        if (activeColor !== color) { ctx.fillStyle = color; activeColor = color; }
        const cellLeft = axis.edge(c);
        const cellWidth = axis.edge(c + 1) - cellLeft;
        const inset = cellWidth >= 5 ? .5 : 0;
        ctx.fillRect(cellLeft + inset, y + 2.5, cellWidth - 2 * inset, 10);
      }
    }
    // The two-tone diamond and the selection outline share the token's exact
    // center. Its vertical extent stays inside this draw's band at every density.
    if (axis.breakpoint !== null) {
      const divider = axis.edge(axis.breakpoint);
      ctx.strokeStyle = '#476265';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(divider, top - 3);
      ctx.lineTo(divider, height - 3);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = '#18313c';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [r, hits] of hitsByRow.entries()) {
      for (const hit of hits) {
        const {x, y} = tokenCellCenter(r, hit.start, axis);
        if (hit.end > hit.start) {
          const start = axis.edge(hit.start), end = axis.edge(hit.end + 1);
          ctx.fillRect(start, y + 3.5, end - start, 2);
        }
        const radiusX = markerRadius(axis, hit.start);
        ctx.moveTo(x, y - 3.5);
        ctx.lineTo(x + radiusX, y);
        ctx.lineTo(x, y + 3.5);
        ctx.lineTo(x - radiusX, y);
        ctx.closePath();
      }
    }
    ctx.fill();
    ctx.stroke();
    select(row, col);
  }

  new ResizeObserver(paint).observe(plot);
  function pointed(event, allowRowLabel) {
    if (!paths?.maxLength || !axis) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top - top;
    const r = Math.floor(y / rowHeight);
    if (r < 0 || r >= paths.draws.length) return;
    // The row label selects the draw, even when its first token falls after the horizon.
    if (x < left) return allowRowLabel ? [r, col] : null;
    const c = axis.columnAt(x);
    if (c < 0) return;
    // At narrow scales a diamond can cover neighboring token cells. Only
    // prefer its address when the pointer actually lands on its painted shape.
    let selected = c, nearest = Infinity;
    for (const hit of hitsByRow[r]) {
      const center = tokenCellCenter(r, hit.start, axis);
      const distance = Math.abs(x - center.x) / (markerRadius(axis, hit.start) + .5) +
        Math.abs(y + top - center.y) / 4;
      if (distance <= 1 && distance < nearest) { nearest = distance; selected = hit.start; }
    }
    if (selected < paths.draws[r].tokenIds.length) return [r, selected];
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const cell = pointed(event, false);
    if (cell) preview(...cell);
    else clearPreview();
  });
  // A mobile browser can scroll the chart between touch release and click.
  // Keep the address under the finger; the native click confirms a tap and
  // pointercancel discards gestures the browser took over for scrolling or zooming.
  canvas.addEventListener('pointerdown', event => {
    touchTarget = event.pointerType === 'touch' && event.isPrimary
      ? {cell:pointed(event, true), pointerId:event.pointerId} : null;
  });
  canvas.addEventListener('pointerleave', clearPreview);
  canvas.addEventListener('pointercancel', () => { touchTarget = null; clearPreview(); });
  canvas.addEventListener('blur', clearPreview);
  canvas.addEventListener('click', event => {
    const fromTouch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
    // Legacy touch-generated MouseEvents carry no pointerId.
    const sameTouch = touchTarget && (event.pointerId == null || event.pointerId === touchTarget.pointerId);
    const cell = sameTouch ? touchTarget.cell : fromTouch ? null : pointed(event, true);
    touchTarget = null;
    if (cell) {
      onSelect(...cell);
      preview(row, col);
    } else clearPreview();
  });

  canvas.addEventListener('keydown', event => {
    if (event.key === 'Escape') { clearPreview(); return; }
    if (!paths || event.altKey || event.metaKey || event.shiftKey) return;
    const dest = {
      ArrowLeft: [row, col - 1], ArrowRight: [row, col + 1],
      ArrowUp: [row - 1, col], ArrowDown: [row + 1, col],
      Home: [event.ctrlKey ? 0 : row, 0],
      End: [event.ctrlKey ? paths.draws.length - 1 : row, paths.maxLength - 1],
    }[event.key];
    if (dest) { event.preventDefault(); onSelect(...dest); preview(row, col); }
  });

  return {
    update(nextPaths, nextFamilies, nextHitsByRow) {
      touchTarget = null;
      paths = nextPaths; families = nextFamilies; hitsByRow = nextHitsByRow;
      paint();
    },
    select,
  };
}
