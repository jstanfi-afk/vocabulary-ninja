'use strict';

const arcadeGames = [
  { name: '단어 침공', instructions: '좌우로 이동하고 발사 버튼으로 뜻에 맞는 단어가 적힌 우주선을 맞히세요. 적의 탄에 맞으면 3초가 줄어요.', build: invaders },
  { name: '버블 팝', instructions: '뜻에 맞는 영어 단어가 들어 있는 버블을 터치하세요. 키보드의 1–4 키도 쓸 수 있어요.', build: bubbles },
  { name: '단어 미로', instructions: '화살표로 닌자를 움직이세요. 경비병을 피해 뜻에 맞는 단어가 적힌 출구까지 가세요.', build: maze },
  { name: '철자 블록', instructions: '좌우 화살표로 빈칸에 들어갈 글자 위로 이동한 뒤 내려놓기 버튼을 누르세요. 키보드는 스페이스바로 내려놓아요.', build: blocks },
  { name: '닌자 건너기', instructions: '화살표로 차를 피해 길을 건너세요. 뜻에 맞는 단어가 적힌 블록으로 들어가세요.', build: crossing },
  { name: '닌자 보스전', instructions: '좌우로 움직여 보스의 탄을 피하세요. 보스가 길을 비우면 뒤에 있는 정답 단어에 발사하세요. 정답을 맞히면 라운드 승리예요!', build: boss }
];

const width = 720;
const height = 432;
const colors = ['#8ff3cb', '#ffdc88', '#8ddaff', '#ffa7cf'];
const movement = { Left: '←', Right: '→', Up: '↑', Down: '↓', Fire: '발사', Drop: '내려놓기' };
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
const distance = (x, y, otherX, otherY) => Math.hypot(x - otherX, y - otherY);
const wrap = (position, range) => ((position % range) + range) % range;
const lane = index => 105 + index * 170;
const nearest = x => clamp(Math.round((x - lane(0)) / 170), 0, 3);

function arcadePreview(canvas, game) {
  const paint = canvasPaint(canvas.getContext('2d'));
  const question = { entry: ['garden', '정원'], options: ['desk', 'door', 'garden', 'hall'], answer: 2 };
  const board = arcadeGames[game].build({
    question, random: randomFrom(172), down: () => false,
    answer() {}, hit() {}, sound() {}, paint
  });
  paint.box(0, 0, width, height, '#0b1026');
  board.update(.04, 1);
  board.draw(1);
}

function canvasPaint(context) {
  const paint = {
    box(x, y, w, h, color) {
      context.fillStyle = color;
      context.fillRect(x, y, w, h);
    },
    disk(x, y, radius, color) {
      context.beginPath();
      context.arc(x, y, radius, 0, 2 * Math.PI);
      context.fillStyle = color;
      context.fill();
    },
    text(text, x, y, size = 24, color = '#101322', maxWidth = width) {
      context.fillStyle = color;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = 'bold ' + size + 'px system-ui,sans-serif';
      context.fillText(text, x, y, maxWidth);
    },
    ninja(x, y, armor = colors[0]) {
      paint.box(x - 15, y - 13, 30, 27, armor);
      paint.box(x - 10, y - 6, 20, 10, '#ffd2a1');
      paint.box(x - 7, y - 4, 3, 3, '#13162a');
      paint.box(x + 4, y - 4, 3, 3, '#13162a');
      paint.box(x + 15, y - 9, 7, 4, '#ff6b82');
    }
  };

  return paint;
}

