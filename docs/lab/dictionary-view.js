const element = (tag, value, className) => {
  const node = document.createElement(tag);
  node.textContent = value ?? '';
  if (className) node.className = className;
  return node;
};
const categoryNames = {
  age_start: 'Age and first-visit year', chief_complaint: 'Reason for visit',
  chief_complaint_body_location: 'Symptom location', department_specialty: 'Department specialty',
  diagnosis: 'Diagnosis', encounter_end: 'Encounter end', encounter_start: 'Encounter start',
  medication: 'Medication', numeric_lab: 'Measurement', procedure: 'Procedure',
  quantile: 'Measurement bin', race: 'Race', sex: 'Sex', special: 'Record markers', time: 'Time gap',
};
export function mountDictionary(lookup, initialId) {
  const get = id => document.getElementById(id);
  const query = get('dict-query'), category = get('dict-category'), entry = get('dict-entry');
  const rows = get('dict-rows');
  const options = new Map();
  let matches = lookup.rows, selected;
  for (const value of [...new Set(lookup.rows.map(row => row.category))].sort(
    (a, b) => categoryNames[a].localeCompare(categoryNames[b]),
  )) category.add(new Option(categoryNames[value], value));

  function tokenLink(id) {
    const a = element('a', 'ID ' + id); a.href = '#token-' + id;
    return a;
  }

  function codeList(codes) {
    const list = element('ul', '', 'dict-codes');
    for (const code of codes) {
      const item = element('li');
      item.append(element('strong', code.label), element('span', code.system + ' ' + code.code));
      const parts = element('span', '', 'dict-parts');
      code.ids.forEach((id, i) => {
        if (i) parts.append(document.createTextNode(' + '));
        parts.append(tokenLink(id));
      });
      item.append(parts);
      if (!code.fullyRepresentable) item.append(element('small', 'One code piece maps to the unknown token.'));
      list.append(item);
    }
    return list;
  }

  function drawEntry() {
    entry.replaceChildren();
    if (!selected) { entry.hidden = true; return; }
    entry.hidden = false;
    const row = selected;
    const stamp = element('div', '', 'dict-stamp');
    stamp.append(tokenLink(row.id), element('span', categoryNames[row.category]));
    const back = element('button', 'Back to results', 'dict-return');
    back.type = 'button';
    back.addEventListener('click', () => {
      rows.focus({preventScroll:true});
      rows.scrollIntoView({block:'nearest'});
    });
    stamp.append(back);
    entry.append(stamp, element('h2', row.label), element('code', row.token, 'dict-spelling'));
    if (row.detail) entry.append(element('p', row.detail, 'dict-description'));
    const count = element('p', '', 'dict-frequency');
    count.append(element('strong', row.trainCount.toLocaleString('en-US')),
      document.createTextNode(' occurrences in serialized training histories'));
    entry.append(count);
    const groups = row.category === 'numeric_lab' ? lookup.measurementBins(row.token) : [];
    if (groups.length) {
      const thresholds = element('details', '', 'dict-disclosure');
      thresholds.append(element('summary', 'Fitted result bins'));
      for (const group of groups) {
        const table = element('table');
        table.append(element('caption', group.unit ? 'Unit · ' + group.unit : 'Unit unspecified'));
        const head = table.createTHead().insertRow();
        head.append(element('th', 'Token'), element('th', 'Value range'));
        const body = table.createTBody();
        for (const bin of group.bins) {
          const tr = body.insertRow();
          const value = element('td', bin.label); value.title = bin.exactLabel;
          tr.append(element('th', bin.token), value);
        }
        thresholds.append(table);
      }
      entry.append(thresholds);
    }
    if (['diagnosis', 'medication'].includes(row.category)) {
      const codes = lookup.codesForToken(row.id);
      if (codes.length) {
        const details = element('details', '', 'dict-disclosure');
        details.append(element('summary', 'Codes using this piece in the released cohort (' + codes.length + ')'));
        details.addEventListener('toggle', () => details.append(codeList(codes)), {once:true});
        entry.append(details);
      }
    }
  }

  function optionFor(row) {
    if (!options.has(row.id)) {
      const option = element('li', '', 'dict-row');
      option.id = 'dict-option-' + row.id;
      option.dataset.id = row.id;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.append(element('span', '#' + row.id), element('span', row.label));
      options.set(row.id, option);
    }
    return options.get(row.id);
  }

  function reveal(option, center) {
    const bounds = rows.getBoundingClientRect(), item = option.getBoundingClientRect();
    const top = item.top - bounds.top - rows.clientTop;
    const below = top + item.height - rows.clientHeight;
    if (center) rows.scrollTop += top - (rows.clientHeight - item.height) / 2;
    else if (top < 0) rows.scrollTop += top;
    else if (below > 0) rows.scrollTop += below;
  }

  function select(row, center = false) {
    if (selected) options.get(selected.id)?.setAttribute('aria-selected', 'false');
    selected = row;
    if (row) {
      const option = optionFor(row);
      option.setAttribute('aria-selected', 'true');
      rows.setAttribute('aria-activedescendant', option.id);
      reveal(option, center);
    } else rows.removeAttribute('aria-activedescendant');
    drawEntry();
  }

  function filter(selectedId, center = false) {
    const search = query.value.trim();
    matches = lookup.search(search, category.value);
    get('dict-count').textContent = matches.length
      ? matches.length.toLocaleString('en-US') + (search || category.value !== 'all' ? ' matching ' : ' ') +
        (matches.length === 1 ? 'token' : 'tokens')
      : 'No matching tokens';
    rows.hidden = matches.length === 0;
    get('dict-empty').hidden = matches.length > 0;
    const fragment = document.createDocumentFragment();
    for (const row of matches) fragment.append(optionFor(row));
    rows.replaceChildren(fragment);
    rows.scrollTop = 0;
    const hits = get('dict-code-hits');
    hits.replaceChildren();
    if (search.length >= 2 && ['all', 'diagnosis', 'medication'].includes(category.value)) {
      const codes = lookup.findCodes(search).filter(code => category.value === 'all' ||
        code.system === (category.value === 'diagnosis' ? 'ICD-10-CM' : 'ATC'));
      if (codes.length) {
        const details = element('details', '', 'dict-disclosure');
        details.open = codes.length === 1;
        details.append(element('summary', codes.length + (codes.length === 1 ? ' matching clinical code' : ' matching clinical codes') + ' in the released cohort'), codeList(codes));
        hits.append(details);
      }
    }
    select(matches.find(row => row.id === selectedId) ?? matches[0], center);
  }

  function remember() {
    history.replaceState({...history.state, dictionary: {
      query:query.value, category:category.value, id:selected?.id, scroll:rows.scrollTop,
    }}, '');
  }

  function focusEntry() {
    entry.focus({preventScroll:true});
    entry.scrollIntoView({block:'nearest'});
  }

  function navigate(row, fromLink, inspect = false) {
    const hash = '#token-' + row.id;
    if (location.hash !== hash) {
      remember();
      history.pushState(null, '', hash);
    }
    if (fromLink && (query.value || category.value !== 'all')) {
      query.value = '';
      category.value = 'all';
      filter(row.id, true);
    } else select(row, fromLink);
    remember();
    if (fromLink || inspect || window.matchMedia('(max-width:44rem)').matches) focusEntry();
    else rows.focus({preventScroll:true});
  }

  function restore() {
    const target = /^#token-(\d+)$/.exec(location.hash);
    const saved = history.state?.dictionary;
    query.value = saved?.query ?? '';
    category.value = saved?.category ?? 'all';
    const id = (target && lookup.byId(target[1])?.id) ?? saved?.id ?? initialId;
    filter(id, !saved);
    if (saved) rows.scrollTop = saved.scroll;
    else if (target && lookup.byId(target[1])) focusEntry();
  }

  function changeFilter() {
    // A search starts a new view when arriving from a bookmarked token.
    if (/^#token-\d+$/.test(location.hash)) history.pushState(null, '', location.pathname + location.search);
    filter();
  }
  query.addEventListener('input', changeFilter);
  category.addEventListener('change', changeFilter);

  rows.addEventListener('click', event => {
    const option = event.target.closest('[role="option"]');
    if (option) navigate(lookup.byId(option.dataset.id), false);
  });
  rows.addEventListener('keydown', event => {
    if (!selected || event.altKey || event.metaKey || event.ctrlKey) return;
    const index = matches.indexOf(selected);
    const stride = Math.max(1, Math.floor(rows.clientHeight / optionFor(selected).offsetHeight));
    const next = {ArrowUp:index - 1, ArrowDown:index + 1, Home:0, End:matches.length - 1,
      PageUp:index - stride, PageDown:index + stride}[event.key];
    if (next !== undefined) {
      event.preventDefault();
      select(matches[Math.max(0, Math.min(matches.length - 1, next))]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(selected, false, true);
    }
  });
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target.closest('a');
    if (!link || link.target === '_blank') return;
    const anchor = /^#token-(\d+)$/.exec(link.getAttribute('href'));
    const target = anchor && lookup.byId(anchor[1]);
    if (target) { event.preventDefault(); navigate(target, true); }
    else remember();
  });
  window.addEventListener('hashchange', () => {
    if (history.state?.dictionary || !location.hash || /^#token-\d+$/.test(location.hash)) restore();
  });
  window.addEventListener('pagehide', remember);
  get('dict-status').hidden = true;
  get('dict-workbench').hidden = false;
  restore();
}
