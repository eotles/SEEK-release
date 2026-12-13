// Both map views position the preview against its point and keep it inside the chart width.
export function createMapTooltip(plot) {
  const element = document.createElement('div');
  element.className = 'traj-event-tooltip';
  element.hidden = true;
  element.setAttribute('aria-hidden', 'true');
  const title = document.createElement('strong');
  const body = document.createElement('small');
  element.append(title, body);
  function show(label, context, anchor) {
    title.textContent = label;
    body.textContent = context;
    element.hidden = false;
    const bounds = plot.getBoundingClientRect();
    const center = anchor.left + anchor.width / 2 - bounds.left;
    element.style.left = Math.max(3, Math.min(bounds.width - element.offsetWidth - 3, center - element.offsetWidth / 2)) + 'px';
    const above = anchor.top - bounds.top - element.offsetHeight - 10;
    const below = anchor.bottom - bounds.top + 10;
    element.style.top = Math.max(0, above < 0 && below + element.offsetHeight <= bounds.height ? below : above) + 'px';
  }
  return {element, show, hide() { element.hidden = true; }};
}
