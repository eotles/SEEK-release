// Keep links to sections that moved between pages, including saved query parameters.
function followMovedSection() {
  const section = document.getElementById(window.location.hash.slice(1));
  if (!section?.hasAttribute('data-moved-section')) return;
  const link = section.querySelector('a[href]');
  if (!link) return;
  const destination = new URL(link.href);
  destination.search = window.location.search;
  window.location.replace(destination);
}
followMovedSection();
window.addEventListener('hashchange', followMovedSection);
