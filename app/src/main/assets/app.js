'use strict';

const stages = [
  'Korean → English', 'Spelling recognition', 'English → Korean',
  'Match the definition', 'Recall and type'
];
const storageKey = 'vocabulary-ninja-progress';
const app = document.getElementById('app');
const get = id => document.getElementById(id);
const escapeText = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const normalize = text => text.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
const baseUnitCount = units.length;
const coursePackKey = 'vn-course-pack-v1';
const bookIds = ['400','800','1200'];
const bookOf = index => index < baseUnitCount ? '400' : index < baseUnitCount + 16 ? '800' : '1200';
const offsetOf = book => book === '400' ? 0 : book === '800' ? baseUnitCount : baseUnitCount + 16;
const unitLabel = index => 'Word Up ' + bookOf(index) + ' · Unit ' + (index - offsetOf(bookOf(index)) + 1) + ' · ' + units[index].title;
const availableBooks = () => bookIds.filter(book => units[offsetOf(book)]);
const bookSize = book => book === '400' ? baseUnitCount : 16;
const bookProgress = (student, book) => book === '400' ? student.next : ((student.bookNext || {})[book] || 0);
const totalProgress = student => availableBooks().reduce((sum, book) => sum + bookProgress(student, book), 0);
const completeUnits = student => availableBooks().reduce((sum, book) => sum + Math.floor(bookProgress(student, book) / stages.length), 0);
function advanceBook(student, book) {
  if (book === '400') student.next++;
  else {
    if (!student.bookNext) student.bookNext = {};
    student.bookNext[book] = bookProgress(student, book) + 1;
  }
}
let coursePack = null;
function applyCoursePack(pack) {
  if (!pack || pack.kind !== 'vocabulary-ninja-course-pack' || pack.version !== 1 || !pack.books) throw Error('Invalid course pack');
  for (const book of ['800','1200']) {
    const list = pack.books[book];
    if (!Array.isArray(list) || list.length !== 16) throw Error('Expected 16 units per book');
    for (const unit of list) {
      if (!unit || typeof unit.title !== 'string' || !Array.isArray(unit.words) || unit.words.length !== 20 ||
          unit.words.some(row => !Array.isArray(row) || row.length !== 4 || row.some(x => typeof x !== 'string' || !x.trim()))) throw Error('Invalid vocabulary unit');
      if (book === '1200' && (!Array.isArray(unit.sentences) || unit.sentences.length !== 20 ||
          unit.sentences.some(q => !q || ['word','en','ko'].some(key => typeof q[key] !== 'string' || !q[key].trim()) || !q.en.includes('____')))) throw Error('Invalid sentence practice');
    }
  }
  units.splice(baseUnitCount, units.length - baseUnitCount, ...pack.books['800'], ...pack.books['1200']);
  coursePack = pack;
}
try {
  const savedPack = localStorage.getItem(coursePackKey);
  if (savedPack) applyCoursePack(JSON.parse(savedPack));
} catch (error) { console.error('Course pack could not be read', error); }
let selectedBook = '400';
let lessonLength = 20;
let pointsEnabled = localStorage.getItem('vn-points') !== 'off';
let importMode = 'backup';
const countOptions = count => [5,10,20].map(n => '<option value="' + n + '"' + (n === count ? ' selected' : '') + '>' + n + ' words</option>').join('');
const safeCount = (count, fallback = 10) => [5,10,20].includes(Number(count)) ? Number(count) : fallback;
function togglePoints() {
  pointsEnabled = !pointsEnabled;
  localStorage.setItem('vn-points', pointsEnabled ? 'on' : 'off');
  home();
}
function importCoursePack() {
  importMode = 'courses';
  if (window.NinjaFiles) window.NinjaFiles.importProgress();
  else alert('Use the Android app to import your course pack.');
}
const accepted = (correct, total) => correct * 5 >= total * 4;
const attempts = profile => Array.isArray(profile.history) ? profile.history : [];
const allProfiles = () => Object.values(state.profiles);
const freshProfile = name => ({ name, next: 0, xp: 0, history: [] });
let state = loadState();
let activeName = null;
let dispose = null;
let competition = state?.competition;
let audio;
let muted = localStorage.getItem('vn-sound') === 'off';

