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
const books = ['400', '800', '1200'].map(level => {
  const start = units.findIndex(unit => (unit.book || '400') === level);
  const length = units.filter(unit => (unit.book || '400') === level).length;
  return { level, start, length };
}).filter(book => book.length);
const bookOf = index => books.find(book => index >= book.start && index < book.start + book.length);
const unitLabel = index => {
  const book = bookOf(index);
  return 'Word Up ' + book.level + ' · Unit ' + (index - book.start + 1) + ' · ' + units[index].title;
};
const progressIn = (student, book) => book.level === '400' ? student.next : (student.bookProgress?.[book.level] ?? 0);
const totalProgress = student => books.reduce((sum, book) => sum + progressIn(student, book), 0);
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
        !Number.isInteger(profile.next) || profile.next < 0 || profile.next > books[0].length * stages.length ||
        books.slice(1).some(book => {
          const progress = progressIn(profile, book);
          return !Number.isInteger(progress) || progress < 0 || progress > book.length * stages.length;
        }) ||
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
  document.body.classList.toggle('arcade-active', playing);
  app.innerHTML = (parent ? '<nav id="nav"></nav>' : '') + markup;
  window.scrollTo(0, 0);
  if (parent) get('nav').append(button('‹ 뒤로', parent, 'quiet'));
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
    const patterns = {
      start: ['triangle', 392, 587, 784], correct: ['sine', 660, 880],
      wrong: ['triangle', 240, 151], hit: ['sawtooth', 110, 58],
      win: ['triangle', 523, 659, 784, 1047],
      laser: ['sawtooth', 1380], pop: ['sine', 980], block: ['square', 210]
    };
    const [wave, ...notes] = patterns[kind];
    notes.forEach((frequency, index) => {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + index * .073;
      const sweep = { laser: .16, pop: .26, hit: .57, block: .72 }[kind] || 1;
      const duration = kind === 'pop' ? .07 : .14;
      oscillator.type = wave;
      oscillator.frequency.setValueAtTime(frequency, start);
      oscillator.frequency.exponentialRampToValueAtTime(frequency * sweep, start + duration);
      gain.gain.setValueAtTime(.001, start);
      gain.gain.exponentialRampToValueAtTime(wave === 'sine' ? .11 : .045, start + .008);
      gain.gain.exponentialRampToValueAtTime(.001, start + duration);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(start);
      oscillator.stop(start + duration);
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
    <p>Word Up 400, 800 &amp; 1200 · 48 units · 960 entries</p><div id="adventure" class="row"></div></section>
    <div class="grid"><section class="card"><h2>아케이드</h2><p>혼자 연습하거나 친구들과 점수를 겨뤄 보세요.</p><div id="arcades" class="row"></div></section>
    <section class="card"><h2>Teacher dashboard</h2><p>Review student progress, mistakes, and class results.</p><div id="teachers"></div></section></div>`, null);
  get('adventure').append(button('Student adventure', () => chooseProfile(adventure), 'primary'));
  get('arcades').append(button('아케이드 연습 →', () => chooseProfile(practiceMenu, true), 'arcade-launch'),
    button('Class competition', classMenu));
  get('teachers').append(button('Open dashboard', dashboard));
}

function chooseProfile(next, korean = false) {
  screen(`<h1>${korean ? '학생 선택' : 'Choose a student'}</h1><div id="profiles" class="row"></div>
    <form id="add" class="card"><label for="newName">${korean ? '학생 이름' : 'Student name'}
    <input id="newName" maxlength="60" autocomplete="off" required></label>
    <button class="primary">${korean ? '선택' : 'Open student profile'}</button></form>`);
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
  const badges = [];
  if (totalProgress(student)) badges.push('First stripe');
  if (books.some(book => progressIn(student, book) >= stages.length)) badges.push('Unit champion');
  if (attempts(student).some(item => item.total >= 10 && item.correct === item.total && item.kind === 'lesson')) badges.push('Flawless round');
  if (student.xp >= 1000) badges.push('1,000 XP');
  if (student.next >= books[0].length * stages.length) badges.push('Word Up Master');
  if (attempts(student).some(item => item.kind === 'arcade' && item.correct === item.total)) badges.push('Arcade ace');
  return badges;
}

function adventure(book = books[0]) {
  const student = profile();
  const progress = progressIn(student, book);
  const current = Math.min(book.length - 1, Math.floor(progress / stages.length));
  screen(`<h1>${escapeText(student.name)}’s adventure</h1>
    <p><strong class="mint">${student.xp} XP</strong> · ${Math.floor(progress / stages.length)} of ${book.length} units complete</p>
    <p>Score at least 80% on each stage to unlock the next stage and unit.</p>
    <p>${badges(student).map(escapeText).join(' · ')}</p><div id="actions" class="row"></div>
    <div id="bookTabs" class="row"></div><div id="map"></div>`);
  get('actions').append(button('Review mistakes', () => review(student)), button('Arcade practice', practiceMenu));
  for (const option of books) {
    const tab = button('Word Up ' + option.level, () => adventure(option), option === book ? 'primary' : '');
    tab.setAttribute('aria-pressed', String(option === book));
    get('bookTabs').append(tab);
  }
  units.slice(book.start, book.start + book.length).forEach((unit, localIndex) => {
    const index = book.start + localIndex;
    const details = document.createElement('details');
    const first = localIndex * stages.length;
    details.open = localIndex === current;
    const status = progress >= first + stages.length ? ' · Complete' :
      progress < first ? ' · Locked' : '';
    details.innerHTML = `<summary>${escapeText(unitLabel(index) + status)}</summary><div class="row"></div>`;
    stages.forEach((title, stage) => {
      const position = first + stage;
      const label = (stage + 1) + '. ' + title + (position < progress ? ' ✓' : '');
      const action = button(label, () => startLesson(index, stage), position === progress ? 'primary' : '');
      action.disabled = position > progress;
      details.lastElementChild.append(action);
    });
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
  const clue = stage <= 1 && bank.some(other => other[0] !== word && other[1] === korean)
    ? definition : '';
  return { prompt, correct, part, clue, options: shuffle([correct, ...shuffle(traps).slice(0, 3)]) };
}

function startLesson(unit, stage, practiceWords) {
  const student = profile();
  const book = bookOf(unit);
  const stagePosition = (unit - book.start) * stages.length + stage;
  if (!practiceWords && stagePosition > progressIn(student, book)) return;
  const entries = shuffle(practiceWords || units[unit].words);
  if (!entries.length) return;
  const title = practiceWords ? 'Mistake review' : stages[stage];
  const parent = practiceWords ? () => review(student) : () => adventure(book);
  const wrong = [];
  let position = 0;
  let correct = 0;
  draw();

  function draw() {
    const entry = entries[position];
    const question = lessonQuestion(entry, units[unit].words, stage);
    screen(`<section class="card question"><p>${escapeText(unitLabel(unit))} · ${escapeText(title)}</p>
      <progress value="${position}" max="${entries.length}"></progress><p>Word ${position + 1} of ${entries.length}</p>
      <h1>${escapeText(question.prompt)}</h1><p>${escapeText(question.part)}${question.clue ? ' · ' + escapeText(question.clue) : ''}${stage === 4 ? ' · ' + escapeText(entry[1]) : ''}</p>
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
      get('answers').className = 'lesson-options';
      question.options.forEach(value => get('answers').append(button(value, () => mark(value), 'answer')));
    }
    function mark(value) {
      if (answered) return;
      answered = true;
      const ok = normalize(value) === normalize(question.correct);
      if (ok) correct++;
      else wrong.push(entry[0]);
      tone(ok ? 'correct' : 'wrong');
      for (const control of get('answers').querySelectorAll('button,input')) {
        control.disabled = true;
        if (normalize(control.textContent) === normalize(question.correct)) control.classList.add('answer-correct');
        else if (value && normalize(control.textContent) === normalize(value)) control.classList.add('answer-incorrect');
      }
      get('feedback').textContent = ok ? 'Correct!' : 'Correct answer: ' + question.correct;
      get('feedback').className = 'feedback ' + (ok ? 'mint' : 'bad');
      const last = position + 1 === entries.length;
      const advance = () => {
        position++;
        if (last) finish();
        else draw();
      };
      if (ok) {
        const timer = setTimeout(advance, 500);
        dispose = () => clearTimeout(timer);
      } else {
        get('continue').append(button(last ? 'See results' : 'Next word', advance, 'primary'));
      }
    }
  }

  function finish() {
    const passes = accepted(correct, entries.length);
    const advance = !practiceWords && passes && stagePosition === progressIn(student, book);
    const earned = correct * 10;
    student.xp += earned;
    student.history.push({
      unit, title, correct, total: entries.length, wrong,
      kind: practiceWords ? 'review' : 'lesson', date: Date.now()
    });
    if (advance) {
      if (book.level === '400') student.next++;
      else {
        student.bookProgress = { ...student.bookProgress,
          [book.level]: progressIn(student, book) + 1 };
      }
    }
    save();
    tone(passes ? 'win' : 'wrong');
    screen(`<section class="card"><h1>${correct} / ${entries.length}</h1>
      <p>${passes ? 'Passed' : 'Below 80%'} · +${earned} XP</p>
      <p>${advance ? ((stage === stages.length - 1) ? 'Unit complete.' : 'Next stage unlocked.') : ''}</p>
      <p>${wrong.length ? '복습 · ' + wrong.map(escapeText).join(', ') : '모든 단어를 맞혔어요!'}</p>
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
  screen('<h1>Review mistakes</h1><div id="review"></div>', () => adventure());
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
    container.append(card);
  }
}

function choiceButtons(container, value, labels, create, offset = 0) {
  labels.forEach((label, index) => {
    const item = create(label, index, () => {
      value.value = index + offset;
      for (const choice of container.children) choice.setAttribute('aria-pressed', String(choice === item));
    });
    item.type = 'button';
    item.setAttribute('aria-pressed', String(index + offset === Number(value.value)));
    container.append(item);
  });
}

function arcadePicker(unit = 0, game = 0) {
  return `<fieldset class="arcade-picker"><legend>단원 선택</legend>
    <input type="hidden" id="unit" value="${unit}"><div id="arcadeBooks" class="row"></div><div id="unitButtons" class="unit-buttons"></div></fieldset>
    <fieldset class="arcade-picker"><legend>게임 선택</legend>
    <input type="hidden" id="game" value="${game}"><div id="gameButtons" class="game-buttons"></div></fieldset>`;
}

function setupArcadePicker() {
  const selection = get('unit');
  const drawUnits = book => {
    get('unitButtons').textContent = '';
    get('arcadeBooks').textContent = '';
    for (const option of books) {
      const tab = button('Word Up ' + option.level, () => {
        selection.value = option.start;
        drawUnits(option);
      }, option === book ? 'primary' : '');
      tab.type = 'button';
      tab.setAttribute('aria-pressed', String(option === book));
      get('arcadeBooks').append(tab);
    }
    choiceButtons(get('unitButtons'), selection, Array.from({ length: book.length }, (_, i) => (i + 1) + '단원'),
      (label, index, choose) => button(label, choose), book.start);
  };
  drawUnits(bookOf(Number(selection.value)));
  choiceButtons(get('gameButtons'), get('game'), arcadeGames, (game, index, choose) => {
    const item = button('', choose, 'game-button');
    const preview = document.createElement('canvas');
    preview.width = 720;
    preview.height = 432;
    preview.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.textContent = game.name;
    const mark = document.createElement('span');
    mark.className = 'game-mark game-mark-' + index;
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = ['✦', '●', '↱', 'Aa', '⇧', '⚡'][index];
    const wordmark = document.createElement('div');
    wordmark.className = 'game-wordmark';
    wordmark.append(mark, title);
    item.append(wordmark, preview);
    arcadePreview(preview, index);
    return item;
  });
}

function practiceMenu(unit = 0, game = 0) {
  screen(`<h1>아케이드 연습</h1><p>${escapeText(profile().name)} · ${profile().xp} XP</p>
    <form id="settings" class="practice-menu">${arcadePicker(unit, game)}
    <button class="primary">게임 방법 보기</button></form>`, home);
  setupArcadePicker();
  get('settings').onsubmit = event => {
    event.preventDefault();
    practiceReady(Number(get('unit').value), Number(get('game').value));
  };
}

function practiceReady(unit, game) {
  const back = () => practiceMenu(unit, game);
  screen(`<section class="card arcade-ready"><h1>${escapeText(arcadeGames[game].name)}</h1>
    <p>${escapeText(unitLabel(unit))}</p><canvas id="readyPreview" width="720" height="432" aria-hidden="true"></canvas>
    <h2>게임 방법</h2><p>${escapeText(arcadeGames[game].instructions)}</p>
    <p>10라운드. 정답은 100점이며 빨리 맞히면 보너스 점수를 받아요. 피격 시 10점이 줄어요.</p>
    <div id="actions"></div></section>`, back);
  arcadePreview(get('readyPreview'), game);
  get('actions').append(button('연습 시작', () =>
    playArcade(unit, game, seedNow(), back, result => {
      recordArcade(profile(), unit, game, result);
      save();
      arcadeResult(result, () => practiceReady(unit, game), '다시 하기', back);
    }), 'primary'));
}

function recordArcade(student, unit, game, result) {
  student.xp += result.correct * 10;
  student.history.push({
    unit, title: arcadeGames[game].name, correct: result.correct, total: result.total,
    points: result.points, wrong: result.wrong, kind: 'arcade', date: Date.now()
  });
}

function classMenu() {
  screen(`<h1>Class competition</h1><p>Students take turns on this device. Everyone gets the same words, game layout and timing.</p>
    <div id="resume" class="row"></div><form id="classForm" class="card">
    ${arcadePicker()}
    <fieldset><legend>Choose at least two students</legend><div id="roster"></div></fieldset>
    <div class="row"><button class="primary">Set up competition</button></div>
    <p id="classError" class="bad" role="alert"></p></form><div id="register" class="row"></div>`);
  setupArcadePicker();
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
      names, seed: seedNow(), results: [], date: Date.now() };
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
    <p>10 rounds. Highest points wins. Faster total time breaks a tie.</p><div id="actions"></div></section>`, classMenu);
  get('actions').append(button('Start turn', () => playArcade(meet.unit, meet.game, meet.seed, classTurn, result => {
    const last = meet.results.length + 1 === meet.names.length;
    recordArcade(state.profiles[name], meet.unit, meet.game, result);
    meet.results.push({ name, ...result });
    if (last) {
      state.competitions.push(meet);
      state.competition = competition = null;
    }
    save();
    arcadeResult(result, last ? () => rankings(meet, classMenu) : classTurn,
      last ? 'Class rankings' : 'Next student', classMenu);
  }), 'primary'));
}