function runArcade(game, questions, ui, done) {
  const paint = canvasPaint(ui.canvas.getContext('2d'));
  const duration = 18;
  const held = new Set();
  const stars = Array.from({ length: 52 }, (_, index) =>
    [(index * 89 + 19) % width, (index * 53 + 31) % height, index % 3 + 1]);
  let frame;
  let previous = performance.now();
  let delay = 0;
  let age = 0;
  let activeTime = 0;
  let timeLost = 0;
  let round = 0;
  let points = 0;
  let hits = 0;
  let correct = 0;
  let alive = true;
  let board;
  let paused = false;
  const wrong = [];
  const keys = {
    ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down',
    a: 'Left', d: 'Right', w: 'Up', s: 'Down',
    ' ': game === 3 ? 'Drop' : 'Fire'
  };

  function showRound() {
    const question = questions[round];
    age = 0;
    timeLost = 0;
    ui.feedback.textContent = '';
    board = arcadeGames[game].build({
      question, random: randomFrom(question.seed), down: action => held.has(action),
      answer: select, hit, sound: ui.sound, paint
    });
    paint.box(0, 0, width, height, '#0b1026');
    board.draw(0);
    ui.prompt.textContent = board.prompt || question.entry[1];
    ui.choices.textContent = '';
    (board.options || question.options).forEach((value, i) => {
      const choice = document.createElement('div');
      choice.textContent = game === 1 ? (i + 1) + ' · ' + value : value;
      ui.choices.append(choice);
    });
    ui.controls.textContent = '';
    board.controls.forEach(action => {
      const button = document.createElement('button');
      const bubbleIndex = /^[1-4]$/.test(action) ? Number(action) - 1 : null;
      button.textContent = movement[action] || action;
      button.setAttribute('aria-label', bubbleIndex === null ? (movement[action] || action) : action + '번 버블 터뜨리기');
      button.onpointerdown = event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        press(action);
      };
      button.onpointerup = button.onpointercancel = button.onlostpointercapture = () => held.delete(action);
      button.onclick = event => {
        if (event.detail === 0) {
          press(action);
          setTimeout(() => held.delete(action), 150);
        }
      };
      ui.controls.append(button);
    });
  }

  function select(index) {
    if (delay > 0 || !alive) return;
    const question = questions[round];
    const ok = index === (board.answer ?? question.answer);
    if (ok) {
      correct++;
      points += 100 + Math.floor(Math.max(0, duration - age - timeLost) * 2);
    } else {
      wrong.push(question.entry[0]);
    }
    ui.sound(ok ? 'correct' : 'wrong');
    ui.feedback.textContent = ok ? '정답!' :
      (index < 0 ? '시간 초과. ' : '') + '정답은 ' + question.entry[0];
    ui.feedback.className = 'feedback ' + (ok ? 'mint' : 'bad');
    delay = 1.15;
  }

  function hit() {
    hits++;
    if (game === 0) {
      timeLost += 3;
      ui.feedback.textContent = '피격! 남은 시간 −3초';
      ui.feedback.className = 'feedback bad';
    }
    ui.sound('hit');
  }

  function press(action) {
    if (delay || paused) return;
    held.add(action);
    board.action?.(action);
  }

  function keydown(event) {
    const action = keys[event.key] || (game === 1 && /^[1-4]$/.test(event.key) ? event.key : null);
    if (event.target instanceof HTMLButtonElement && !event.target.closest('.controls') && event.key === ' ') return;
    if (action) {
      event.preventDefault();
      if (!event.repeat) press(action);
    }
  }

  function keyup(event) {
    held.delete(keys[event.key] || event.key);
  }

  function clear() {
    held.clear();
  }

  function visibility() {
    clear();
    paused = document.hidden;
  }

  function pointer(event) {
    if (delay || paused || !board.tap) return;
    const rect = ui.canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    board.tap((event.clientX - rect.left - (rect.width - width * scale) / 2) / scale,
      (event.clientY - rect.top - (rect.height - height * scale) / 2) / scale);
  }


  function tick(now) {
    if (!alive) return;
    const dt = Math.min(.065, (now - previous) / 1000);
    previous = now;
    if (!paused) {
      if (delay > 0) {
        delay -= dt;
        if (delay <= 0) {
          delay = 0;
          held.clear();
          round++;
          if (round === questions.length) {
            stop();
            done({ points: Math.max(0, points - hits * 10), correct, total: questions.length,
              hits, wrong, ms: Math.round(activeTime * 1000) });
            return;
          }
          showRound();
        }
      } else {
        age = Math.min(duration, age + dt);
        activeTime += dt;
        board.update(dt, age);
        if (age + timeLost >= duration && !delay) select(-1);
      }
    }
    paint.box(0, 0, width, height, '#0b1026');
    stars.forEach(([x, y, size]) => paint.box(x, y, size, size, '#33436b'));
    board.draw(age);
    ui.timer.value = Math.max(0, 1 - (age + timeLost) / duration);
    ui.hud.textContent = '라운드 ' + (round + 1) + '/' + questions.length + ' · ' +
      Math.max(0, points - hits * 10) + '점 · ' + Math.max(0, Math.ceil(duration - age - timeLost)) + '초';
    frame = requestAnimationFrame(tick);
  }

  function stop() {
    alive = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', keydown);
    window.removeEventListener('keyup', keyup);
    window.removeEventListener('blur', clear);
    document.removeEventListener('visibilitychange', visibility);
    ui.canvas.removeEventListener('pointerdown', pointer);
  }

  showRound();
  window.addEventListener('keydown', keydown);
  window.addEventListener('keyup', keyup);
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', visibility);
  ui.canvas.addEventListener('pointerdown', pointer);
  frame = requestAnimationFrame(tick);
  return stop;
}