function loadLegacyProfiles(raw, records) {
  const profiles = Object.create(null);
  for (const [name, old] of Object.entries(raw || {})) {
    const next = Math.min(12, Math.max(0, Number(old.next) || 0));
    profiles[name] = {
      name, next: Math.floor(next / 6) * stages.length + next % 6,
      xp: Number(old.xp) || 0,
      history: attempts(old).map(item => ({
        unit: item.unit, title: item.mode, correct: item.score, total: item.total,
        wrong: Array.isArray(item.wrong) ? item.wrong : [], kind: 'legacy'
      }))
    };
  }
  for (const item of Array.isArray(records) ? records : []) {
    if (typeof item.name !== 'string') continue;
    const profile = profiles[item.name] || (profiles[item.name] = freshProfile(item.name));
    profile.history.push({
      unit: null, title: 'Original arcade', correct: item.correct, total: item.correct,
      wrong: [], kind: 'legacy', penalties: item.mistakes, seconds: item.seconds
    });
  }
  return profiles;
}

function loadState() {
  try {
    const snapshot = JSON.parse(localStorage.getItem(storageKey));
    if (snapshot?.version === 1) return restoreState(snapshot);
    if (snapshot) throw new Error('Unsupported progress version');
    return {
      version: 1,
      profiles: loadLegacyProfiles(JSON.parse(localStorage.getItem('vn2')),
        JSON.parse(localStorage.getItem('records'))),
      competitions: [], competition: null
    };
  } catch (error) {
    console.error(error);
    return null;
  }
}

function restoreState(snapshot) {
  if (snapshot?.version !== 1 || !snapshot.profiles || !Array.isArray(snapshot.competitions)) {
    throw new Error('Invalid progress backup');
  }
  for (const [name, profile] of Object.entries(snapshot.profiles)) {
    if (profile?.name !== name || !Array.isArray(profile.history) ||
        !Number.isInteger(profile.next) || profile.next < 0 || profile.next > baseUnitCount * stages.length ||
        (profile.bookNext && Object.entries(profile.bookNext).some(([book,next]) => !['800','1200'].includes(book) || !Number.isInteger(next) || next < 0 || next > 16 * stages.length)) ||
        !Number.isFinite(profile.xp) ||
        profile.history.some(item => !item || typeof item.title !== 'string' ||
          !Array.isArray(item.wrong) || item.wrong.some(word => typeof word !== 'string'))) {
      throw new Error('Invalid student progress');
    }
  }
  for (const meet of [...snapshot.competitions, ...(snapshot.competition ? [snapshot.competition] : [])]) {
    if (!meet || !Number.isInteger(meet.unit) || !units[meet.unit] ||
        !Number.isInteger(meet.game) || !arcadeGames[meet.game] || !Number.isInteger(meet.seed) ||
        !Array.isArray(meet.names) || new Set(meet.names).size !== meet.names.length ||
        meet.names.some(name => !Object.prototype.hasOwnProperty.call(snapshot.profiles, name)) ||
        !Array.isArray(meet.results) || meet.results.length > meet.names.length ||
        meet.results.some((result, index) => !result || result.name !== meet.names[index] ||
          !Number.isFinite(result.points) || !Number.isFinite(result.ms))) {
      throw new Error('Invalid class competition');
    }
  }
  snapshot.profiles = Object.assign(Object.create(null), snapshot.profiles);
  return snapshot;
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (error) {
    console.error(error);
    alert('Progress could not be saved. Free some device storage, then export a backup from the teacher dashboard.');
  }
}

function profile() {
  return state.profiles[activeName];
}

function button(label, action, style = '') {
  const node = document.createElement('button');
  node.textContent = label;
  node.className = style;
  node.onclick = action;
  return node;
}

function screen(markup, parent = home, playing = false) {
  if (dispose) dispose();
  dispose = null;
  document.activeElement?.blur();
  app.classList.toggle('playing', playing);
  app.innerHTML = (parent ? '<nav id="nav"></nav>' : '') + markup;
  window.scrollTo(0, 0);
  if (parent) get('nav').append(button('‹ Back', parent, 'quiet'));
}