function playArcade(unit, game, seed, parent, done) {
  const random = randomFrom(seed);
  const bank = units[unit].words;
  const questions = shuffle(bank, random).slice(0, 10).map(entry => {
    const wrong = [...new Set(bank.filter(word => word[0] !== entry[0] && word[1] !== entry[1]).map(word => word[0]))];
    const options = shuffle([entry[0], ...shuffle(wrong, random).slice(0, 3)], random);
    return { entry, options, answer: options.indexOf(entry[0]), seed: (random() * 4294967296) >>> 0 };
  });
  tone('start');
  screen(`<div class="arcade-layout"><section><h1>${escapeText(arcadeGames[game].name)}</h1>
    <p id="hud"></p><progress id="timer" max="1" value="1" aria-label="남은 시간"></progress>
    ${game === 4 ? '<div id="speeds" class="speeds" aria-label="장애물 속도"><button value="1" aria-pressed="true">FAST</button><button value=".5" aria-pressed="false">SLOW</button></div>' : ''}
    <h2 id="prompt"></h2>
    <p id="feedback" class="feedback" aria-live="polite"></p></section>
    <section class="arena"><canvas id="arena" width="720" height="432" aria-label="게임 화면"></canvas>
    <div id="controls" class="controls"></div></section></div>`, parent, true);
  dispose = runArcade(game, questions, {
    canvas: get('arena'), controls: get('controls'), hud: get('hud'), timer: get('timer'),
    prompt: get('prompt'), speeds: get('speeds'), feedback: get('feedback'), sound: tone
  }, result => {
    tone('win');
    done(result);
  });
}

