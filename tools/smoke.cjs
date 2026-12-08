// Run with Playwright installed and CHROMIUM pointing to a Chromium executable.
const assert = require('node:assert/strict');
const { expect } = require('playwright/test');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox']
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 1150 }, offline: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = 'https://ninja.test/game.html';
  await page.route('https://ninja.test/**', async route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    const type = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp' }[name.split('.').at(-1)];
    await route.fulfill({ contentType: type, body: await readFile(resolve(__dirname, '../app/src/main/assets', name)) });
  });
  const button = (label, exact = true) => page.getByRole('button', { name: label, exact });
  try {
    await page.goto(url);
    await page.evaluate(() => {
      localStorage.setItem('vn2', JSON.stringify({ Legacy: { next: 7, xp: 190, history: [
        { unit: 0, mode: 'Spelling', score: 17, total: 20, wrong: ['baby'] }
      ] } }));
      localStorage.setItem('vn-sound', 'off');
    });
    await page.reload();
    await button('모험 시작').click();
    const snapshot = () => page.evaluate(() => JSON.parse(JSON.stringify(state)));
    assert.equal((await snapshot()).profiles.Legacy.next, 6);
    assert.equal((await snapshot()).profiles.Legacy.xp, 190);
    assert.equal(await page.evaluate(() => units.reduce((n, unit) => n + unit.words.length, 0)), 960);

    await button('Student adventure').click();
    await page.getByLabel('Student name').fill('Test student');
    await button('Open student profile').click();
    assert(await button('2. Spelling recognition').isDisabled());
    await page.locator('summary').nth(1).click();
    assert(await page.locator('details').nth(1).locator('button').first().isDisabled());
    await button('1. Korean → English').first().click();
    async function answerRound(stage, correctCount, unit = 0) {
      for (let i = 0; i < 20; i++) {
        const expected = await page.evaluate(({ stage, unit }) => {
          const text = document.querySelector('.question h1').textContent;
          const field = [1, 1, 0, 0, 2][stage];
          const word = units[unit].words.find(entry => entry[field] === text);
          return word[[0, 0, 1, 2, 0][stage]];
        }, { stage, unit });
        if (stage === 4) {
          await page.getByLabel('English word').fill(i < correctCount ? expected : 'wrong');
          await button('Check spelling').click();
        } else {
          const options = page.locator('.answer');
          if (i < correctCount) await button(expected).click();
          else {
            const other = (await options.allTextContents()).find(value => value !== expected);
            await button(other).click();
          }
        }
        if (i >= correctCount) await button(i < 19 ? 'Next word' : 'See results').click();
        else if (i < 19) await expect(page.getByText('Word ' + (i + 2) + ' of 20', { exact: true })).toBeVisible();
        else await expect(button('Adventure map')).toBeVisible();
      }
    }
    await answerRound(0, 15);
    assert.match(await page.locator('main').innerText(), /Below 80%/);
    assert.equal((await snapshot()).profiles['Test student'].next, 0);
    await button('Try again').click();
    await answerRound(0, 16);
    assert.match(await page.locator('main').innerText(), /Next stage unlocked/);
    await button('Adventure map').click();
    for (let stage = 1; stage < 5; stage++) {
      await button(new RegExp('^' + (stage + 1) + '\\. '), false).first().click();
      await answerRound(stage, 20);
      await button('Adventure map').click();
    }
    let saved = await snapshot();
    assert.equal(saved.profiles['Test student'].next, 5);
    assert.equal(saved.profiles['Test student'].xp, 1110);
    assert.equal(saved.profiles['Test student'].history[0].wrong.length, 5);
    assert(!(await page.locator('details').nth(1).locator('button').first().isDisabled()));

    for (const [level, unit, title] of [['800', 16, 'Home'], ['1200', 32, 'Books and Stories']]) {
      await button('Word Up ' + level).click();
      assert.match(await page.locator('summary').first().innerText(), new RegExp('Unit 1 · ' + title));
      await button('1. Korean → English').first().click();
      await answerRound(0, 20, unit);
      await button('Adventure map').click();
      assert.equal((await snapshot()).profiles['Test student'].bookProgress[level], 1);
      assert.equal((await snapshot()).profiles['Test student'].next, 5);
    }
    await button('Word Up 400').click();

    await page.setViewportSize({ width: 1200, height: 720 });
    await button('Review mistakes').click();
    assert.match(await page.locator('#review').innerText(), /missed/);
    await button('Vocabulary Ninja home').click();
    await button('아케이드 연습 →').click();
    await button('Test student').click();
    assert.equal(await page.locator('#gameButtons canvas').count(), 6);
    await button('Word Up 1200').click();
    await button('9단원').click();
    assert.equal(await page.locator('#unit').inputValue(), '40');
    await button('Word Up 400').click();
    await button('단어 미로').click();
    await button('게임 방법 보기').click();
    assert.match(await page.locator('.arcade-ready').innerText(), /화살표/);
    await button('연습 시작').click();
    const mazePixel = await page.locator('#arena').evaluate(canvas =>
      Array.from(canvas.getContext('2d').getImageData(20, 40, 1, 1).data));
    assert.deepEqual(mazePixel, [41, 36, 86, 255]);
    await button('‹ 뒤로').click();
    await button('버블 팝').click();
    await button('게임 방법 보기').click();

    // Drive real animation callbacks with a deterministic clock, preserving the Canvas and input code.
    await page.evaluate(() => {
      const originalText = CanvasRenderingContext2D.prototype.fillText;
      window.wordTargets = new Map();
      CanvasRenderingContext2D.prototype.fillText = function(text, x, y, size) {
        if (this.canvas.id === 'arena') wordTargets.set(text, { x, y });
        originalText.call(this, text, x, y, size);
      };
      let tick;
      let now = performance.now();
      window.requestAnimationFrame = callback => { tick = callback; return 1; };
      window.cancelAnimationFrame = () => { tick = null; };
      window.advanceFrames = count => {
        while (tick && count-- > 0) {
          const callback = tick;
          tick = null;
          callback(now += 40);
        }
      };
    });
    await button('연습 시작').click();
    async function playBubbles(allCorrect) {
      await page.evaluate(allCorrect => {
        for (let i = 0; i < 10; i++) {
          wordTargets.clear();
          advanceFrames(2);
          const clue = document.getElementById('prompt').textContent;
          const entry = units[0].words.find(entry => entry[1] === clue);
          const word = allCorrect ? entry[0] : [...wordTargets.keys()].find(value => value !== entry[0]);
          const target = wordTargets.get(word);
          const canvas = document.getElementById('arena');
          const rect = canvas.getBoundingClientRect();
          const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
          canvas.dispatchEvent(new PointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: rect.left + (rect.width - canvas.width * scale) / 2 + target.x * scale,
            clientY: rect.top + (rect.height - canvas.height * scale) / 2 + target.y * scale
          }));
          advanceFrames(36);
        }
      }, allCorrect);
    }
    await playBubbles(true);
    assert.match(await page.locator('main').innerText(), /10개 중 10개 정답/);
    await button('Vocabulary Ninja home').click();
    await button('Class competition').click();
    await page.getByLabel('Legacy', { exact: true }).check();
    await page.getByLabel('Test student', { exact: true }).check();
    await button('버블 팝').click();
    await button('Set up competition').click();
    await button('Start turn').click();
    await playBubbles(false);
    await button('Next student').click();
    await button('Start turn').click();
    await playBubbles(true);
    await button('Class rankings').click();
    assert.match(await page.locator('ol li').first().innerText(), /^Test student/);
    await page.reload();
    await button('모험 시작').click();
    saved = await snapshot();
    assert.equal(saved.profiles['Test student'].next, 5);
    assert.equal(saved.profiles['Test student'].history.length, 10);
    assert.equal(saved.competitions.length, 1);
    await button('Open dashboard').click();
    await page.getByText('Test student · 1/48 units', { exact: false }).click();
    assert.match(await page.locator('main').innerText(), /Flawless round/);
    assert.deepEqual(errors, []);
    console.log('PASS: offline launch, 960 entries, legacy migration, 75% failure and 80% pass, five stages, unit gating, mistakes, practice, class ranking, persistence and teacher dashboard');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