function seedNow() {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

function randomFrom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function shuffle(values, random = Math.random) {
  const copy = values.slice();
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function tone(kind) {
  if (muted) return;
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
    const patterns = { start: [392, 587, 784], correct: [660, 880], wrong: [220, 147], fire: [260], hit: [95], win: [523, 659, 784, 1047] };
    patterns[kind].forEach((frequency, index) => {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + index * .073;
      oscillator.type = kind === 'fire' || kind === 'hit' ? 'triangle' : 'square';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(.06, start);
      gain.gain.exponentialRampToValueAtTime(.001, start + .10);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + .10);
    });
  } catch (error) {
    console.debug('Audio unavailable', error);
  }
}

function home() {
  if (!state) {
    screen('<section class="card"><h1>Progress could not be read</h1><p>The saved data is still on this device. You can restore a Vocabulary Ninja backup.</p><div id="actions" class="row"></div></section>', null);
    get('actions').append(button('Restore backup', importBackup));
    return;
  }
  screen(`<section class="card hero"><h1>Vocabulary Ninja</h1>
    <p>Word Up 400 · 800 · 1200</p><p>${units.length} units · ${units.reduce((n,u) => n + u.words.length,0)} vocabulary entries</p><div id="adventure" class="row"></div><div id="courseActions" class="row"></div></section>
    <div class="grid"><section class="card"><h2>Arcade</h2><p>Practice solo or run a class competition on this tablet.</p><div id="arcades" class="row"></div></section>
    <section class="card"><h2>Teacher dashboard</h2><p>Review student progress, mistakes, and class results.</p><div id="teachers"></div></section></div>`, null);
  get('adventure').append(button('Student adventure', () => chooseProfile(adventure), 'primary'));
  get('courseActions').append(button(pointsEnabled ? 'Points / XP: ON' : 'Points / XP: OFF', togglePoints),
    button(coursePack ? 'Word Up 800 / 1200 imported' : 'Import Word Up 800 / 1200', importCoursePack));
  if (!coursePack) get('courseActions').append(document.createTextNode('Choose the Word Up course pack JSON file to activate both new books.'));
  get('arcades').append(button('Individual practice', () => chooseProfile(practiceMenu)),
    button('Class competition', classMenu));
  get('teachers').append(button('Open dashboard', dashboard));
}

function chooseProfile(next) {
  screen(`<h1>Choose a student</h1><div id="profiles" class="row"></div>
    <form id="add" class="card"><label for="newName">Student name
    <input id="newName" maxlength="60" autocomplete="off" required></label>
    <button class="primary">Open student profile</button></form>`);
  function select(name) {
    activeName = name;
    if (!profile()) {
      state.profiles[name] = freshProfile(name);
      save();
    }
    next();
  }
  for (const student of allProfiles()) {
    get('profiles').append(button(student.name, () => select(student.name)));
  }
  get('add').onsubmit = event => {
    event.preventDefault();
    const name = get('newName').value.trim();
    if (name) select(name);
    else get('newName').focus();
  };
}

function badges(student) {
  const finished = completeUnits(student);
  const badges = [];
  if (totalProgress(student)) badges.push('First stripe');
  if (finished) badges.push('Unit champion');
  if (attempts(student).some(item => item.total >= 10 && item.correct === item.total && item.kind === 'lesson')) badges.push('Flawless round');
  if (student.xp >= 1000) badges.push('1,000 XP');
  if (finished >= units.length) badges.push('Word Up Master');
  if (attempts(student).some(item => item.kind === 'arcade' && item.correct === item.total)) badges.push('Arcade ace');
  return badges;
}

