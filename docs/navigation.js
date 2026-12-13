const toggle = document.querySelector('.nav-toggle');
const navigation = document.getElementById('site-nav');

if (toggle && navigation) {
  const resources = navigation.querySelector('details.project-nav');
  const compact = window.matchMedia('(max-width: 60rem)');

  function closeNavigation() {
    resources.open = false;
    toggle.setAttribute('aria-expanded', 'false');
  }
  function matchViewport() {
    closeNavigation();
    toggle.hidden = !compact.matches;
  }

  toggle.addEventListener('click', () => {
    if (toggle.getAttribute('aria-expanded') === 'true') closeNavigation();
    else toggle.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('click', event => {
    if (toggle.contains(event.target)) return;
    if (!navigation.contains(event.target) || event.target.closest('a')) closeNavigation();
    else if (!resources.contains(event.target)) resources.open = false;
  });
  // An expanded mobile disclosure changes the position of later links. Wait for
  // a pointer's click before closing it, while allowing Tab to close it on blur.
  let pointerNavigating = false;
  document.addEventListener('pointerdown', () => { pointerNavigating = true; }, true);
  document.addEventListener('keydown', () => { pointerNavigating = false; }, true);
  navigation.addEventListener('focusout', event => {
    if (pointerNavigating) return;
    if (resources.contains(event.target) && !resources.contains(event.relatedTarget)) resources.open = false;
    if (event.relatedTarget && !navigation.contains(event.relatedTarget) && event.relatedTarget !== toggle) closeNavigation();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (resources.open) {
      event.preventDefault();
      resources.open = false;
      resources.querySelector('summary').focus();
    } else if (toggle.getAttribute('aria-expanded') === 'true') {
      event.preventDefault();
      closeNavigation();
      toggle.focus();
    }
  });
  matchViewport();
  compact.addEventListener('change', matchViewport);
}
