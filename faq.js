// Links from the visual introduction should open the answer they point to.
function openLinkedAnswer() {
  const answer = document.getElementById(location.hash.slice(1));
  if (answer instanceof HTMLDetailsElement) answer.open = true;
}
openLinkedAnswer();
window.addEventListener('hashchange', openLinkedAnswer);