function adventure() {
  const student = profile();
  const offset = offsetOf(selectedBook);
  const next = bookProgress(student, selectedBook);
  const size = bookSize(selectedBook);
  const current = offset + Math.min(size - 1, Math.floor(next / stages.length));
  screen(`<h1>${escapeText(student.name)}’s adventure</h1>
    <p><strong class="mint">${student.xp} XP</strong> · ${Math.floor(next / stages.length)} of ${size} units complete</p>
    <div class="card row"><label>Book / level <select id="book">${availableBooks().map(book => '<option value="' + book + '"' + (book === selectedBook ? ' selected' : '') + '>Word Up ' + book + '</option>').join('')}</select></label>
    <label>Words per task <select id="lessonLength">${countOptions(lessonLength)}</select></label><p>Points / XP: ${pointsEnabled ? 'ON' : 'OFF'}</p></div>
    <p>Score at least 80% on each stage to unlock the next stage and unit.</p>
    <p>${badges(student).map(escapeText).join(' · ')}</p><div id="actions" class="row"></div>
    <div id="map"></div>`);
  get('actions').append(button('Review mistakes', () => review(student)), button('Arcade practice', practiceMenu));
  get('book').onchange = () => { selectedBook = get('book').value; adventure(); };
  get('lessonLength').onchange = () => { lessonLength = safeCount(get('lessonLength').value,20); };
  units.forEach((unit, index) => {
    if (bookOf(index) !== selectedBook) return;
    const details = document.createElement('details');
    const first = (index - offset) * stages.length;
    details.open = index === current;
    const status = next >= first + stages.length ? ' · Complete' :
      next < first ? ' · Locked' : '';
    details.innerHTML = `<summary>${escapeText(unitLabel(index) + status)}</summary><div class="row"></div>`;
    stages.forEach((title, stage) => {
      const position = first + stage;
      const label = (stage + 1) + '. ' + title + (position < next ? ' ✓' : '');
      const action = button(label, () => startLesson(index, stage), position === next ? 'primary' : '');
      action.disabled = position > next;
      details.lastElementChild.append(action);
    });
    if (unit.sentences) details.lastElementChild.append(button('Sentence practice', () => startLesson(index, 5)));
    get('map').append(details);
  });
}

function spellingTraps(word) {
  const traps = new Set();
  for (let index = 0; index < word.length - 1; index++) {
    if (word[index] !== ' ' && word[index + 1] !== ' ') {
      traps.add(word.slice(0, index) + word[index + 1] + word[index] + word.slice(index + 2));
    }
  }
  traps.add(word + 'e');
  traps.add(word[0] + word);
  traps.add(word.slice(0, -1).trim());
  traps.add(word + word[word.length - 1]);
  return [...traps].filter(value => value && value !== word);
}

function lessonQuestion(entry, bank, stage) {
  const [word, korean, definition, part] = entry;
  const fields = [0, 0, 1, 2, 0];
  const field = fields[stage];
  const prompt = [korean, korean, word, word, definition][stage];
  const correct = entry[field];
  const traps = stage === 1 ? spellingTraps(word) :
    [...new Set(bank.map(option => option[field]))].filter(option => option !== correct);
  return { prompt, correct, part, options: shuffle([correct, ...shuffle(traps).slice(0, 3)]) };
}

