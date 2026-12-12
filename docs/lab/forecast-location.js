// Carry selections between the two forecast pages and keep saved URLs reproducible.
export function syncForecastLinks() {
  for (const link of document.querySelectorAll('.forecast-switch a, [data-forecast-crosslink]')) {
    link.search = window.location.search;
  }
}

export function saveForecastSelection(fields) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
  syncForecastLinks();
}

export function selectedHorizon(horizons, query) {
  const days = Number(query.get('horizon'));
  if (horizons.includes(days)) return days;
  return horizons.includes(30) ? 30 : horizons[0];
}