function arcadeResult(result, next, label, parent) {
  screen(`<section class="card"><h1>${result.points}점</h1>
    <p>${result.total}개 중 ${result.correct}개 정답 · 피격 ${result.hits}회 · ${(result.ms / 1000).toFixed(1)}초</p>
    <p>${result.wrong.length ? '복습 · ' + result.wrong.map(escapeText).join(', ') : '모든 단어를 맞혔어요!'}</p>
    <div id="actions"></div></section>`, parent);
  get('actions').append(button(label, next, 'primary'));
}

function rankings(meet, parent) {
  const ordered = meet.results.slice().sort((a, b) => b.points - a.points || a.ms - b.ms);
  screen(`<section class="card"><h1>Class rankings</h1>
    <p>${escapeText(unitLabel(meet.unit))} · ${escapeText(arcadeGames[meet.game].name)}</p>
    <ol>${ordered.map(result => `<li><strong>${escapeText(result.name)}</strong> · ${result.points}점 ·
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
    const progress = books.reduce((sum, book) => sum + Math.floor(progressIn(student, book) / stages.length), 0);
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
  if (window.NinjaFiles) window.NinjaFiles.exportProgress(JSON.stringify(state));
}

function importBackup() {
  if (window.NinjaFiles && confirm('Restore a backup? It replaces the student progress and class results on this device.')) {
    window.NinjaFiles.importProgress();
  }
}

window.receiveProgressBackup = raw => {
  try {
    const snapshot = JSON.parse(raw);
    const restored = snapshot?.version === 1 ? restoreState(snapshot) :
      { version: 1, profiles: loadLegacyProfiles(snapshot.vn2, snapshot.records),
        competitions: [], competition: null };
    if (snapshot?.version !== 1 && !snapshot?.vn2 && !snapshot?.records) throw new Error('Unrecognized backup');
    localStorage.setItem(storageKey, JSON.stringify(restored));
    state = restored;
    competition = state.competition;
    dashboard();
  } catch (error) {
    console.error(error);
    alert('The backup could not be restored. Existing progress is unchanged.');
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
  document.body.classList.remove('opening');
  get('brand').focus();
  tone('start');
};
home();