function startLesson(unit, stage, practiceWords) {
  const student = profile();
  const book = bookOf(unit);
  const sentence = stage === 5;
  const step = (unit - offsetOf(book)) * stages.length + stage;
  if (!sentence && !practiceWords && step > bookProgress(student, book)) return;
  const earnsPoints = pointsEnabled;
  const pool = practiceWords || (sentence ? units[unit].sentences : units[unit].words);
  const entries = shuffle(pool || []).slice(0, lessonLength);
  if (!entries.length) return;
  const title = sentence ? 'Sentence practice' : practiceWords ? 'Mistake review' : stages[stage];
  const parent = practiceWords ? () => review(student) : adventure;
  const wrong = [];
  let position = 0;
  let correct = 0;
  draw();

  function draw() {
    const entry = entries[position];
    const question = sentence ? {
      prompt: entry.en, part: entry.ko, correct: entry.word,
      options: shuffle([entry.word, ...shuffle([...new Set(units[unit].sentences.map(q => q.word))].filter(w => w !== entry.word)).slice(0,3)])
    } : lessonQuestion(entry, units[unit].words, stage);
    screen(`<section class="card question"><p>${escapeText(unitLabel(unit))} · ${escapeText(title)}</p>
      <progress value="${position}" max="${entries.length}"></progress><p>Word ${position + 1} of ${entries.length}</p>
      <h1>${escapeText(question.prompt)}</h1><p>${escapeText(question.part)}${stage === 4 ? ' · ' + escapeText(entry[1]) : ''}</p>
      <div id="answers"></div><p id="feedback" class="feedback" aria-live="polite"></p>
      <div id="continue" class="row"></div></section>`, parent);
    let answered = false;
    if (stage === 4) {
      get('answers').innerHTML = '<form id="typing" class="row"><label for="typed">English word <input id="typed" required autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"></label><button class="primary">Check spelling</button></form>';
      const form = get('typing');
      form.onsubmit = event => {
        event.preventDefault();
        mark(get('typed').value);
      };
      get('answers').append(button('I don’t know', () => mark(''), 'quiet'));
    } else {
      get('answers').className = 'grid';
      question.options.forEach(value => get('answers').append(button(value, () => mark(value), 'answer')));
    }
    function mark(value) {
      if (answered) return;
      answered = true;
      const ok = normalize(value) === normalize(question.correct);
      if (ok) correct++;
      else wrong.push(sentence ? entry.word : entry[0]);
      tone(ok ? 'correct' : 'wrong');
      for (const control of get('answers').querySelectorAll('button,input')) control.disabled = true;
      get('feedback').textContent = ok ? (earnsPoints ? 'Correct! +10 XP' : 'Correct!') : 'Correct answer: ' + question.correct;
      get('feedback').className = 'feedback ' + (ok ? 'mint' : 'bad');
      const last = position + 1 === entries.length;
      get('continue').append(button(last ? 'See results' : 'Next word', () => {
        position++;
        if (last) finish();
        else draw();
      }, 'primary'));
    }
  }

  function finish() {
    const passes = accepted(correct, entries.length);
    const advance = !sentence && !practiceWords && passes && step === bookProgress(student, book);
    const earned = earnsPoints ? correct * 10 : 0;
    student.xp += earned;
    student.history.push({
      unit, title, correct, total: entries.length, wrong,
      kind: sentence ? 'sentence' : practiceWords ? 'review' : 'lesson', date: Date.now(), xp: earned
    });
    if (advance) advanceBook(student, book);
    save();
    tone(passes ? 'win' : 'wrong');
    screen(`<section class="card"><h1>${correct} / ${entries.length}</h1>
      <p>${passes ? 'Passed' : 'Below 80%'}${earnsPoints ? ' · +' + earned + ' XP' : ' · Points off'}</p>
      <p>${advance ? ((stage === stages.length - 1) ? 'Unit complete.' : 'Next stage unlocked.') : ''}</p>
      <p>${wrong.length ? 'Review: ' + wrong.map(escapeText).join(', ') : 'Every word correct!'}</p>
      <div id="actions" class="row"></div></section>`, parent);
    get('actions').append(button('Try again', () => startLesson(unit, stage, practiceWords)),
      button(practiceWords ? 'Review list' : 'Adventure map', parent, 'primary'));
  }
}

function mistakes(student) {
  const byUnit = new Map();
  for (const item of student.history) {
    if (!units[item.unit] || item.unit == null) continue;
    if (!byUnit.has(item.unit)) byUnit.set(item.unit, new Map());
    const words = byUnit.get(item.unit);
    for (const word of item.wrong) words.set(word, (words.get(word) || 0) + 1);
  }
  return [...byUnit].filter(([, words]) => words.size).sort(([a], [b]) => a - b);
}

function review(student) {
  screen('<h1>Review mistakes</h1><div id="review"></div>', adventure);
  renderMistakes(get('review'), student, true);
}

function renderMistakes(container, student, interactive) {
  const groups = mistakes(student);
  if (!groups.length) container.innerHTML = '<p>No mistakes recorded.</p>';
  for (const [unit, words] of groups) {
    const card = document.createElement('section');
    const entries = units[unit].words.filter(entry => words.has(entry[0]));
    card.className = 'card';
    card.innerHTML = `<h3>${escapeText(unitLabel(unit))}</h3><ul>${[...words].map(([word, times]) => {
      const entry = entries.find(value => value[0] === word);
      return `<li><strong>${escapeText(word)}</strong>${entry ? ' · ' + escapeText(entry[1]) + ' · ' + escapeText(entry[2]) : ''} · missed ${times}</li>`;
    }).join('')}</ul>`;
    if (interactive && entries.length) card.append(button('Practice these words', () => startLesson(unit, 0, entries)));
    if (interactive && units[unit].sentences && units[unit].sentences.some(q => words.has(q.word))) card.append(button('Practice sentences', () => startLesson(unit, 5, units[unit].sentences.filter(q => words.has(q.word)))));
    container.append(card);
  }
}

