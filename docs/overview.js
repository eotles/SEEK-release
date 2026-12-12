// Keep each figure with its explanation on small screens and without JavaScript.
// The pinned copy is visual only; each original remains available to screen readers.
const story = document.querySelector('.mefm-story');
const chapters = [...story.querySelectorAll('.mefm-chapter')];
const stage = story.querySelector('.mefm-sticky');
const wide = matchMedia('screen and (min-width: 53rem) and (min-height: 39rem)');
let active = null;
let frame = 0;

function showCurrent() {
  frame = 0;
  if (!wide.matches) return;
  const focusLine = stage.getBoundingClientRect().top + stage.offsetHeight / 2;
  let current = chapters[0];
  for (const chapter of chapters) {
    if (chapter.getBoundingClientRect().top > focusLine) break;
    current = chapter;
  }
  if (active === current) return;
  active = current;
  stage.replaceChildren(current.querySelector('figure').cloneNode(true));
}

function scheduleUpdate() {
  if (!frame) frame = requestAnimationFrame(showCurrent);
}

function setLayout() {
  story.classList.toggle('is-pinned', wide.matches);
  if (wide.matches) {
    showCurrent();
    window.addEventListener('scroll', scheduleUpdate, {passive: true});
    window.addEventListener('resize', scheduleUpdate);
  } else {
    window.removeEventListener('scroll', scheduleUpdate);
    window.removeEventListener('resize', scheduleUpdate);
    stage.replaceChildren();
    active = null;
  }
}

wide.addEventListener('change', setLayout);
setLayout();