function horizontal(down, x, dt, speed = 325) {
  return clamp(x + (Number(down('Right')) - Number(down('Left'))) * dt * speed, 20, width - 20);
}

function invaders({ question, random, down, answer, hit, paint, sound }) {
  let x = width / 2;
  let cooldown = 0;
  let enemyCooldown = .65;
  const phase = random() * Math.PI * 2;
  const targets = colors.map((color, index) => ({ x: lane(index), y: 85, color }));
  let lasers = [];
  let enemyShots = [];
  return {
    controls: ['Left', 'Right', 'Fire'],
    action(action) {
      if (action === 'Fire' && cooldown <= 0) fire();
    },
    tap(targetX, targetY) {
      if (targetY > 300) x = clamp(targetX, 20, width - 20);
    },
    update(dt, age) {
      x = horizontal(down, x, dt);
      cooldown -= dt;
      if (down('Fire') && cooldown <= 0) fire();
      enemyCooldown -= dt;
      targets.forEach((target, index) => {
        target.x = lane(index) + Math.sin(age * 1.75 + phase) * 52;
        target.y = 72 + age * 7 + (index % 2) * 34;
      });
      if (enemyCooldown <= 0) {
        const target = targets[Math.floor(random() * targets.length)];
        enemyShots.push({ x: target.x, y: target.y + 23 });
        enemyCooldown = .64;
      }
      for (const projectile of lasers) {
        projectile.y -= 610 * dt;
        const target = targets.findIndex(t => Math.abs(t.x - projectile.x) < 69 && Math.abs(t.y - projectile.y) < 25);
        if (target >= 0) answer(target);
      }
      for (const projectile of enemyShots) {
        projectile.y += 250 * dt;
        if (Math.abs(projectile.x - x) < 23 && Math.abs(projectile.y - 395) < 18) {
          projectile.y = height + 20;
          hit();
        }
      }
      lasers = lasers.filter(projectile => projectile.y > 0);
      enemyShots = enemyShots.filter(projectile => projectile.y < height);
    },
    draw() {
      targets.forEach((target, index) => {
        paint.disk(target.x, target.y - 14, 23, '#7898dd');
        paint.box(target.x - 70, target.y - 16, 140, 34, target.color);
        paint.box(target.x - 53, target.y + 18, 106, 8, target.color);
        paint.text(question.options[index], target.x, target.y, 22, '#101322', 128);
      });
      lasers.forEach(shot => paint.box(shot.x - 2, shot.y, 4, 14, '#fff'));
      enemyShots.forEach(shot => paint.box(shot.x - 3, shot.y, 6, 13, '#ff667c'));
      paint.box(x - 22, 390, 44, 15, '#c3d0fd');
      paint.box(x - 5, 377, 10, 16, '#fff');
    }
  };
  function fire() {
    cooldown = .26;
    lasers.push({ x, y: 374 });
    sound('laser');
  }
}

function bubbles({ question, random, answer, paint, sound }) {
  const phase = random() * 6.28;
  const radius = 63;
  const targets = colors.map((color, index) => ({ color, x: lane(index), y: 215 }));
  let popped = -1;
  function pop(index) {
    popped = index;
    sound('pop');
    answer(index);
  }
  return {
    controls: [],
    tap(x, y) {
      const index = targets.findIndex(target => distance(x, y, target.x, target.y) <= radius);
      if (index >= 0) pop(index);
    },
    action(action) {
      if (/^[1-4]$/.test(action)) pop(Number(action) - 1);
    },
    update(dt, age) {
      targets.forEach((target, index) => {
        target.x = lane(index) + Math.sin(age * 2 + index + phase) * 20;
        target.y = 215 + Math.sin(age * (1.15 + index * .16) + 2 * index + phase) * 135;
      });
    },
    draw() {
      targets.forEach((target, index) => {
        if (index === popped) {
          for (let i = 0; i < 8; i++) {
            const angle = i * Math.PI / 4;
            paint.disk(target.x + 69 * Math.cos(angle), target.y + 69 * Math.sin(angle), 5, target.color);
          }
          return;
        }
        paint.disk(target.x, target.y, radius, target.color);
        paint.disk(target.x - 23, target.y - 33, 8, '#fff');
        paint.text(question.options[index], target.x, target.y, 22, '#101322', 111);
      });
    }
  };
}