function unitOptions(maximum = units.length - 1) {
  return availableBooks().map(book => '<optgroup label="Word Up ' + book + '">' +
    units.slice(0, maximum + 1).map((_, i) => bookOf(i) === book ?
      '<option value="' + i + '">' + escapeText('Unit ' + (i - offsetOf(book) + 1) + ' · ' + units[i].title) + '</option>' : '').join('') + '</optgroup>').join('');
}

function gameOptions() {
  return arcadeGames.map((game, index) => `<option value="${index}">${escapeText(game.name)}</option>`).join('');
}

function practiceMenu() {
  screen(`<h1>Individual practice</h1><p>${escapeText(profile().name)} · ${profile().xp} XP</p>
    <form id="settings" class="card"><label>Vocabulary unit <select id="unit">${unitOptions()}</select></label>
    <label>Arcade game <select id="game">${gameOptions()}</select></label>
    <label>Words per task <select id="roundCount">${countOptions(10)}</select></label>
    <button class="primary">Continue</button></form>`, adventure);
  get('settings').onsubmit = event => {
    event.preventDefault();
    practiceReady(Number(get('unit').value), Number(get('game').value), safeCount(get('roundCount').value));
  };
}

function practiceReady(unit, game, count = 10) {
  const earnsPoints = pointsEnabled;
  screen(`<section class="card"><h1>${escapeText(arcadeGames[game].name)}</h1>
    <p>${escapeText(unitLabel(unit))}</p><p>${escapeText(arcadeGames[game].instructions)}</p>
    <p>${count} rounds. Correct answers earn 100 game points, plus a speed bonus. Each arcade hit costs 10 game points. Student XP: ${earnsPoints ? 'on' : 'off'}.</p>
    <div id="actions"></div></section>`, practiceMenu);
  get('actions').append(button('Start practice', () =>
    playArcade(unit, game, seedNow(), practiceMenu, result => {
      recordArcade(profile(), unit, game, result, earnsPoints);
      save();
      arcadeResult(result, () => practiceReady(unit, game, count), 'Play again', practiceMenu);
    }, count), 'primary'));
}

function recordArcade(student, unit, game, result, earnsPoints = pointsEnabled) {
  const earned = earnsPoints ? result.correct * 10 : 0;
  student.xp += earned;
  student.history.push({
    unit, title: arcadeGames[game].name, correct: result.correct, total: result.total,
    points: result.points, xp: earned, wrong: result.wrong, kind: 'arcade', date: Date.now()
  });
}

function classMenu() {
  screen(`<h1>Class competition</h1><p>Students take turns on this device. Everyone gets the same words, game layout and timing.</p>
    <div id="resume" class="row"></div><form id="classForm" class="card">
    <label>Vocabulary unit <select id="unit">${unitOptions()}</select></label>
    <label>Arcade game <select id="game">${gameOptions()}</select></label>
    <label>Words per task <select id="roundCount">${countOptions(10)}</select></label>
    <fieldset><legend>Choose at least two students</legend><div id="roster"></div></fieldset>
    <div class="row"><button class="primary">Set up competition</button></div>
    <p id="classError" class="bad" role="alert"></p></form><div id="register" class="row"></div>`);
  if (competition) get('resume').append(button('Resume competition', classTurn, 'primary'));
  get('register').append(button('Add a student', () => chooseProfile(classMenu)));
  allProfiles().forEach(student => {
    const label = document.createElement('label');
    label.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = student.name;
    label.append(box, document.createTextNode(student.name));
    get('roster').append(label);
  });
  get('classForm').onsubmit = event => {
    event.preventDefault();
    const names = [...get('roster').querySelectorAll(':checked')].map(box => box.value);
    if (names.length < 2) {
      get('classError').textContent = 'Choose at least two student profiles.';
      return;
    }
    if (competition && !confirm('Replace the current competition? Completed student attempts stay saved.')) return;
    competition = { unit: Number(get('unit').value), game: Number(get('game').value),
      names, count: safeCount(get('roundCount').value), earnsPoints: pointsEnabled, seed: seedNow(), results: [], date: Date.now() };
    state.competition = competition;
    save();
    classTurn();
  };
}

