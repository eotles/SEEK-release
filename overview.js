import {createDiagram} from './lab/mefm-diagram.js';

const story = document.querySelector('.mefm-story');
const chapters = [...story.querySelectorAll('.mefm-chapter')];
const stage = story.querySelector('.mefm-sticky');
const updateDiagram = createDiagram(stage);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const short = matchMedia('(max-height: 29rem)');
const narrow = matchMedia('(max-width: 53rem)');
const stills = [.88, 1.93, 2.83, 3.90, 4.75, 5.90, 6.89, 7.92, 8.94];
let frame = 0;
let active = false;

// Stable inline figures also support printing and visitors who reduce motion.
chapters.forEach((chapter, index) => {
  const graphic = document.createElement('div');
  graphic.className = 'mefm-still';
  graphic.setAttribute('aria-hidden','true');
  chapter.querySelector('figure').append(graphic);
  createDiagram(graphic)(stills[index]);
});
story.classList.add('has-diagrams');

function paint() {
  frame = 0;
  if (!active) return;
  const readingLine = narrow.matches
    ? stage.getBoundingClientRect().height + window.innerHeight * .14
    : window.innerHeight * .42;
  let position = 0;
  for (const [index,chapter] of chapters.entries()) {
    const box = chapter.getBoundingClientRect();
    if (box.top > readingLine) break;
    let span = box.height;
    if (index === chapters.length-1) {
      // The footer may arrive before the reader can move the last chapter
      // completely past the reading line. Finish its scene while it is in view.
      const remaining = document.documentElement.scrollHeight - innerHeight - scrollY;
      span = Math.min(span, Math.max(1, remaining + readingLine - box.top));
    }
    position = index + Math.min(.999, (readingLine - box.top) / span);
  }
  updateDiagram(position);
}
function schedule() {
  if (!frame && active) frame = requestAnimationFrame(paint);
}
function setLayout() {
  active = !short.matches && !reduced.matches;
  story.classList.toggle('is-scrolling',active);
  paint();
}
// The pinned graphic can wrap to a second caption line on a phone. Reserve
// its measured height so the explanatory text always stays below it.
new ResizeObserver(() => {
  if (active && narrow.matches) {
    story.style.setProperty('--stage-height', stage.offsetHeight + 'px');
    schedule();
  }
}).observe(stage);
window.addEventListener('scroll',schedule,{passive:true});
window.addEventListener('resize',schedule);
window.addEventListener('pageshow',schedule);
document.fonts.ready.then(schedule);
for (const query of [reduced,short,narrow]) query.addEventListener('change',setLayout);
setLayout();
