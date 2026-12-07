const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({});
const arcade = readFileSync(resolve(__dirname, '../app/src/main/assets/arcade.js'), 'utf8');
const games = vm.runInContext(arcade + '\narcadeGames', context);

function fixture(game, expected = 2, random = Math.random, obstacleSpeed = () => 1) {
  let age = 0;
  const held = new Set();
  const answers = [];
  const sounds = [];
  const labels = new Map();
  const disks = [];
  const rectangles = [];
  let player;
  let hits = 0;
  const board = games[game].build({
    question: { entry: ['garden', '정원'], options: ['desk', 'door', 'garden', 'hall'], answer: expected },
    random, obstacleSpeed, down: key => held.has(key), answer: selection => answers.push(selection),
    hit: () => hits++, sound: sound => sounds.push(sound),
    paint: {
      box(x,y,w,h,color) { rectangles.push({x,y,w,h,color}); },
      ninja(x,y) { player = {x,y}; },
      gloss(x,y,radius) { disks.push({x,y,radius}); },
      disk(x, y, radius) { disks.push({ x, y, radius }); },
      text(value, x, y) { labels.set(String(value), { x, y }); }
    }
  });
  return {
    board, labels, disks, answers, held, sounds, rectangles, player: () => player, hits: () => hits,
    frame(dt = .04) {
      age += dt;
      board.update(dt, age);
      labels.clear();
      disks.length = rectangles.length = 0;
      board.draw(age);
    }
  };
}

{
  const game = fixture(0, 2, () => .23);
  game.frame();
  game.board.tap(game.labels.get('garden').x, 395);
  game.held.add('Fire');
  for (let i = 0; i < 100 && !game.answers.length; i++) {
    game.frame();
    game.board.tap(game.labels.get('garden').x, 395);
  }
  assert.equal(game.answers[0], 2);
  assert(game.sounds.includes('laser'));
}
{
  const game = fixture(1);
  game.frame();
  assert.equal(game.labels.has('✕'), false);
  assert.equal(game.disks.length, 4);
  assert(new Set(game.disks.map(disk => disk.radius)).size > 1);
  const bubble = game.labels.get('garden');
  game.board.tap(bubble.x, bubble.y);
  assert.deepEqual(game.answers, [2]);
  assert(game.sounds.includes('pop'));
}
{
  for (const [random, bend] of [[() => .1, 'Left'], [() => .9, 'Right']]) {
    for (let answer = 0; answer < 4; answer++) {
      const game = fixture(2, answer, random);
      game.frame();
      assert.equal(game.labels.size, 4);
      const door = [2, 7, 11, 16][answer];
      const walk = (...moves) => moves.forEach(move => game.board.action(move));
      // One wrong branch ends in a wall and leaves the answer active.
      if (answer === 0) {
        walk('Up', 'Left', 'Left', 'Up', 'Up', bend, 'Up', 'Up', 'Up');
        assert.equal(game.answers.length, 0);
        const steps = random() < .5 ? 2 : 1;
        walk(...Array(steps).fill('Down'), bend === 'Left' ? 'Right' : 'Left', 'Down', 'Down', 'Right', 'Right');
      } else walk('Up');
      walk(...Array(Math.abs(door - 9)).fill(door < 9 ? 'Left' : 'Right'),
        'Up', 'Up', bend, 'Up', 'Up', 'Up', 'Up');
      assert.deepEqual(game.answers, [answer]);
    }
  }
}
{
  const game = fixture(3, 2, () => .1);
  assert.match(game.board.prompt, /＿/);
  assert.equal(game.board.tap, undefined);
  game.frame(15);
  assert.equal(game.answers.length, 0);
  game.board.action('Left');
  for (const letter of 'garden') {
    game.frame();
    assert.equal(game.labels.get(letter.toUpperCase()).x, 105);
    game.board.action('Drop');
    if (letter !== 'n') assert.equal(game.answers.length, 0);
  }
  assert.deepEqual(game.answers, [2]);
  const wrong = fixture(3, 2, () => .1);
  wrong.board.action('Drop');
  assert.deepEqual(wrong.answers, [-2]);
}
{
  const game = fixture(4, 2, () => .36);
  game.held.add('Right');
  game.frame(.24);
  game.held.clear();
  for (let i = 0; i < 5; i++) {
    game.board.action('Up');
    game.frame(.04);
  }
  assert.deepEqual(game.answers, [2]);
  const fast = fixture(4, 2, () => .36);
  const slow = fixture(4, 2, () => .36, () => .5);
  const cartX = game => game.rectangles.find(box => box.w === 96).x;
  fast.frame(0);
  const initial = cartX(fast);
  for (const test of [fast, slow]) {
    test.held.add('Right');
    test.frame(.2);
  }
  assert.equal(fast.player().x, slow.player().x);
  assert(Math.abs((cartX(fast) - initial) - 2 * (cartX(slow) - initial)) < .01);
}
{
  const timing = fixture(5, 2, () => .15);
  timing.frame(1.09);
  assert(!timing.disks.some(disk => disk.radius === 12));
  timing.frame(.02);
  const attacks = () => timing.disks.filter(disk => disk.radius === 12).length;
  assert.equal(attacks(), 1);
  timing.frame(.50);
  assert.equal(attacks(), 1);
  timing.frame(.55);
  assert.equal(attacks(), 2);
  const game = fixture(5, 2, () => .15);
  game.held.add('Right');
  game.frame(.45);
  game.held.clear();
  game.board.action('Fire');
  for (let i = 0; i < 16; i++) game.frame();
  assert(game.sounds.includes('block'));
  assert.equal(game.answers.length, 0);
  game.held.add('Left');
  game.frame(.204);
  game.held.clear();
  game.board.action('Fire');
  for (let i = 0; i < 15; i++) game.frame();
  assert.deepEqual(game.answers, [2]);
}

console.log('PASS: gameplay paths for invaders, bubbles, maze, falling blocks, crossing and boss battle');
