import { createTokenLookup } from './token-lookup.js';
import { mountDictionary } from './dictionary-view.js';

async function loadDictionary() {
  document.getElementById('dict-status').textContent = 'Loading the fitted vocabulary…';
  const response = await fetch(new URL('./tokenizer-lookup.json', import.meta.url));
  if (!response.ok) throw new Error('Could not load the fitted vocabulary.');
  const artifact = await response.json();
  const vocabulary = artifact.rows.map(([token, category]) => ({ token, category }));
  const lookup = createTokenLookup(vocabulary, artifact);
  mountDictionary(lookup, lookup.byToken('LOINC//4544-3')?.id);
}

loadDictionary().catch(() => {
  document.getElementById('dict-status').textContent = 'The vocabulary could not be loaded. Reload this page to try again.';
});