function classTurn() {
  const meet = competition;
  if (!meet) return classMenu();
  const name = meet.names[meet.results.length];
  screen(`<section class="card"><h1>${escapeText(name)}’s turn</h1>
    <p>Player ${meet.results.length + 1} of ${meet.names.length} · ${escapeText(unitLabel(meet.unit))}</p>
    <h2>${escapeText(arcadeGames[meet.game].name)}</h2>
    <p>${escapeText(arcadeGames[meet.game].instructions)}</p>
    <p>${safeCount(meet.count)} rounds. Highest game points wins. Faster total time breaks a tie.</p><div id="actions"></div></section>`, classMenu);
  get('actions').append(button('Start turn', () => playArcade(meet.unit, meet.game, meet.seed, classTurn, result => {
    const last = meet.results.length + 1 === meet.names.length;
    recordArcade(state.profiles[name], meet.unit, meet.game, result, meet.earnsPoints !== false);
    meet.results.push({ name, ...result });
    if (last) {
      state.competitions.push(meet);
      state.competition = competition = null;
    }
    save();
    arcadeResult(result, last ? () => rankings(meet, classMenu) : classTurn,
      last ? 'Class rankings' : 'Next student', classMenu);
  }, safeCount(meet.count)), 'primary'));
}

function playArcade(unit, game, seed, parent, done, count = 10) {
  const random = randomFrom(seed);
  const bank = units[unit].words;
  const questions = shuffle(bank, random).slice(0, safeCount(count)).map(entry => {
    const wrong = [...new Set(bank.map(word => word[0]))].filter(word => word !== entry[0]);
    const options = shuffle([entry[0], ...shuffle(wrong, random).slice(0, 3)], random);
    return { entry, options, answer: options.indexOf(entry[0]), seed: (random() * 4294967296) >>> 0 };
  });
  tone('start');
  screen(`<div class="arcade-layout"><section><h1>${escapeText(arcadeGames[game].name)}</h1>
    <p id="hud"></p><progress id="timer" max="1" value="1" aria-label="Round time"></progress>
    <h2 id="prompt"></h2><div id="choices" class="arcade-choices"></div>
    <p id="feedback" class="feedback" aria-live="polite"></p></section>
    <section class="arena"><canvas id="arena" width="720" height="432" aria-label="Arcade playing field"></canvas>
    <div id="controls" class="controls"></div></section></div>`, parent, true);
  dispose = runArcade(game, questions, {
    canvas: get('arena'), controls: get('controls'), hud: get('hud'), timer: get('timer'),
    prompt: get('prompt'), choices: get('choices'), feedback: get('feedback'), sound: tone
  }, result => {
    tone('win');
    done(result);
  });
}

function arcadeResult(result, next, label, parent) {
  screen(`<section class="card"><h1>${result.points} points</h1>
    <p>${result.correct} of ${result.total} words · ${result.hits} arcade hits · ${(result.ms / 1000).toFixed(1)} seconds</p>
    <p>${result.wrong.length ? 'Review: ' + result.wrong.map(escapeText).join(', ') : 'Every word correct!'}</p>
    <div id="actions"></div></section>`, parent);
  get('actions').append(button(label, next, 'primary'));
}

function rankings(meet, parent) {
  const ordered = meet.results.slice().sort((a, b) => b.points - a.points || a.ms - b.ms);
  screen(`<section class="card"><h1>Class rankings</h1>
    <p>${escapeText(unitLabel(meet.unit))} · ${escapeText(arcadeGames[meet.game].name)}</p>
    <ol>${ordered.map(result => `<li><strong>${escapeText(result.name)}</strong> · ${result.points} points ·
      ${result.correct}/${result.total} correct · ${(result.ms / 1000).toFixed(1)} s</li>`).join('')}</ol></section>`, parent);
}

