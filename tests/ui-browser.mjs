// QA 浏览器回归复现（仅测试，不改 src/ui）。
// 运行：node tests/ui-browser.mjs（或 npm run test:ui）
// 脚本自行启动临时 Vite + 无头 Chrome，不需要预先开服务器。
// 每个用例断言 SPEC 期望的用户行为；修复前对应 BUG U1–U4 会 FAIL，修复后应全部 PASS。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.QA_PORT || 4183);
const CDP_PORT = Number(process.env.QA_CDP_PORT || 9344);
const BASE = `http://127.0.0.1:${PORT}/`;
const SAVE_KEY = 'neon_stride_save_v1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(fn, timeoutMs, label) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error('Chrome/Chromium not found. Set CHROME_PATH to run UI regressions.');
  return found;
}

async function newPage() {
  const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent('about:blank')}`, {
    method: 'PUT',
  });
  if (!response.ok) throw new Error(`CDP /json/new failed: HTTP ${response.status}`);
  const info = await response.json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const listeners = new Map();
  const exceptions = [];

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) waiter.reject(new Error(JSON.stringify(message.error)));
      else waiter.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const detail = message.params?.exceptionDetails;
      exceptions.push(detail?.exception?.description || detail?.text || 'unknown exception');
    }
    for (const listener of listeners.get(message.method) || []) listener(message.params);
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const once = (method, timeoutMs = 15000) =>
    new Promise((resolve, reject) => {
      const set = listeners.get(method) || new Set();
      listeners.set(method, set);
      const timer = setTimeout(() => {
        set.delete(listener);
        reject(new Error(`timeout waiting for ${method}`));
      }, timeoutMs);
      const listener = (params) => {
        clearTimeout(timer);
        set.delete(listener);
        resolve(params);
      };
      set.add(listener);
    });

  await send('Page.enable');
  await send('Runtime.enable');

  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`page eval failed: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
    }
    return result.result.value;
  };

  const navigate = async (url = BASE) => {
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url });
    await loaded;
    await sleep(350);
  };

  const setViewport = async (width, height) => {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  };

  const keyInfo = {
    Tab: { key: 'Tab', code: 'Tab', vk: 9 },
    Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
    Escape: { key: 'Escape', code: 'Escape', vk: 27 },
    ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
    ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  };
  const press = async (name) => {
    const info = keyInfo[name];
    if (!info) throw new Error(`unsupported key ${name}`);
    const base = {
      key: info.key,
      code: info.code,
      windowsVirtualKeyCode: info.vk,
      nativeVirtualKeyCode: info.vk,
    };
    await send('Input.dispatchKeyEvent', {
      type: info.text ? 'keyDown' : 'rawKeyDown',
      ...base,
      ...(info.text ? { text: info.text, unmodifiedText: info.text } : {}),
    });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    await sleep(45);
  };

  const clickSelector = async (selector) => {
    const point = await evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`);
    if (!point || point.w < 1 || point.h < 1) throw new Error(`element not clickable: ${selector}`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await sleep(70);
  };

  const close = async () => {
    try {
      await send('Page.close');
    } catch {
      // Page may already be closing after a failed assertion.
    }
    ws.close();
  };

  return { send, evaluate, navigate, setViewport, press, clickSelector, close, exceptions };
}

function makeSave(overrides = {}) {
  return {
    bestScore: 0,
    totalEnergy: 0,
    muted: false,
    unlockedSkins: ['default'],
    equippedSkin: 'default',
    seenTutorial: true,
    ...overrides,
  };
}

async function seedSave(page, save) {
  await page.navigate();
  await page.evaluate(`localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify(save))})`);
  await page.navigate();
}

async function openShopWithMouse(page) {
  await page.clickSelector('#btn-shop');
  const visible = await page.evaluate(`!document.querySelector('#screen-shop').classList.contains('hidden')`);
  assert.equal(visible, true, '点击机甲库入口后 #screen-shop 应可见');
  await sleep(80);
}

const scenarios = [
  {
    name: 'BUG U2: 点击当前已装备的卡片不应提示“已切换为…”',
    async run(page) {
      await page.setViewport(1280, 800);
      await seedSave(page, makeSave({ totalEnergy: 300 }));
      await openShopWithMouse(page);
      await page.clickSelector('[data-skin-id="default"]');
      const result = await page.evaluate(`(() => {
        const feedback = document.querySelector('#shop-feedback');
        return {
          text: feedback.textContent || '',
          warn: feedback.classList.contains('warn'),
          energy: JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).totalEnergy,
          equipped: JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).equippedSkin,
          statusText: document.querySelector('[data-skin-id="default"] .skin-status')?.textContent || '',
        };
      })()`);
      assert.equal(result.energy, 300, '重复点击已装备皮肤不应扣能量');
      assert.equal(result.equipped, 'default', '装备状态不应变化');
      assert.notEqual(
        result.text.trim(),
        '已切换为「棱镜原型」',
        `未发生换装却提示“已切换”（status 按钮=${result.statusText}）`,
      );
    },
  },
  {
    name: 'BUG U1: 关闭再打开机甲库时不应残留上一次反馈与 warn 样式',
    async run(page) {
      await page.setViewport(1280, 800);
      await seedSave(page, makeSave({ totalEnergy: 40 }));
      await openShopWithMouse(page);
      await page.clickSelector('[data-skin-id="ghost"]');
      const first = await page.evaluate(`(() => {
        const feedback = document.querySelector('#shop-feedback');
        return { text: feedback.textContent || '', warn: feedback.classList.contains('warn') };
      })()`);
      assert.ok(first.text.includes('能量不足'), `应先有能量不足反馈，实际：${first.text}`);
      assert.equal(first.warn, true, '能量不足应为 warn 样式');

      await page.clickSelector('#btn-shop-back');
      await sleep(50);
      await openShopWithMouse(page);
      const reopened = await page.evaluate(`(() => {
        const feedback = document.querySelector('#shop-feedback');
        return { text: feedback.textContent || '', warn: feedback.classList.contains('warn') };
      })()`);
      assert.equal(reopened.text.trim(), '', '重新打开机甲库应是干净反馈区，不应显示旧消息');
      assert.equal(reopened.warn, false, '重新打开机甲库不应保留旧 warn 样式');
    },
  },
  {
    name: 'BUG U3: 键盘购买皮肤重渲染后焦点应留在商店内而非掉到 BODY',
    async run(page) {
      await page.setViewport(1280, 800);
      await seedSave(page, makeSave({ totalEnergy: 300 }));
      await page.press('Tab');
      await page.press('Tab');
      await page.press('Enter');
      const opened = await page.evaluate(`!document.querySelector('#screen-shop').classList.contains('hidden')`);
      assert.equal(opened, true, 'Tab 两次后 Enter 应打开机甲库');

      await page.press('Tab');
      await page.press('Tab');
      const focusedCard = await page.evaluate(`document.activeElement?.dataset?.skinId || document.activeElement?.id || document.activeElement?.tagName`);
      assert.equal(focusedCard, 'volt', `Tab 应聚焦到第二张卡片 volt，实际：${focusedCard}`);
      await page.press('Enter');

      const result = await page.evaluate(`(() => {
        const ae = document.activeElement;
        return {
          tag: ae?.tagName,
          id: ae?.id || '',
          cls: typeof ae?.className === 'string' ? ae.className : '',
          skin: ae?.dataset?.skinId || '',
          feedback: document.querySelector('#shop-feedback')?.textContent || '',
          energy: JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).totalEnergy,
        };
      })()`);
      assert.equal(result.energy, 260, 'Enter 应成功购买 volt（300 → 260）');
      assert.ok(
        result.skin === 'volt' || result.id === 'btn-shop-back' || result.cls.includes('panel-shop'),
        `购买重渲染后焦点掉到 ${result.tag}#${result.id || '-'}，购物车焦点未恢复（feedback=${result.feedback}）`,
      );
    },
  },
  {
    name: 'BUG U4: 320×480 可滚动商店中 ArrowDown 应能滚动',
    async run(page) {
      await page.setViewport(320, 480);
      await seedSave(page, makeSave({ totalEnergy: 40 }));
      await openShopWithMouse(page);
      const metricsBefore = await page.evaluate(`(() => {
        const shop = document.querySelector('#screen-shop');
        const firstCard = document.querySelector('.skin-card');
        firstCard?.focus();
        return {
          scrollHeight: shop.scrollHeight,
          clientHeight: shop.clientHeight,
          scrollTop: shop.scrollTop,
          active: document.activeElement?.dataset?.skinId || '',
        };
      })()`);
      assert.ok(metricsBefore.scrollHeight > metricsBefore.clientHeight, '320×480 下商店应处于可滚动状态');
      assert.equal(metricsBefore.active, 'default', '首张卡片应可被聚焦');

      await page.press('ArrowDown');
      await page.press('ArrowDown');
      await page.press('ArrowDown');
      await sleep(200);
      const scrollTop = await page.evaluate(`document.querySelector('#screen-shop').scrollTop`);
      assert.ok(scrollTop > 0, `聚焦卡片后连按 3 次 ArrowDown，scrollTop 仍为 ${scrollTop}`);
    },
  },
  {
    name: 'BUG U4b: 320×480 打开商店后未先聚焦卡片，方向键也应能滚动',
    async run(page) {
      const shopMetrics = () => page.evaluate(`(() => {
        const shop = document.querySelector('#screen-shop');
        const ae = document.activeElement;
        return {
          scrollTop: shop.scrollTop,
          scrollHeight: shop.scrollHeight,
          clientHeight: shop.clientHeight,
          active: ae?.dataset?.skinId || ae?.id || ae?.tagName || '',
        };
      })()`);
      const pressDownThree = async () => {
        await page.press('ArrowDown');
        await page.press('ArrowDown');
        await page.press('ArrowDown');
        await sleep(200);
      };

      await page.setViewport(320, 480);
      await seedSave(page, makeSave({ totalEnergy: 40 }));
      await openShopWithMouse(page);
      const mouseBefore = await shopMetrics();
      assert.ok(mouseBefore.scrollHeight > mouseBefore.clientHeight, '320×480 下商店应处于可滚动状态');
      await pressDownThree();
      const mouseAfter = await shopMetrics();
      assert.ok(
        mouseAfter.scrollTop > 0,
        `鼠标打开商店后未聚焦卡片、直接按 3 次 ArrowDown，scrollTop 仍为 ${mouseAfter.scrollTop}（active=${mouseAfter.active}）`,
      );

      await seedSave(page, makeSave({ totalEnergy: 40 }));
      await page.press('Tab');
      await page.press('Tab');
      await page.press('Enter');
      await sleep(100);
      const openedByKeyboard = await page.evaluate(`!document.querySelector('#screen-shop').classList.contains('hidden')`);
      assert.equal(openedByKeyboard, true, 'Tab 两次后 Enter 应打开机甲库');
      await pressDownThree();
      const keyboardAfter = await shopMetrics();
      assert.ok(
        keyboardAfter.scrollTop > 0,
        `键盘打开商店后未再 Tab、直接按 3 次 ArrowDown，scrollTop 仍为 ${keyboardAfter.scrollTop}（active=${keyboardAfter.active}）`,
      );
    },
  },
];