function maze({ question, down, answer, hit, paint }) {
  const map = [
    '#########', '#1.2.3.4#', '#.#.#.#.#', '#.......#',
    '###.#.###', '#.......#', '#.##.##.#', '#...S...#', '#########'
  ];
  const cellWidth = 78;
  const cellHeight = 44;
  const left = (width - cellWidth * 9) / 2;
  const top = 23;
  let x = 4;
  let y = 7;
  let next = 0;
  let shield = 0;
  const route = [[1,3],[2,3],[3,3],[4,3],[5,3],[6,3],[7,3],[6,3],[5,3],[4,3],[3,3],[2,3]];
  const ghost = (age, offset) => route[Math.floor(age * 2 + offset) % route.length];
  const directions = [['Up', 0, -1], ['Down', 0, 1], ['Left', -1, 0], ['Right', 1, 0]];
  return {
    controls: ['Left', 'Up', 'Down', 'Right'],
    action(input) {
      const choice = directions.find(([key]) => key === input);
      if (choice && next <= .055) move(choice);
    },
    update(dt, age) {
      next -= dt;
      shield -= dt;
      const choice = directions.find(([key]) => down(key));
      if (choice && next <= 0) move(choice);
      const hasGhost = [ghost(age, 0), ghost(age, 5)].some(([cx, cy]) => x === cx && y === cy);
      if (shield <= 0 && hasGhost) {
        x = 4;
        y = 7;
        shield = .9;
        hit();
      }
    },
    draw(age) {
      map.forEach((row, iy) => [...row].forEach((cell, ix) => {
        const px = left + ix * cellWidth;
        const py = top + iy * cellHeight;
        if (cell === '#') paint.box(px + 2, py + 2, cellWidth - 4, cellHeight - 4, '#344b88');
        else if (/^[1-4]$/.test(cell)) {
          paint.box(px + 3, py + 3, cellWidth - 6, cellHeight - 6, colors[Number(cell) - 1]);
          paint.text(question.options[Number(cell) - 1], px + cellWidth / 2, py + cellHeight / 2, 17, '#101322', cellWidth - 10);
        } else paint.disk(px + cellWidth / 2, py + cellHeight / 2, 3, '#a6bad8');
      }));
      for (const offset of [0, 5]) {
        const [gx, gy] = ghost(age, offset);
        paint.disk(left + (gx + .5) * cellWidth, top + (gy + .5) * cellHeight, 14, '#f36d89');
      }
      paint.ninja(left + (x + .5) * cellWidth, top + (y + .5) * cellHeight);
    }
  };
  function move([, dx, dy]) {
    next = .135;
    if (map[y + dy]?.[x + dx] == null || map[y + dy][x + dx] === '#') return;
    x += dx;
    y += dy;
    const cell = Number(map[y][x]);
    if (cell >= 1 && cell <= 4) answer(cell - 1);
  }
}

function blocks({ question, random, down, answer, paint }) {
  const word = question.entry[0];
  const indices = [...word].map((letter, index) => /[a-z]/i.test(letter) ? index : -1).filter(index => index >= 0);
  const index = indices[Math.floor(random() * indices.length)];
  const letter = word[index];
  const bank = 'aeiounrstlmbcdpgfh'.replace(letter.toLowerCase(), '');
  const choices = [];
  while (choices.length < 3) {
    const candidate = bank[Math.floor(random() * bank.length)];
    if (!choices.includes(candidate)) choices.push(candidate);
  }
  const correct = Math.floor(random() * 4);
  choices.splice(correct, 0, letter);
  let column = 1;
  let y = 42;
  let moveTime = 0;
  return {
    controls: ['Left', 'Right', 'Drop'],
    prompt: question.entry[1] + ' · ' + word.slice(0, index) + '＿' + word.slice(index + 1),
    answer: correct,
    options: choices,
    action(input) {
      if (input === 'Drop') answer(column);
      else move(input === 'Left' ? -1 : 1);
    },
    update(dt) {
      y = Math.min(331, y + dt * 29);
      moveTime -= dt;
      if (moveTime <= 0) {
        if (down('Left')) move(-1);
        if (down('Right')) move(1);
      }
    },
    draw() {
      choices.forEach((value, slot) => {
        const x = lane(slot);
        paint.box(x - 70, 20, 140, 386, slot === column ? '#21385a' : '#17203c');
        paint.box(x - 67, 355, 134, 48, colors[slot]);
        paint.text(value.toUpperCase(), x, 380, 30);
      });
      paint.box(lane(column) - 39, y - 15, 78, 39, '#f2f5ff');
      paint.text('?', lane(column), y + 5, 28);
    }
  };
  function move(direction) {
    moveTime = .17;
    column = clamp(column + direction, 0, 3);
  }
}