function dashboard() {
  screen(`<h1>Teacher dashboard</h1><div id="actions" class="row"></div>
    <p>Student records and class results on this device.</p><div id="students"></div>
    <h2>Class competitions</h2><div id="competitions" class="row"></div>`);
  get('actions').append(button('Export backup', exportBackup), button('Restore backup', importBackup));
  if (!allProfiles().length) get('students').innerHTML = '<p>No student profiles yet.</p>';
  for (const student of allProfiles()) {
    const details = document.createElement('details');
    const progress = completeUnits(student);
    const lessonPasses = student.history.filter(item => item.total && item.kind === 'lesson' &&
      accepted(item.correct, item.total)).length;
    details.innerHTML = `<summary>${escapeText(student.name)} · ${progress}/${units.length} units · ${student.xp} XP</summary>
      <p>${totalProgress(student)}/${units.length * stages.length} stages · ${lessonPasses} passing lesson attempts · ${student.history.length} activity records</p>
      <p>Achievements: ${escapeText(badges(student).join(' · ') || 'None yet')}</p><h3>Mistakes by unit</h3>
      <div class="mistakes"></div><h3>Activity history</h3>
      <ul>${student.history.slice().reverse().map(item =>
        `<li>${units[item.unit] ? escapeText(unitLabel(item.unit)) + ' · ' : ''}${escapeText(item.title)}
          · ${Number(item.correct)}/${Number(item.total)}${item.points == null ? '' : ' · ' + Number(item.points) + ' points'}${item.penalties == null ? '' : ' · ' + Number(item.penalties) + ' mistakes'}</li>`).join('')}</ul>`;
    renderMistakes(details.querySelector('.mistakes'), student, false);
    get('students').append(details);
  }
  if (!state.competitions.length) get('competitions').textContent = 'No completed competitions yet.';
  for (const meet of state.competitions.slice().reverse()) {
    get('competitions').append(button(unitLabel(meet.unit) + ' · ' + arcadeGames[meet.game].name +
      ' · ' + new Date(meet.date).toLocaleDateString(), () => rankings(meet, dashboard)));
  }
}

function exportBackup() {
  if (window.NinjaFiles) window.NinjaFiles.exportProgress(JSON.stringify({...state, coursePack}));
}

function importBackup() {
  importMode = 'backup';
  if (window.NinjaFiles && confirm('Restore a backup? It replaces the student progress and class results on this device.')) {
    window.NinjaFiles.importProgress();
  }
}

window.receiveProgressBackup = raw => {
  try {
    const snapshot = JSON.parse(raw);
    if (snapshot && snapshot.kind === 'vocabulary-ninja-course-pack') {
      const previousPack = coursePack;
      applyCoursePack(snapshot);
      try { localStorage.setItem(coursePackKey, JSON.stringify(snapshot)); }
      catch (error) {
        if (previousPack) applyCoursePack(previousPack);
        else { units.splice(baseUnitCount); coursePack = null; selectedBook = '400'; }
        throw error;
      }
      importMode = 'backup';
      home();
      alert('Word Up 800 and 1200 are ready. Existing student records are unchanged.');
      return;
    }
    if (importMode === 'courses') throw Error('Select a course pack JSON file');
    const previousPack = coursePack;
    let restored;
    try {
      if (snapshot && snapshot.coursePack) applyCoursePack(snapshot.coursePack);
      restored = snapshot?.version === 1 ? restoreState(snapshot) :
        { version: 1, profiles: loadLegacyProfiles(snapshot.vn2, snapshot.records),
          competitions: [], competition: null };
      if (snapshot?.version !== 1 && !snapshot?.vn2 && !snapshot?.records) throw new Error('Unrecognized backup');
      if (snapshot.coursePack) localStorage.setItem(coursePackKey, JSON.stringify(snapshot.coursePack));
    } catch (error) {
      if (previousPack) applyCoursePack(previousPack);
      else { units.splice(baseUnitCount); coursePack = null; selectedBook = '400'; }
      throw error;
    }
    delete restored.coursePack;
    localStorage.setItem(storageKey, JSON.stringify(restored));
    state = restored;
    competition = state.competition;
    dashboard();
  } catch (error) {
    console.error(error);
    alert('The selected file could not be imported. Existing student progress is unchanged.');
  }
};

get('brand').onclick = home;
function renderSound() {
  get('sound').textContent = muted ? 'Sound off' : 'Sound on';
  get('sound').setAttribute('aria-pressed', String(!muted));
}
renderSound();
get('sound').onclick = () => {
  muted = !muted;
  localStorage.setItem('vn-sound', muted ? 'off' : 'on');
  renderSound();
  if (!muted) tone('correct');
};
get('introPlay').onclick = () => {
  get('intro').hidden = true;
  tone('start');
};
home();
