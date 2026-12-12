const menu = document.querySelector('.project-nav');
const toggle = document.querySelector('.nav-toggle');
const navigation = document.getElementById('site-nav');

if (menu && toggle && navigation) {
  const compact = window.matchMedia('(max-width: 60rem)');

  function closeNavigation() {
    menu.open = false;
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
    if (event.target.closest('a') || (!navigation.contains(event.target) && !toggle.contains(event.target))) {
      closeNavigation();
    } else if (!menu.contains(event.target)) {
      menu.open = false;
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (menu.open) {
      menu.open = false;
      menu.querySelector('summary').focus();
    } else if (toggle.getAttribute('aria-expanded') === 'true') {
      closeNavigation();
      toggle.focus();
    }
  });
  matchViewport();
  compact.addEventListener('change', matchViewport);
}
