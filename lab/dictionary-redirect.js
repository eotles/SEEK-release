// Preserve bookmarks for the dictionary that was previously embedded in the lab.
function openMovedDictionary() {
  const hash = window.location.hash;
  if (hash === '#token-dictionary' || /^#token-\d+$/.test(hash)) {
    const destination = new URL('./dictionary.html', window.location.href);
    if (hash !== '#token-dictionary') destination.hash = hash;
    window.location.replace(destination);
  }
}
openMovedDictionary();
window.addEventListener('hashchange', openMovedDictionary);
