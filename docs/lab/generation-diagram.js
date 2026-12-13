// Each column uses the same top-to-bottom ranking as the candidate list.
// The next fork starts at the height of the token that actually extended the history.
export const STEPS_PER_PAGE = 6;

export function drawDecisions(graph, {first, count, steps, path, prompt, inspect, selected, lookup, percent, onPick, onLabel}) {
  const ns = 'http://www.w3.org/2000/svg';
  const lead = 78;
  const column = 100;
  const rankY = rank => 48 + rank * 36;
  const width = lead + column * count;
  graph.setAttribute('viewBox', `0 0 ${width} 146`);
  graph.style.width = width + 'px';
  graph.replaceChildren();
  function svg(tag, attrs, content, parent = graph) {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (content !== undefined) node.textContent = content;
    parent.append(node);
    return node;
  }
  const tail = first ? [path[first - 1]] : prompt.slice(-2);
  let sourceY = first ? rankY(steps[first - 1].choices.findIndex(([id]) => id === path[first - 1])) : rankY(1);
  svg('text', {x:6, y:14, class:'gen-svg-step'}, first ? 'Prior step' : 'History');
  svg('line', {x1:8, x2:lead, y1:sourceY, y2:sourceY, class:'gen-svg-input'});
  tail.forEach((id, i) => {
    const x = 9 + i * 32;
    svg('circle', {cx:x, cy:sourceY, r:3.4, fill:'#cfdfd5'});
    svg('text', {x:x - 4, y:sourceY + 17, class:'gen-svg-id'}, String(id));
  });
  for (let i = first; i < first + count; i++) {
    const x = lead + (i - first) * column;
    const optionX = x + 35;
    const accepted = path[i];
    const options = steps[i].choices;
    const stepGroup = svg('g', {'data-column':i});
    const heading = svg('text', {x:optionX, y:14, class:'gen-svg-step', 'text-anchor':'middle'}, 'Step ' + (i + 1), stepGroup);
    if (i === inspect) {
      heading.setAttribute('aria-current', 'step');
      svg('line', {x1:optionX - 19, x2:optionX + 19, y1:19, y2:19, class:'gen-svg-underline'}, undefined, stepGroup);
    }
    if (!options) {
      svg('text', {x:optionX, y:sourceY + 4, class:'gen-svg-step', 'text-anchor':'middle'}, 'Pending', stepGroup);
      continue;
    }
    let nextSourceY = sourceY;
    options.forEach(([id, p], rank) => {
      const y = rankY(rank);
      const taken = id === accepted;
      const active = i === inspect && id === selected;
      const label = lookup.byId(id).label;
      const hint = 'Step ' + (i + 1) + ', choice ' + (rank + 1) + ', ' + label + ', ID ' + id + ', ' + percent(p) + (taken ? ', appended' : ', alternative');
      const group = svg('g', {role:'button', tabindex:0, 'aria-label':hint, 'data-step':i, 'data-id':id,
        class:'gen-node' + (taken ? ' gen-taken' : '') + (active ? ' gen-highlight' : '')}, undefined, stepGroup);
      svg('title', {}, hint, group);
      svg('rect', {x:optionX - 10, y:y - 19, width:62, height:32, fill:'transparent'}, undefined, group);
      svg('path', {d:`M${x} ${sourceY} C${x + 15} ${sourceY} ${optionX - 16} ${y} ${optionX} ${y}`}, undefined, group);
      if (taken) {
        nextSourceY = y;
        if (i + 1 < first + count) svg('path', {d:`M${optionX} ${y} H${x + column}`, class:'gen-through'}, undefined, group);
      }
      svg('circle', {cx:optionX, cy:y, r:4.5}, undefined, group);
      svg('text', {x:optionX + 8, y:y - 6}, String(id), group);
      group.addEventListener('mouseenter', () => onLabel(hint));
      group.addEventListener('focus', () => onLabel(hint));
      group.addEventListener('click', () => onPick(i, id));
      group.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onPick(i, id);
        }
      });
    });
    sourceY = nextSourceY;
  }
}
