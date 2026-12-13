// Carry selections between the two forecast pages and keep saved URLs reproducible.
const originalQueries = new WeakMap();

export function syncForecastLinks() {
  for (const link of document.querySelectorAll('[data-forecast-crosslink]')) {
    if (!originalQueries.has(link)) originalQueries.set(link, link.search);
    const query = new URLSearchParams(originalQueries.get(link));
    for (const [key, value] of new URLSearchParams(window.location.search)) query.set(key, value);
    link.search = query.toString();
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
