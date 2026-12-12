const SVG = 'http://www.w3.org/2000/svg';

function circle(x, y, radius, className) {
  const node = document.createElementNS(SVG, 'circle');
  node.setAttribute('cx', x);
  node.setAttribute('cy', y);
  node.setAttribute('r', radius);
  node.setAttribute('class', className);
  return node;
}

// An event's screen coordinates can coincide with its neighbors. Keep the full
// sequence in record order so arrow keys and touch controls reach every event.
export function createGuidedEventInspector(plot, detail) {
  const tooltip = document.createElement('div');
  tooltip.className = 'traj-event-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden', 'true');
  const title = document.createElement('strong');
  const context = document.createElement('small');
  tooltip.append(title, context);
  const previous = detail.querySelector('[data-event-previous]');
  const next = detail.querySelector('[data-event-next]');
  const selectedMark = circle(0, 0, 7, 'traj-guided-selected');
  const previewMark = circle(0, 0, 9.5, 'traj-guided-preview');
  let points = [], nodes = [], scope, selected = -1, tabIndex = 0, previewIndex;

  function mark(ring, point) {
    ring.setAttribute('visibility', point ? 'visible' : 'hidden');
    if (point) {
      ring.setAttribute('cx', point.x);
      ring.setAttribute('cy', point.y);
    }
  }

  function preview(index) {
    if (index === previewIndex) return;
    previewIndex = index;
    const point = points[index];
    mark(previewMark, point);
    tooltip.hidden = !point;
    if (!point) return;
    title.textContent = point.event.label;
    context.textContent = point.context;
    const dot = nodes[index].querySelector('.traj-guided-dot').getBoundingClientRect();
    const bounds = plot.getBoundingClientRect();
    const center = dot.left + dot.width / 2 - bounds.left;
    tooltip.style.left = Math.max(3, Math.min(bounds.width - tooltip.offsetWidth - 3, center - tooltip.offsetWidth / 2)) + 'px';
    tooltip.style.top = Math.max(0, dot.top - bounds.top - tooltip.offsetHeight - 10) + 'px';
  }

  function tabStop(index) {
    nodes[tabIndex]?.setAttribute('tabindex', '-1');
    tabIndex = index;
    nodes[index]?.setAttribute('tabindex', '0');
  }

  function select(index) {
    const point = points[index];
    if (!point) return;
    nodes[selected]?.setAttribute('aria-pressed', 'false');
    selected = index;
    tabStop(index);
    nodes[index].setAttribute('aria-pressed', 'true');
    mark(selectedMark, point);
    preview(-1);
    detail.hidden = false;
    detail.querySelector('.traj-selected-label').textContent = point.event.label;
    detail.querySelector('.traj-selected-context').textContent = `${point.context} · Event ${index + 1} of ${points.length}`;
    const ranges = point.event.measurementRanges?.map(bin => bin.label).join(' or ');
    const info = [point.event.detail, ranges && `Fitted range ${ranges}`, point.event.measurementNote].filter(Boolean).join(' · ');
    const field = detail.querySelector('.traj-selected-detail');
    field.textContent = info;
    field.hidden = !info;
    previous.disabled = index === 0;
    next.disabled = index === points.length - 1;
  }

  previous.addEventListener('click', () => select(selected - 1));
  next.addEventListener('click', () => select(selected + 1));

  function render(chart, events, newScope) {
    const restoreFocus = plot.contains(document.activeElement) && document.activeElement.hasAttribute('data-guided-event');
    if (newScope !== scope) {
      selected = -1;
      tabIndex = 0;
      scope = newScope;
    }
    points = events;
    nodes = points.map((point, index) => {
      const node = document.createElementNS(SVG, 'g');
      node.setAttribute('data-guided-event', index);
      node.setAttribute('role', 'button');
      node.setAttribute('tabindex', index === tabIndex ? '0' : '-1');
      node.setAttribute('aria-pressed', 'false');
      node.setAttribute('aria-label', `${point.event.label}. ${point.context}. Event ${index + 1} of ${points.length}.`);
      node.style.setProperty('--event-color', point.color);
      node.append(circle(point.x, point.y, 13, 'traj-guided-hit'), circle(point.x, point.y, 3.2, 'traj-guided-dot'));
      chart.append(node);
      return node;
    });
    chart.append(selectedMark, previewMark);
    plot.replaceChildren(chart, tooltip);
    detail.hidden = true;
    mark(selectedMark);
    preview(-1);
    if (selected >= 0 && selected < points.length) select(selected);
    if (restoreFocus) nodes[tabIndex]?.focus({preventScroll:true});

    // Visit labels and their points both open that event. For pointer input on
    // dense rings, resolve the closest center instead of SVG paint order.
    function pointed(event) {
      const label = event.target.closest('[data-visit-source]');
      if (label) return points.findIndex(p => p.key === label.dataset.visitSource && p.event.end === Number(label.dataset.visitPosition));
      if (!event.target.closest('[data-guided-event]')) return -1;
      const coords = new DOMPoint(event.clientX, event.clientY).matrixTransform(chart.getScreenCTM().inverse());
      let nearest = -1, best = Infinity;
      points.forEach(({x, y}, i) => {
        const distance = (coords.x - x) ** 2 + (coords.y - y) ** 2;
        if (distance < best) { best = distance; nearest = i; }
      });
      return nearest;
    }
    chart.addEventListener('pointermove', event => { if (event.pointerType !== 'touch') preview(pointed(event)); });
    chart.addEventListener('pointerleave', () => preview(-1));
    chart.addEventListener('focusin', event => {
      const node = event.target.closest('[data-guided-event]');
      if (node) { tabStop(Number(node.dataset.guidedEvent)); preview(tabIndex); }
    });
    chart.addEventListener('focusout', () => preview(-1));
    chart.addEventListener('click', event => {
      const target = event.target.closest('[data-guided-event]');
      // Assistive technologies may activate a button without pointer coordinates.
      const index = event.detail === 0 && target ? Number(target.dataset.guidedEvent) : pointed(event);
      if (index >= 0) {
        nodes[index].focus({preventScroll:true});
        select(index);
      }
    });
    chart.addEventListener('keydown', event => {
      const node = event.target.closest('[data-guided-event]');
      if (!node) return;
      const index = Number(node.dataset.guidedEvent);
      const targets = {ArrowLeft:Math.max(0, index - 1), ArrowRight:Math.min(nodes.length - 1, index + 1), Home:0, End:nodes.length - 1};
      if (Object.hasOwn(targets, event.key)) {
        event.preventDefault();
        nodes[targets[event.key]].focus({preventScroll:true});
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select(index);
      } else if (event.key === 'Escape') preview(-1);
    });
  }
  return {render};
}
