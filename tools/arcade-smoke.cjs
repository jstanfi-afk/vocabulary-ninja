const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({});
const arcade = readFileSync(resolve(__dirname, '../app/src/main/assets/arcade.js'), 'utf8');
const games = vm.runInContext(arcade + '\narcadeGames', context);

function fixture(game, expected = 2, random = Math.random) {
  let age = 0;
  const held = new Set();
  const answers = [];
  const sounds = [];
  const labels = new Map();
  const disks = [];
  let hits = 0;
  const board = games[game].build({
    question: { entry: ['garden', '정원'], options: ['desk', 'door', 'garden', 'hall'], answer: expected },
    random, down: key => held.has(key), answer: selection => answers.push(selection),
    hit: () => hits++, sound: sound => sounds.push(sound),
    paint: {
      box() {}, ninja() {},
      disk(x, y, radius) { disks.push({ x, y, radius }); },
      text(value, x, y) { labels.set(String(value), { x, y }); }
    }
  });
  return {
    board, labels, disks, answers, held, sounds, hits: () => hits,
    frame(dt = .04) {
      age += dt;
      board.update(dt, age);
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
  assert.equal(game.disks.filter(disk => disk.radius === 63).length, 4);
  const bubble = game.labels.get('garden');
  game.board.tap(bubble.x, bubble.y);
  assert.deepEqual(game.answers, [2]);
  assert(game.sounds.includes('pop'));
}
{
  const game = fixture(2, 1);
  game.frame();
  assert.equal(game.labels.size, 4);
  for (const move of ['Up', 'Up', 'Left', 'Up', 'Up', 'Up', 'Up']) {
    game.board.action(move);
    game.frame(.14);
  }
  assert.deepEqual(game.answers, [1]);
}
{
  let calls = 0;
  const sequence = [.4, .02, .13, .37, .7];
  const game = fixture(3, 2, () => sequence[calls++]);
  assert.match(game.board.prompt, /＿/);
  assert.equal(game.board.options[game.board.answer], 'r');
  assert.equal(game.board.tap, undefined);
  for (let i = 0; i < 15; i++) game.frame(1);
  assert.equal(game.answers.length, 0);
  game.board.action('Right');
  game.board.action('Drop');
  assert.deepEqual(game.answers, [game.board.answer]);
}
{
  const game = fixture(4, 2, () => .36);
  game.held.add('Right');
  game.frame(.30);
  game.held.clear();
  for (let i = 0; i < 5; i++) {
    game.board.action('Up');
    game.frame(.04);
  }
  assert.deepEqual(game.answers, [2]);
}
{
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
