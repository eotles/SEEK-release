// Each family comes from the category stored for that ID in the fitted vocabulary.
// Related categories share a color; outcomes are a separate layer on the plot.
export const tokenFamilies = [
  { label: 'Time gap', color: '#9ca8b4', categories: ['time'] },
  { label: 'Visit boundary', color: '#23675c', categories: ['encounter_start', 'encounter_end'] },
  { label: 'Visit context', color: '#55a6a2', categories: ['department_specialty', 'chief_complaint', 'chief_complaint_body_location'] },
  { label: 'Diagnosis', color: '#c27532', categories: ['diagnosis'] },
  { label: 'Medication', color: '#9461a3', categories: ['medication'] },
  { label: 'Procedure', color: '#456fba', categories: ['procedure'] },
  { label: 'Lab or result', color: '#bc5360', categories: ['numeric_lab', 'quantile'] },
  { label: 'Record or demographics', color: '#867957', categories: ['special', 'age_start', 'race', 'sex'] },
];
const familyByCategory = new Map(tokenFamilies.flatMap(family => family.categories.map(category => [category, family])));
export function tokenFamily(category) {
  return familyByCategory.get(category);
}

const left = 34, right = 8, top = 22, rowHeight = 15;

export function mountTokenMatrix(plot, onSelect) {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'group');
  canvas.setAttribute('aria-label', 'All sampled draws by generated token position');
  canvas.setAttribute('aria-describedby', 'mh-keys');
  const cursor = document.createElement('span');
  cursor.className = 'mh-cursor';
  cursor.setAttribute('aria-hidden', 'true');
  plot.append(canvas, cursor);
  let paths, families, occurrences = [], horizonSeconds, row = 0, col = 0;

  const widthPerToken = () => (canvas.clientWidth - left - right) / paths.maxLength;
  const xCenter = position => left + (position + .5) * widthPerToken();
  function select(r, c) {
    row = r;
    col = c;
    if (!paths || canvas.clientWidth <= left + right) return;
    cursor.style.left = xCenter(col) + 'px';
    cursor.style.top = (top + row * rowHeight + 9) + 'px';
    canvas.setAttribute('aria-label', 'All sampled draws by generated token position. Selected draw ' + (r + 1) + ', token ' + (c + 1) + '.');
  }

  function paint() {
    if (!paths || canvas.clientWidth <= left + right) return;
    const width = canvas.clientWidth;
    const height = top + paths.draws.length * rowHeight + 3;
    canvas.style.height = height + 'px';
    // Retain a pixel for every position even when the CSS width is smaller.
    const ratio = Math.max(window.devicePixelRatio || 1, paths.maxLength / (width - left - right));
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(canvas.width / width, canvas.height / height);
    const step = widthPerToken();
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#45595a';
    ctx.fillText('Draw', 1, 13);
    const tickCount = width < 400 ? 3 : 5;
    for (let tick = 0; tick < tickCount; tick++) {
      const position = Math.round((paths.maxLength - 1) * tick / (tickCount - 1));
      ctx.textAlign = tick === 0 ? 'left' : tick === tickCount - 1 ? 'right' : 'center';
      ctx.fillText(String(position + 1), xCenter(position), 13);
    }
    ctx.textAlign = 'left';
    for (const [r, draw] of paths.draws.entries()) {
      const y = top + r * rowHeight;
      ctx.fillStyle = '#45595a';
      ctx.fillText(String(r + 1).padStart(2, '0'), 4, y + 12);
      let activeColor, inside = true;
      for (const [c, id] of draw.tokenIds.entries()) {
        const color = families[id].color;
        if (activeColor !== color) { ctx.fillStyle = color; activeColor = color; }
        if (inside && draw.elapsedSeconds[c] > horizonSeconds) {
          ctx.globalAlpha = .25;
          inside = false;
        }
        ctx.fillRect(left + c * step, y + 6, step + .15, 7);
      }
      ctx.globalAlpha = 1;
    }
    // Diamonds live above the token stripe, so even a single-token outcome
    // stays visible without changing the color of the underlying clinical token.
    ctx.fillStyle = '#18313c';
    ctx.beginPath();
    for (const hit of occurrences) {
      const x = xCenter(hit.start), y = top + hit.row * rowHeight + 4;
      ctx.moveTo(x, y - 3.3);
      ctx.lineTo(x + 3.3, y);
      ctx.lineTo(x, y + 3.3);
      ctx.lineTo(x - 3.3, y);
      ctx.closePath();
    }
    ctx.fill();
    select(row, col);
  }

  new ResizeObserver(paint).observe(plot);
  canvas.addEventListener('click', event => {
    if (!paths) return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top - top;
    const r = Math.floor(y / rowHeight);
    if (r < 0 || r >= paths.draws.length || x < left || x > rect.width - right) return;
    let c = Math.min(paths.maxLength - 1, Math.floor((x - left) / widthPerToken()));
    if (y % rowHeight < 7) {
      let distance = 5;
      for (const hit of occurrences) {
        if (hit.row !== r) continue;
        const d = Math.abs(x - xCenter(hit.start));
        if (d <= distance) { distance = d; c = hit.start; }
      }
    }
    onSelect(r, c);
  });

  canvas.addEventListener('keydown', event => {
    if (!paths || event.altKey || event.metaKey || event.shiftKey) return;
    const dest = {
      ArrowLeft: [row, col - 1], ArrowRight: [row, col + 1],
      ArrowUp: [row - 1, col], ArrowDown: [row + 1, col],
      Home: [event.ctrlKey ? 0 : row, 0],
      End: [event.ctrlKey ? paths.draws.length - 1 : row, paths.maxLength - 1],
    }[event.key];
    if (dest) { event.preventDefault(); onSelect(...dest); }
  });

  return {
    update(nextPaths, nextFamilies, nextOccurrences, nextHorizon) {
      paths = nextPaths; families = nextFamilies; occurrences = nextOccurrences; horizonSeconds = nextHorizon;
      paint();
    },
    select,
  };
}
