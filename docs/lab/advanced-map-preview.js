import {createMapTooltip} from './map-tooltip.js';

// Keyboard previews follow the full visible sequence, including events that
// share a timestamp or projection with another event. Selection stays explicit.
export function createAdvancedMapPreview(plot) {
  const tooltip = createMapTooltip(plot);
  let focusedPath, focusedPosition;
  return function render(chart, points, {selectedKey, selectedPosition, describe, pick}) {
    const restoreFocus = plot.querySelector('svg') === document.activeElement;
    const coordinates = new Map(), byPath = new Map();
    for (const p of points) {
      const coordinate = `${p.x}:${p.y}`;
      if (!coordinates.has(coordinate)) coordinates.set(coordinate, []);
      p.peers = coordinates.get(coordinate);
      p.peers.push(p);
      if (!byPath.has(p.path.key)) byPath.set(p.path.key, []);
      byPath.get(p.path.key).push(p);
    }
    const paths = [...byPath.keys()].filter(key => key !== 'history');
    const find = (key, pos) => (byPath.get(key) || []).find(p => p.start <= pos && pos <= p.position);
    const initial = find(selectedKey, selectedPosition) || points[0];
    const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ring.setAttribute('class', 'traj-advanced-preview-ring');
    ring.setAttribute('r', '7');
    ring.setAttribute('visibility', 'hidden');
    chart.append(ring);
    chart.setAttribute('tabindex', '0');
    chart.setAttribute('focusable', 'true');
    chart.setAttribute('role', 'group');
    chart.setAttribute('aria-label', 'Explore the trajectory map. Use left and right arrows for sequence positions, up and down for paths, and Enter to inspect the preview.');
    const status = document.createElement('span');
    status.className = 'sr-only';
    status.setAttribute('role', 'status');
    tooltip.hide();
    plot.replaceChildren(chart, tooltip.element, status);
    let shown;

    function preview(point, keyboard = false) {
      if (!point) {
        shown = null;
        tooltip.hide();
        ring.setAttribute('visibility', 'hidden');
        return;
      }
      if (shown === point && !keyboard) return;
      shown = point;
      ring.setAttribute('cx', point.x);
      ring.setAttribute('cy', point.y);
      ring.setAttribute('visibility', 'visible');
      const summary = describe(point);
      const sources = new Set([summary.source]), others = new Set();
      for (const peer of point.peers) {
        const other = peer === point ? summary : describe(peer);
        if (other.label === summary.label && other.context === summary.context) sources.add(other.source);
        else others.add(`${other.label} · ${other.source} · ${other.position}`);
      }
      const names = [...sources].slice(0, 4).join(', ');
      const lines = [names + (sources.size > 4 ? ` (+${sources.size - 4} more paths)` : ''), summary.context];
      if (others.size) {
        const examples = [...others].slice(0, 2);
        const remaining = others.size - examples.length;
        lines.push('Also here: ' + examples.join(' / ') + (remaining ? ` (+${remaining} more)` : ''));
      }
      const text = lines.join('\n');
      tooltip.show(summary.label, text, ring.getBoundingClientRect());
      if (keyboard) {
        focusedPath = point.path.key;
        focusedPosition = point.position;
        status.textContent = `${summary.label}. ${text}`;
      }
    }

    function closest(event) {
      const tag = event.target.closest('[data-position-path], [data-pick][data-pos]');
      if (tag) {
        const pos = Number(tag.dataset.position || tag.dataset.pos);
        const key = tag.dataset.positionPath || tag.dataset.pick;
        const marked = find('history', pos) || find(key, pos);
        if (marked) return marked;
      }
      const coords = new DOMPoint(event.clientX, event.clientY).matrixTransform(chart.getScreenCTM().inverse());
      let best, distance = 14 ** 2;
      for (const point of points) {
        const d = (coords.x - point.x) ** 2 + (coords.y - point.y) ** 2;
        if (d < distance || (d === distance && point.path.key === selectedKey)) { best = point; distance = d; }
      }
      return best;
    }
    chart.addEventListener('pointermove', event => { if (event.pointerType !== 'touch') preview(closest(event)); });
    chart.addEventListener('pointerleave', () => preview(null));
    chart.addEventListener('focus', () => preview(restoreFocus ? find(focusedPath, focusedPosition) || initial : initial, true));
    chart.addEventListener('blur', () => preview(null));
    chart.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      const point = shown || find(focusedPath, focusedPosition) || initial;
      if (!point) return;
      if (event.key === 'Escape') return preview(null);
      if (event.key === 'Enter' || event.key === ' ') {
        focusedPath = point.path.key;
        focusedPosition = point.position;
        return pick(focusedPath, focusedPosition);
      }
      const history = byPath.get('history') || [];
      const key = point.path.key === 'history' ? (byPath.has(selectedKey) && selectedKey !== 'history' ? selectedKey : paths[0]) : point.path.key;
      const sequence = [...history, ...(byPath.get(key) || [])];
      const index = sequence.indexOf(point);
      if (event.key === 'ArrowLeft') preview(sequence[Math.max(0, index - 1)], true);
      else if (event.key === 'ArrowRight') preview(sequence[Math.min(sequence.length - 1, index + 1)], true);
      else if (event.key === 'Home') preview(sequence[0], true);
      else if (event.key === 'End') preview(sequence.at(-1), true);
      else if (paths.length) {
        const i = paths.indexOf(point.path.key), dir = event.key === 'ArrowUp' ? -1 : 1;
        const other = byPath.get(paths[(i + dir + paths.length) % paths.length]);
        preview(other.find(p => p.position >= point.position) || other.at(-1), true);
      }
    });
    if (restoreFocus) chart.focus({preventScroll:true});
  };
}
