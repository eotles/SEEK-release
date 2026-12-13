const mix = (a, b, t) => a + (b - a) * t;
const clamp = value => Math.max(0, Math.min(1, value));

export function createForecastTransition(stage, figures) {
  const [paths, patient, workload] = figures;
  const origin = paths.querySelector('.fi-patient-node');
  const identity = patient.querySelector('.fi-identity');
  const emblem = identity.querySelector('.fi-emblem');
  const draw = patient.querySelector('.fi-futures [data-draw="26"]');
  const visits = workload.querySelector('.fi-counts .selected');
  const anchors = [[origin, identity], [draw, visits]];

  const layer = document.createElement('div');
  layer.className = 'fi-transition';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  layer.innerHTML = `
    <span class="fi-travel-patient"></span>
    <span class="fi-travel-name"></span>
    <span class="fi-travel-cell">
      <small></small><b class="fi-travel-result"></b>
      <span class="fi-travel-dots"></span><b class="fi-travel-count"></b>
    </span>`;
  stage.append(layer);

  const glyph = layer.querySelector('.fi-travel-patient');
  glyph.append(emblem.querySelector('svg').cloneNode(true));
  const name = layer.querySelector('.fi-travel-name');
  const targetName = identity.lastElementChild;
  name.textContent = targetName.textContent;

  const cell = layer.querySelector('.fi-travel-cell');
  const drawId = cell.querySelector('small');
  const result = cell.querySelector('.fi-travel-result');
  const dots = cell.querySelector('.fi-travel-dots');
  const count = cell.querySelector('.fi-travel-count');
  drawId.textContent = draw.dataset.draw;
  result.textContent = draw.querySelector('b').textContent;
  count.textContent = visits.dataset.count;
  paths.querySelectorAll('[data-draw="26"] .fi-visit').forEach(() => {
    dots.append(document.createElement('i'));
  });

  let active = -1;
  function select(index) {
    if (active === index) return;
    if (active >= 0) {
      for (const anchor of anchors[active]) anchor.classList.remove('fi-transition-original');
    }
    active = index;
    layer.hidden = index < 0;
    if (index < 0) {
      delete layer.dataset.kind;
      return;
    }
    layer.dataset.kind = index === 0 ? 'patient' : 'visits';
    for (const anchor of anchors[index]) anchor.classList.add('fi-transition-original');
  }

  return (fromIndex, fraction) => {
    if (!anchors[fromIndex] || !(fraction > 0 && fraction < 1)) {
      select(-1);
      return;
    }
    select(fromIndex);
    const bounds = layer.getBoundingClientRect();
    if (!bounds.width || !bounds.height) {
      select(-1);
      return;
    }
    const sx = layer.clientWidth / bounds.width;
    const sy = layer.clientHeight / bounds.height;
    const t = fraction * fraction * (3 - 2 * fraction);
    function move(element, start, end) {
      const a = start.getBoundingClientRect();
      const b = end.getBoundingClientRect();
      const width = mix(a.width, b.width, t) * sx;
      const height = mix(a.height, b.height, t) * sy;
      const x = (mix(a.left, b.left, t) - bounds.left) * sx;
      const y = (mix(a.top, b.top, t) - bounds.top) * sy;
      element.style.width = width + 'px';
      element.style.height = height + 'px';
      element.style.transform = `translate(${x}px, ${y}px)`;
    }

    if (fromIndex === 0) {
      move(glyph, origin.querySelector('circle'), emblem);
      move(name, origin.querySelector('text'), targetName);
      // SVG text scales with its viewBox. Use the rendered source and destination lengths.
      const sourceWidth = origin.querySelector('text').getBoundingClientRect().width;
      const targetWidth = targetName.getBoundingClientRect().width;
      const targetFont = parseFloat(getComputedStyle(targetName).fontSize);
      name.style.fontSize = targetFont * mix(sourceWidth / targetWidth, 1, t) + 'px';
    } else {
      move(cell, draw, visits);
      const startFace = 1 - clamp((t - .18) / .23);
      const endFace = clamp((t - .6) / .23);
      drawId.style.opacity = startFace;
      result.style.opacity = startFace;
      dots.style.opacity = 1 - startFace - endFace;
      count.style.opacity = endFace;
    }
  };
}
