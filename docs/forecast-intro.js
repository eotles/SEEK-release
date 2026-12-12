import {syncForecastLinks} from './lab/forecast-location.js';

syncForecastLinks();
window.addEventListener('popstate', syncForecastLinks);

const story = document.querySelector('.fi-story');
const steps = [...story.querySelectorAll('.fi-step')];
const stage = story.querySelector('.fi-stage');
const animated = matchMedia('(min-width: 48rem) and (min-height: 33rem) and (prefers-reduced-motion: no-preference)');
let shown = -1;
let frame = 0;

function update() {
  frame = 0;
  if (!animated.matches) return;
  const line = innerHeight * .45;
  let next = 0;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i].getBoundingClientRect().top > line) break;
    next = i;
  }
  if (next === shown) return;
  shown = next;
  stage.replaceChildren(steps[next].querySelector('figure').cloneNode(true));
}
function schedule() {
  if (!frame && animated.matches) frame = requestAnimationFrame(update);
}
function layout() {
  story.classList.toggle('scrolling', animated.matches);
  shown = -1;
  update();
}
window.addEventListener('scroll', schedule, {passive:true});
window.addEventListener('resize', schedule);
window.addEventListener('pageshow', schedule);
document.fonts.ready.then(schedule);
animated.addEventListener('change', layout);
layout();
