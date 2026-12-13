import {syncForecastLinks} from './lab/forecast-location.js';

syncForecastLinks();
window.addEventListener('popstate', syncForecastLinks);

const story = document.querySelector('.fi-story');
const animate = matchMedia('(prefers-reduced-motion: no-preference)');
const paired = matchMedia('(min-width: 48rem)');
const printMedia = matchMedia('print');
const steps = [...story.querySelectorAll('.fi-step')];
const branches = [...story.querySelectorAll('.fi-draw')];
const drawCells = [...story.querySelectorAll('.fi-futures [data-draw]')];
const patients = [...story.querySelectorAll('.fi-counts [data-count]')];
const source = story.querySelector('.fi-identity');
const futureGrid = story.querySelector('.fi-futures');
const meter = story.querySelector('.fi-meter b');
const tallies = [...story.querySelectorAll('[data-tally]')];
const total = story.querySelector('.fi-total');
const totalLabel = story.querySelector('.fi-sum-label');
let scheduled = false;
let printing = false;

for (const patient of patients) patient.prepend(source.querySelector('svg').cloneNode(true));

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
  const settled = clamp(progress / .23);
  const grid = futureGrid.getBoundingClientRect();
  source.style.setProperty('--shift-x', (1 - settled) * (grid.width - source.offsetWidth) * .48 + 'px');
  source.style.setProperty('--shift-y', (1 - settled) * (grid.height * .46 + source.offsetHeight) + 'px');
  source.style.setProperty('--source-scale', 1 + (1 - settled) * .25);

  const count = Math.min(32, Math.floor(clamp((progress - .12) / .88) * 32 + 1e-6));
  const results = {seen: 0, absent: 0, unknown: 0};
  drawCells.forEach((cell, index) => {
    cell.classList.toggle('pending', index >= count);
    if (index < count) results[cell.dataset.outcome]++;
  });
  meter.textContent = count;
  for (const tally of tallies) tally.textContent = results[tally.dataset.tally];
}

function drawWorkload(progress) {
  let visits = 0;
  patients.forEach((cell, index) => {
    const turn = clamp(progress * patients.length - index);
    cell.style.setProperty('--turn', 180 * turn + 'deg');
    if (turn >= .5) visits += Number(cell.dataset.count);
  });
  total.textContent = visits;
  const noun = visits === 1 ? 'clinic visit' : 'clinic visits';
  totalLabel.textContent = progress === 1 ? 'clinic visits in this combination' : noun + ' counted so far';
}

const render = [drawPaths, drawFutures, drawWorkload];

function update() {
  scheduled = false;
  const moving = animate.matches && !printing && !printMedia.matches;
  story.classList.toggle('fi-animated', moving);
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
  const trigger = paired.matches ? Math.min(innerHeight * .7, 530) : innerHeight * .78;

  steps.forEach((step, index) => {
    const figure = step.querySelector('figure');
    const bounds = (paired.matches ? step : figure).getBoundingClientRect();
    const top = bounds.top + scrollY;
    const travel = Math.min(bounds.height * .76, innerHeight * .55);
    const end = Math.min(maxScroll, Math.max(0, top - trigger) + travel);
    const start = Math.max(0, Math.min(top - trigger, end - travel));
    const progress = moving && end > start ? clamp((scrollY - start) / (end - start)) : 1;
    const rounded = progress.toFixed(4);
    if (figure.dataset.progress !== rounded) {
      figure.dataset.progress = rounded;
      render[index](progress);
    }
  });
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(update);
}

window.addEventListener('scroll', schedule, {passive: true});
window.addEventListener('resize', () => {
  delete source.closest('figure').dataset.progress;
  schedule();
});
window.addEventListener('pageshow', schedule);
window.addEventListener('beforeprint', () => {
  printing = true;
  update();
});
window.addEventListener('afterprint', () => {
  printing = false;
  schedule();
});
document.fonts.ready.then(schedule);
animate.addEventListener('change', schedule);
printMedia.addEventListener('change', schedule);
update();
