import {syncForecastLinks} from './lab/forecast-location.js';
import {createForecastTransition} from './forecast-transition.js';

syncForecastLinks();
window.addEventListener('popstate', syncForecastLinks);

const story = document.querySelector('.fi-story');
const motion = matchMedia('(prefers-reduced-motion: no-preference)');
const compact = matchMedia('(max-width: 47.999rem)');
const printMedia = matchMedia('print');
const steps = [...story.querySelectorAll('.fi-step')];
// Original figures stay beside their paragraphs for assistive technology, print
// and the ordinary reading layout. Only the visual stage needs animated copies.
const rail = document.createElement('div');
rail.className = 'fi-stage-rail';
rail.setAttribute('aria-hidden', 'true');
const stage = document.createElement('div');
stage.className = 'fi-stage';
const figures = steps.map(step => step.querySelector('figure').cloneNode(true));
stage.append(...figures);
rail.append(stage);
story.append(rail);

const distribution = figures[2].querySelector('.fi-workload-distribution').cloneNode(true);
distribution.classList.add('fi-inline-distribution');
distribution.setAttribute('aria-hidden', 'true');
steps[2].querySelector('.fi-copy').append(distribution);

const branches = [...figures[0].querySelectorAll('.fi-draw')];
const drawCells = [...figures[1].querySelectorAll('.fi-futures [data-draw]')];
const meter = figures[1].querySelector('.fi-meter b');
const tallies = figures[1].querySelectorAll('[data-tally]');
const patients = [...figures[2].querySelectorAll('.fi-person-cell')];
const example = figures[2].querySelector('.fi-person-cell.selected');
const remainingPatients = patients.filter(cell => cell !== example);
const total = figures[2].querySelector('.fi-total');
const totalLabel = figures[2].querySelector('.fi-sum-label');
const person = figures[1].querySelector('.fi-emblem svg');
for (const cell of patients) cell.prepend(person.cloneNode(true));

const transition = createForecastTransition(stage, figures);
let scheduled = false;
let printing = false;
let measure = true;
let pinned = false;
let pin = 0;

const clamp = value => Math.max(0, Math.min(1, value));

function drawPaths(progress) {
  branches.forEach((row, index) => {
    const fraction = clamp(.37 + progress * 1.83 - index * .6);
    row.querySelector('.fi-branch').style.setProperty('--pending', 1 - clamp(fraction / .3));
    const elapsed = 30 * clamp((fraction - .3) / .7);
    const end = row.querySelector('.fi-ended');
    const days = end ? Number(row.dataset.endDay) : 30;
    row.querySelector('.fi-track').style.setProperty('--pending', 1 - clamp(elapsed / days));
    if (end) end.style.setProperty('--reveal', clamp((elapsed - days) / 2));
    for (const visit of row.querySelectorAll('[data-day]')) {
      visit.style.setProperty('--reveal', clamp(elapsed - Number(visit.dataset.day)));
    }
  });
}

function drawFutures(progress) {
  const count = Math.round(progress * drawCells.length);
  const results = {seen: 0, absent: 0, unknown: 0};
  drawCells.forEach((cell, index) => {
    cell.classList.toggle('pending', index >= count);
    if (index < count) results[cell.dataset.outcome]++;
  });
  meter.textContent = count;
  for (const tally of tallies) tally.textContent = results[tally.dataset.tally];
}

function drawWorkload(progress) {
  // The previous scene carries draw 26 into Patient 08’s cell, already resolved.
  let visits = Number(example.dataset.count);
  example.style.setProperty('--turn', '180deg');
  remainingPatients.forEach((cell, index) => {
    const turn = clamp(progress * remainingPatients.length - index);
    cell.style.setProperty('--turn', 180 * turn + 'deg');
    if (turn >= .5) visits += Number(cell.dataset.count);
  });
  total.textContent = visits;
  const noun = visits === 1 ? 'clinic visit' : 'clinic visits';
  totalLabel.textContent = progress === 1 ? 'clinic visits in this combination' : noun + ' counted so far';
}

const render = [drawPaths, drawFutures, drawWorkload];

// Each scene opens, builds, then holds its completed figure before the handoff.
const buildStart = .06;
const buildEnd = .40;
const handoffStart = .855;

function measureLayout() {
  const eligible = motion.matches && !printing && !printMedia.matches;
  story.classList.toggle('fi-animated', eligible);
  const height = stage.offsetHeight;
  // A stacked figure needs room below it for the accompanying paragraph.
  pinned = eligible && height + (compact.matches ? 200 : 32) <= innerHeight;
  story.classList.toggle('fi-animated', pinned);
  if (!pinned) {
    transition(-1, 0);
    return;
  }
  pin = Math.max(12, Math.min(innerHeight * .09, 96, innerHeight - height - (compact.matches ? 185 : 20)));
  story.style.setProperty('--fi-pin', pin + 'px');
  story.style.setProperty('--fi-stage-height', height + 'px');
}

function update() {
  scheduled = false;
  if (measure) {
    measureLayout();
    measure = false;
  }
  if (!pinned) return;
  const heights = figures.map(figure => figure.offsetHeight);
  const positions = steps.map(step => step.getBoundingClientRect());
  const index = positions.findLastIndex(box => box.top <= pin + .5);
  const current = Math.max(0, index);
  const phase = clamp((pin - positions[current].top) / positions[current].height);
  const handoff = current < steps.length - 1 ? clamp((phase - handoffStart) / (1 - handoffStart)) : 0;
  const next = Math.min(current + 1, steps.length - 1);

  figures.forEach((figure, i) => {
    const progress = i < current ? 1 : i > current ? 0 : clamp((phase - buildStart) / (buildEnd - buildStart));
    if (figure.dataset.progress !== String(progress)) {
      figure.dataset.progress = progress;
      render[i](progress);
    }
    // Keep the moving patient or draw legible while the surrounding labels change.
    const opacity = i === current ? 1 - clamp(handoff / .60) : i === next ? clamp((handoff - .40) / .60) : 0;
    figure.style.opacity = opacity;
    figure.style.visibility = opacity > 0 ? 'visible' : 'hidden';
  });

  const blend = handoff * handoff * (3 - 2 * handoff);
  stage.style.setProperty('--fi-surface-height', (heights[current] + (heights[next] - heights[current]) * blend) + 'px');
  transition(handoff > 0 ? current : -1, handoff);
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(update);
}

function remeasure() {
  measure = true;
  schedule();
}

const observer = new ResizeObserver(() => { if (pinned) remeasure(); });
for (const figure of figures) observer.observe(figure);
window.addEventListener('scroll', schedule, {passive: true});
window.addEventListener('resize', remeasure);
window.addEventListener('pageshow', remeasure);
window.addEventListener('beforeprint', () => {
  printing = true;
  measure = true;
  update();
});
window.addEventListener('afterprint', () => {
  printing = false;
  remeasure();
});
document.fonts.ready.then(remeasure);
motion.addEventListener('change', remeasure);
compact.addEventListener('change', remeasure);
printMedia.addEventListener('change', remeasure);
update();
