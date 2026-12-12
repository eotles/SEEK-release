// A single scene space keeps the same encounter node and model on screen as the
// reader moves between chapters. All positions are functions of scroll progress.
const NS = 'http://www.w3.org/2000/svg';
const clamp = n => Math.max(0, Math.min(1, n));
const blend = (a, b, t) => a + (b - a) * t;
function ease(value, start, end) {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
}
function element(parent, name, attrs = {}, content) {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (content !== undefined) el.textContent = content;
  parent.append(el);
  return el;
}
function show(el, amount) {
  el.setAttribute('opacity', amount.toFixed(3));
  el.style.visibility = amount <= 0 ? 'hidden' : 'visible';
}
function move(el, x, y, scale = 1) {
  el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(3)})`);
}
const group = (parent, attrs) => element(parent, 'g', attrs);
const label = (parent, x, y, text, cls = '', anchor = 'middle') =>
  element(parent, 'text', {x, y, class:cls, 'text-anchor':anchor}, text);
const stroke = (parent, d, cls = '') => element(parent, 'path', {d, class:'diagram-line ' + cls});
function icon(parent, name, x, y, size) {
  return element(parent, 'use', {href:'./assets/mefm-symbols.svg#' + name, x, y, width:size, height:size});
}
function eventNode(parent, name, className = '') {
  const node = group(parent, {class:'event-node ' + className});
  element(node, 'circle', {r:24});
  icon(node, name, -16, -16, 32);
  return node;
}
function token(parent, id, variant = '') {
  const el = group(parent, {class:'diagram-token ' + variant});
  element(el, 'rect', {x:-20, y:-14, width:40, height:28, rx:6});
  const number = label(el, 0, 6, id, 'number');
  return {el, number};
}
function connector(parent, x, y, end) {
  return stroke(parent, `M${x},${y} H${end}`);
}
function modelGlyph(parent, name, attrs = {}) {
  const glyph = group(parent, {class:'model-glyph', ...attrs});
  element(glyph, 'rect', {x:-35, y:-37, width:70, height:74, rx:13});
  icon(glyph, 'model', -26, -29, 52);
  label(glyph, 0, 29, name, 'model-name');
  return glyph;
}

const titles = [
  'One patient, three visits', 'Inside the sore throat visit', 'From events to token IDs',
  'Learning from the next token', 'Generating Sample A', 'Three futures from one visit',
  'Thirty days after discharge', 'Behind the forecast', 'The open SEEK experiment',
];

export function createDiagram(container) {
  const heading = document.createElement('div');
  heading.className = 'diagram-title';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 520 275');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('mefm-canvas');
  const caption = document.createElement('div');
  caption.className = 'diagram-caption';
  container.append(heading, svg, caption);

  // The person and first visits reappear in miniature for the individual forecast.
  const history = group(svg, {'data-layer':'history'});
  const historyLine = connector(history, 50, 130, 460);
  const original = [{x:46, name:'person', lines:['Patient']},
    {x:163, name:'lungs', lines:['Clinic visit for','bronchitis']},
    {x:308, name:'clinic', lines:['Routine','checkup']}];
  const visitNodes = original.map(visit => {
    const el = group(history);
    eventNode(el, visit.name);
    const text = group(el);
    visit.lines.forEach((line, i) => label(text, 0, 49 + i * 21, line, 'node-label'));
    return {el, text, x:visit.x};
  });
  const time = group(history);
  stroke(time, 'M46 235 H470 m-7 -5 7 5 -7 5', 'axis');
  label(time, 264, 260, 'Time', 'secondary');
  const sore = eventNode(svg, 'throat', 'encounter-anchor');
  sore.dataset.node = 'sore-throat';
  const soreTitle = group(svg);
  label(soreTitle, 457, 179, 'Sore throat', 'node-label');
  label(soreTitle, 457, 200, 'visit', 'node-label');
  const contextLabel = label(svg, 68, 39, 'Sore throat visit', 'context-label', 'start');

  const encounter = group(svg, {'data-layer':'encounter'});
  const eventLine = connector(encounter, 86, 119, 433);
  const details = [
    {x:88, icon:'throat', labels:['Symptom site','Throat'], ids:[369]},
    {x:258, icon:'diagnosis', labels:['Diagnosis','Acute pharyngitis'], ids:[370,288]},
    {x:430, icon:'test', labels:['Procedure','Screening culture'], ids:[447]},
  ].map(item => {
    const el = group(encounter);
    const node = eventNode(el, item.icon);
    move(node, 0, 119);
    label(el, 0, 166, item.labels[0], 'secondary');
    label(el, 0, 188, item.labels[1], 'node-label');
    const outputs = group(el);
    stroke(outputs, 'M0 197 v15', 'axis');
    item.ids.forEach((id, i) => move(token(outputs, id).el, (i - (item.ids.length-1)/2)*47, 232));
    return {el, outputs, x:item.x};
  });

  // The input rail and model are shared by training and generation. The model
  // always reads left to right. The lower return path appends a sampled token.
  const machine = group(svg, {'data-layer':'model'});
  connector(machine, 29, 142, 448);
  const inputs = group(machine);
  label(inputs, 20, 92, 'History so far', 'node-label', 'start');
  label(inputs, 17, 147, '…', 'secondary');
  const prefix = Array.from({length:4}, () => token(inputs, ''));
  const inputCount = label(inputs, 21, 182, '', 'secondary', 'start');
  const model = modelGlyph(machine, 'SEEK-T', {'data-node':'model'});
  move(model, 282, 142);
  const flowDot = element(machine, 'circle', {r:4, class:'flow-dot'});

  const training = group(machine, {'data-layer':'training'});
  const covered = token(training, '?', 'unknown');
  move(covered.el, 433, 142);
  const trainingAnswer = token(training, '447', 'predicted');
  move(trainingAnswer.el, 433, 142);
  label(training, 433, 92, 'Next token', 'node-label');
  const trainingScore = label(training, 433, 183, 'Culture · 74.9%', 'secondary');
  const feedback = group(training);
  stroke(feedback, 'M433 193 V215 Q433 231 417 231 H300 Q282 231 282 211 V194 m-5 8 5 -8 5 8', 'return-line');
  label(feedback, 351, 258, 'Use recorded ID 447 to update the weights', 'secondary');
  const learningSignal = element(feedback, 'circle', {r:4, class:'flow-dot'});
  const generation = group(machine, {'data-layer':'generation'});
  const outputHeading = label(generation, 435, 92, '', 'node-label');
  const chance = label(generation, 435, 188, '', 'secondary');
  const result = token(generation, '', 'predicted');
  const returnArc = stroke(generation, 'M435 161 V195 Q435 220 410 220 H208 Q183 220 183 195 V162 m-5 8 5 -8 5 8', 'return-line');
  // Release v0.0.0, three-visits: cases.json supplies the prompt and seed-42
  // continuation. generation-paths.json scores its exact prefixes at T=0.8.
  // The training illustration uses the checkpoint's unadjusted T=1 softmax.
  const drawIds = [17,17,245], chances = ['89.8%', '82.6%', '68.9%'];
  const originalTail = [288,447,7,238];
  const resultNames = ['Long time gap', 'Long time gap', 'Checkup begins'];
  const scoreNote = label(generation, 302, 252, 'Append to the history', 'secondary');
  const predictionLabel = label(generation, 435, 61, '', 'secondary');

  const fork = group(svg, {'data-layer':'patient'});
  const cutoff = group(fork);
  element(cutoff,'rect',{x:133,y:55,width:112,height:163,rx:5,class:'cutoff-fill'});
  stroke(cutoff, 'M245 56 V220', 'cutoff-rule');
  label(cutoff,245,245,'6 months','secondary');
  const paths = [
    {x:352,y:74,id:'A',timing:'~12 months',labelX:352},
    {x:173,y:137,id:'B',timing:'1–3 months',labelX:194},
    {x:471,y:202,id:'C',timing:'~18 months',labelX:466},
  ].map((item, i) => {
    const el = group(fork);
    const path = stroke(el, `M133 137 C159 137 152 ${item.y} ${Math.min(176,item.x)} ${item.y} H${item.x}`, 'sample-path');
    path.setAttribute('pathLength','1');
    const checkup = eventNode(el, 'clinic', i===1 ? 'hit' : 'generated');
    move(checkup,item.x,item.y,.57);
    label(el,item.labelX, item.y-23,`${item.id} · ${item.timing}`,'branch-label',i===2?'end':'middle');
    return {el, path, checkup};
  });

  const population = group(svg, {'data-layer':'population'});
  const people = group(population, {class:'cohort'});
  const individuals = Array.from({length:32}, (_,i) => icon(people, 'person',
    19+(i%8)*19,68+Math.floor(i/8)*26,18));
  label(population,93,191,'32 patients','node-label');
  const chart = group(population);
  label(chart,190,41,'Chance of each visit total','node-label','start');
  connector(chart,190,174,504);
  const bins = ['<20','20–24','25–29','30–34','35–39','40+'];
  const weights = [3,23,34,18,8,14];
  const bars = bins.map((name,i)=>{
    const x=210+i*53, h=weights[i]*2.6;
    const bar = element(chart,'rect',{x:x-16,width:32,y:174,height:0,rx:2,class:'cohort-bar'});
    const amount = label(chart,x,166-h,weights[i]+'%','bar-value');
    label(chart,x,197,name,'bin-label');
    return {bar,amount,h};
  });
  label(chart,345,227,'Total visits in 30 days','secondary');

  const experiment = group(svg, {'data-layer':'experiment'});
  const rail = connector(experiment, 48, 107, 462);
  const stages = [
    {x:48, name:'records', clinical:['Patient','records'], shared:['Synthetic','records']},
    {x:151, name:'encoding', clinical:['Tokenized','histories'], shared:['Fitted','tokenizer']},
    {x:251, name:'model', clinical:['Model','weights'], shared:['Model','weights']},
    {x:353, name:'branches', clinical:['Sampled','futures'], shared:['Sampling','code']},
    {x:462, name:'benchmark', clinical:['Forecast','evaluation'], shared:['Benchmark','and results']},
  ].map(item => {
    const node = group(experiment);
    move(node,item.x,107);
    const mark = item.name === 'model' ? modelGlyph(node,'MEFM') : eventNode(node,item.name);
    if (item.name === 'model') move(mark,0,0,.78);
    const first = label(node,0,55,item.clinical[0],'node-label');
    const second = label(node,0,76,item.clinical[1],'node-label');
    return {...item,node,mark,first,second};
  });
  const reference = group(experiment);
  stroke(reference, 'M48 192 V201 Q48 211 58 211 H452 Q462 211 462 201 V193 m-4 6 4 -6 4 6', 'reference-line');
  const referenceLabel = label(reference,260,244,'Observed outcomes in held-out records','secondary');
  const access = group(experiment,{class:'access-marker'});
  function accessMarker(x,y) {
    const mark = group(access);
    move(mark,x,y);
    element(mark,'circle',{r:12});
    icon(mark,'lock',-9,-9,18);
    return mark;
  }
  const locks = [accessMarker(67,88), accessMarker(170,88), accessMarker(96,211)];
  const clinicalKey = group(access);
  icon(clinicalKey,'lock',19,15,20);
  label(clinicalKey,47,31,'Access may require approval','secondary','start');

  const comparison = group(experiment, {'data-layer':'sampling-comparison'});
  connector(comparison,72,107,127);
  connector(comparison,175,107,223);
  const trialLinks = group(comparison);
  for (const y of [67,148]) {
    stroke(trialLinks,`M279 107 C303 107 298 ${y} 319 ${y} H387 C412 ${y} 407 107 435 107`,'trial-link');
  }
  const draws = [8,32].map((count,i) => {
    const trial = group(comparison,{class:'sampling-trial'});
    move(trial,353,i===0?67:148);
    element(trial,'rect',{x:-41,y:-15,width:82,height:30,rx:6});
    label(trial,0,5,count+' futures','trial-label');
    return trial;
  });

  function drawExperiment(s) {
    // The workload chart contracts into the right-hand evaluation stage.
    // Reconstruct its inputs moving backwards along the same experimental flow.
    if (s<6.91) {
      move(population,0,0);
      show(population,ease(s,6.05,6.25));
      show(experiment,0);
      return;
    }
    const unroll = ease(s,6.91,7.24);
    const scale = blend(1,.13,unroll);
    move(population,(462-.13*260)*unroll,(107-.13*138)*unroll,scale);
    show(population,ease(s,6.05,6.25)*(1-ease(s,7.10,7.24)));
    show(experiment,ease(s,7.11,7.26));
    const switchData = ease(s,8.03,8.25);
    const shared = s>=8.14;
    const compare = ease(s,8.51,8.74);
    // Preserve the topology when showing the entirely separate synthetic study.
    const sourceFade = 1 - .38 * Math.sin(Math.PI*switchData);
    const left = blend(462,48,ease(s,7.19,7.57));
    rail.setAttribute('d',`M${left} 107 H462`);
    show(rail,1-compare);
    stages.forEach((stage,i) => {
      const rollout = ease(s,7.1+(4-i)*.075,7.27+(4-i)*.075);
      show(stage.node,rollout*sourceFade*(i===3?1-compare:1));
      stage.first.textContent = (shared?stage.shared:stage.clinical)[0];
      stage.second.textContent = (shared?stage.shared:stage.clinical)[1];
      if (i===2) stage.mark.lastElementChild.textContent=shared?'SEEK-T':'MEFM';
    });
    show(reference,ease(s,7.46,7.66)*sourceFade);
    referenceLabel.textContent = shared ? 'Same held-out cases and observed outcomes' : 'Observed outcomes in held-out records';
    show(access,1-ease(s,7.98,8.12));
    locks.forEach((lock,i)=>show(lock,ease(s,7.60+i*.065,7.75+i*.065)));
    show(clinicalKey,ease(s,7.6,7.76));
    show(comparison,compare);
    draws.forEach((trial,i)=>show(trial,ease(s,8.58+i*.09,8.75+i*.09)));
  }

  function update(s) {
    const chapter = Math.min(titles.length-1, Math.max(0, Math.floor(s)));
    heading.textContent = titles[chapter];
    const zoom = ease(s,.92,1.34), zoomOut = ease(s,4.93,5.29);
    const end = 1-ease(s,5.94,6.2);
    let note = '';
    const historyFade = (1-zoom) + ease(s,5.1,5.31)*end;
    show(history, historyFade);
    const mini = zoomOut;
    const spacing = blend(1,.258,mini);
    const y = blend(130,137,mini);
    const firstX = blend(46,20,mini);
    const xAt = x => firstX + (x-46)*spacing;
    const lineEnd = xAt(blend(51,457,ease(s,.02,.84)));
    historyLine.setAttribute('d',`M${xAt(46)},${y} H${lineEnd}`);
    move(history,0,0);
    visitNodes.forEach((v,i) => {
      const visible = i===0 ? 1 : ease(s, i === 1 ? .09 : .36, i === 1 ? .26 : .53);
      show(v.el,visible);
      move(v.el,xAt(v.x),y,blend(.92+.08*visible,.4,mini));
      show(v.text,1-zoom);
    });
    show(time,1-zoom);
    show(soreTitle,ease(s,.64,.84)*(1-zoom));
    show(contextLabel, ease(s,1.23,1.34)*(1-zoomOut));
    // Move the very same sore-throat node along an arc into the encounter,
    // and back onto its miniature timeline when the view zooms out.
    const x = blend(blend(457,39,zoom),133,zoomOut);
    const sy = blend(blend(130,33,zoom)-32*Math.sin(zoom*Math.PI),137,zoomOut);
    move(sore,x,sy,blend(blend(1,.64,zoom),.55,zoomOut));
    show(sore,ease(s,.63,.82)*end);
    const encounterOpacity = ease(s,1.19,1.4)*(1-ease(s,2.92,3.06));
    show(encounter,encounterOpacity);
    eventLine.setAttribute('d',`M88 119 H${blend(88,430,ease(s,1.29,1.86))}`);
    details.forEach(({el,outputs,x},i) => {
      const reveal = ease(s,1.27+i*.22,1.4+i*.22);
      move(el,x,0);
      show(el,reveal);
      const coded = ease(s,2.04+i*.21,2.21+i*.21);
      show(outputs,coded);
      outputs.setAttribute('transform',`translate(0 ${(1-coded)*-12})`);
    });

    const modelOn = ease(s,3.075,3.21)*(1-ease(s,4.94,5.06));
    show(machine,modelOn);
    move(machine, 118*zoomOut, 63*zoomOut, 1-.5*zoomOut);
    show(training,1-ease(s,3.92,3.99));
    show(generation,ease(s,4.0,4.12));
    show(covered.el,1-ease(s,3.41,3.58));
    show(trainingAnswer.el,ease(s,3.41,3.58));
    show(trainingScore,ease(s,3.45,3.65));
    show(feedback,ease(s,3.58,3.70));
    const learn = ease(s,3.67,3.89);
    move(learningSignal, blend(433,282,learn), 193+37*Math.sin(learn*Math.PI));
    show(learningSignal, Math.sin(learn*Math.PI));
    const pulse = Math.sin(Math.PI*ease(s,3.80,3.965));
    model.firstElementChild.style.strokeWidth = String(1.8+3.5*pulse);
    model.firstElementChild.style.fill = pulse>.45 ? '#625239' : '';
    const reading = ease(s,3.21,3.46);
    if (s<4) {
      // The final three known IDs precede the bacterial culture in the record.
      [369,370,288].forEach((id,i)=>{
        prefix[i].number.textContent=id;
        move(prefix[i].el,61+i*56,142);
        show(prefix[i].el,1);
      });
      show(prefix[3].el,0);
      inputCount.textContent='27 recorded tokens';
      move(flowDot,blend(194,412,reading),142);
      show(flowDot,Math.sin(reading*Math.PI));
    } else {
      const loops = clamp((s-4.03)/.9)*3;
      const step = Math.min(2,Math.floor(loops));
      const phase = loops-step;
      const append = ease(phase,.53,.90);
      const tail = [...originalTail,...drawIds.slice(0,step)].slice(-4);
      prefix.forEach((t,i)=>{
        t.number.textContent=tail[i];
        move(t.el,48+i*45-45*append,142);
        show(t.el,i===0 ? 1-ease(phase,.40,.52) : 1);
        t.el.classList.toggle('sampled-prefix', i >= 4-step);
      });
      inputCount.textContent=`${30+step+(phase>=.9?1:0)} tokens in history`;
      predictionLabel.textContent='Sample A · draw '+(step+1);
      outputHeading.textContent=phase<.24?'Next token':resultNames[step];
      chance.textContent=chances[step]+' chance';
      show(chance,ease(phase,.19,.32)*(1-ease(phase,.44,.52)));
      result.number.textContent=drawIds[step];
      // A sampled token moves around the model and lands in the newly open
      // slot. The next cycle reads the extended prefix in that same position.
      const outX = blend(435,183,append);
      const outY = 142+76*Math.sin(Math.PI*append);
      move(result.el,outX,outY);
      show(result.el,ease(phase,.18,.29));
      show(returnArc,ease(phase,.37,.52)*(1-ease(phase,.89,.99)));
      show(scoreNote,ease(phase,.4,.54)*(1-ease(phase,.88,.99)));
      const pass=ease(phase,.01,.23);
      move(flowDot,blend(208,414,pass),142);
      show(flowDot,Math.sin(pass*Math.PI));
    }
    if (s<4) prefix.forEach(t=>t.el.classList.remove('sampled-prefix'));

    show(fork,ease(s,5.12,5.3)*end);
    paths.forEach(({el,path,checkup},i)=>{
      const reveal=ease(s,5.16+i*.19,5.35+i*.19);
      show(el,reveal);
      path.setAttribute('stroke-dasharray',`${reveal} 1`);
      show(checkup,ease(reveal,.63,1));
    });
    show(cutoff,ease(s,5.72,5.88));
    drawExperiment(s);
    individuals.forEach((el,i)=>show(el,ease(s,6.06+i*.009,6.15+i*.009)));
    const chartProgress=ease(s,6.43,6.76);
    show(chart,chartProgress);
    bars.forEach(({bar,amount,h})=>{
      bar.setAttribute('height',h*chartProgress);
      bar.setAttribute('y',174-h*chartProgress);
      show(amount,ease(chartProgress,.5,1));
    });
    if (s<1) note='Each visit adds events to the patient’s record.';
    else if (s<2) note='Three selected events, in the order they were recorded.';
    else if (s<3) note='One diagnosis, J02.9, occupies two tokens.';
    else if (s<4) note=s<3.6?'Hide the next token. Let the model score the possibilities.':'The recorded answer provides the training signal.';
    else if (s<5) note='The drawn token joins the history for the next prediction.';
    else if (s<6) note=s<5.72?'Every path starts from the same observed visit.':'One of these three futures has a checkup within six months.';
    else if (s<7) note=s<6.45 ? 'Each person starts a separate 30-day follow-up at discharge.' : 'Separate discharge cohort · 28 visits at the median, 24 observed';
    else if (s<8) note='Checking a forecast requires the records of what actually happened.';
    else note=s<8.52 ? 'SEEK starts with a separate population of simulated patients.' : 'Score both sampling runs against the same benchmark.';
    caption.textContent=note;
  }
  return update;
}