function crossing({ question, random, down, answer, hit, paint }) {
  const lanes = [112, 174, 236, 298];
  const offsets = lanes.map(() => random() * width);
  let x = width / 2;
  let row = 5;
  let step = 0;
  let shield = 0;
  const rowY = () => row === 0 ? 47 : row === 5 ? 374 : lanes[row - 1];
  const cart = (age, index, second) =>
    wrap(offsets[index] + (second ? 408 : 0) + age * (index % 2 ? -1 : 1) * (126 + index * 31), width + 134) - 67;
  return {
    controls: ['Left', 'Up', 'Down', 'Right'],
    action(input) {
      if (input === 'Up' || input === 'Down') hop(input === 'Up' ? -1 : 1);
    },
    update(dt, age) {
      x = horizontal(down, x, dt, 278);
      step -= dt;
      shield -= dt;
      if (step <= 0) {
        if (down('Up')) hop(-1);
        else if (down('Down')) hop(1);
      }
      if (row > 0 && row < 5 && shield <= 0 &&
          [false, true].some(second => Math.abs(cart(age, row - 1, second) - x) < 61)) {
        row = 5;
        shield = .65;
        hit();
      }
    },
    draw(age) {
      colors.forEach((color, index) => {
        paint.box(lane(index) - 63, 19, 126, 49, color);
        paint.text(question.options[index], lane(index), 44, 22, '#101322', 116);
      });
      lanes.forEach((at, index) => {
        paint.box(0, at - 27, width, 54, '#29304c');
        for (let mark = 8; mark < width; mark += 80) paint.box(mark, at + 21, 36, 2, '#8390aa');
        for (const second of [false, true]) {
          const x = cart(age, index, second);
          paint.box(x - 48, at - 14, 96, 28, index % 2 ? '#9b9bfa' : '#ff8ca5');
          paint.box(x - 20, at - 20, 40, 15, '#a5def1');
        }
      });
      paint.ninja(x, rowY());
    }
  };
  function hop(direction) {
    step = .25;
    row = clamp(row + direction, 0, 5);
    if (row === 0) answer(nearest(x));
  }
}

function boss({ random, question, down, answer, hit, paint, sound }) {
  let x = width / 2;
  let bossX = width / 2;
  let cooldown = 1.7;
  let fireCooldown = 0;
  let grace = 0;
  let attacks = [];
  let shots = [];
  return {
    controls: ['Left', 'Right', 'Fire'],
    action(input) {
      if (input === 'Fire' && fireCooldown <= 0) fire();
    },
    update(dt, age) {
      x = horizontal(down, x, dt, 345);
      bossX = 360 + 236 * Math.sin(age * 1.24);
      grace -= dt;
      fireCooldown -= dt;
      if (down('Fire') && fireCooldown <= 0) fire();
      cooldown -= dt;
      if (cooldown <= 0) {
        const target = random() < .7 ? x : lane(Math.floor(random() * 4));
        attacks.push({ x: bossX, y: 211, dx: (target - bossX) * 1.12 });
        cooldown = 1.65;
      }
      for (const attack of attacks) {
        attack.y += 196 * dt;
        attack.x += attack.dx * dt;
        if (distance(x, 382, attack.x, attack.y) < 29 && grace <= 0) {
          grace = .8;
          hit();
          attack.y = height + 30;
        }
      }
      for (const shot of shots) {
        shot.y -= 560 * dt;
        if (distance(bossX, 154, shot.x, shot.y) <= 57) {
          shot.y = -20;
          sound('block');
        } else if (shot.y <= 70 && shot.y > 0) {
          const index = nearest(shot.x);
          if (Math.abs(shot.x - lane(index)) <= 72) answer(index);
          shot.y = -20;
        }
      }
      attacks = attacks.filter(attack => attack.y < height + 10);
      shots = shots.filter(shot => shot.y > 0);
    },
    draw(age) {
      colors.forEach((color, index) => {
        paint.box(lane(index) - 72, 25, 144, 45, color);
        paint.text(question.options[index], lane(index), 48, 22, '#101322', 130);
      });
      paint.disk(bossX, 154, 57, '#8b416e');
      paint.ninja(bossX, 154, '#ffa7a4');
      for (const attack of attacks) paint.disk(attack.x, attack.y, 12, '#ff7d66');
      for (const shot of shots) paint.box(shot.x - 2, shot.y, 4, 17, '#d6ffff');
      if (grace <= 0 || Math.floor(age * 15) % 2) paint.ninja(x, 382);
    }
  };

  function fire() {
    fireCooldown = .26;
    shots.push({ x, y: 361 });
    sound('laser');
  }
}