let vite = null;
let chrome = null;
let tempProfile = '';
const results = [];

try {
  const chromePath = findChrome();
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  await waitUntil(
    async () => (await fetch(BASE)).ok,
    12000,
    `Vite on ${BASE} (stderr hidden; check port availability)`,
  );

  tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'neon-stride-qa-'));
  chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--disable-gpu',
      '--mute-audio',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--disable-background-timer-throttling',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${tempProfile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  await waitUntil(
    async () => (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok,
    12000,
    `Chrome DevTools on ${CDP_PORT}`,
  );

  for (const scenario of scenarios) {
    const page = await newPage();
    try {
      await scenario.run(page);
      assert.deepEqual(page.exceptions, [], `页面出现未捕获异常：${page.exceptions.join(' | ')}`);
      results.push({ ok: true, name: scenario.name });
      console.log(`PASS  ${scenario.name}`);
    } catch (error) {
      results.push({ ok: false, name: scenario.name });
      const message = String(error?.message || error)
        .split('\n')
        .map((line) => `      ${line}`)
        .join('\n');
      console.log(`FAIL  ${scenario.name}\n${message}`);
    } finally {
      await page.close();
    }
  }
} finally {
  if (chrome) {
    chrome.kill('SIGTERM');
  }
  if (vite) {
    vite.kill('SIGTERM');
  }
  await sleep(250);
  if (tempProfile) {
    try {
      fs.rmSync(tempProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Best-effort cleanup of the temporary Chrome profile only.
    }
  }
}

const failed = results.filter((result) => !result.ok);
console.log(`\nUI regressions: ${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length > 0) {
  console.log('失败项为尚未修复的 UI 回归缺陷。');
  process.exitCode = 1;
}
