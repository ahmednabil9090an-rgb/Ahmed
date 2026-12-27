import { suite, test, assert, equal, close } from './harness.mjs';
import { Replay, followRange } from '../www/js/replay.js';

const bars = (n) => Array.from({ length: n }, (_, i) => ({ time: i * 86400, close: i }));
const make = () => {
  const log = { frames: [], states: [] };
  const r = new Replay({ onFrame: (b, o) => log.frames.push([b.length, o.first]), onState: (s) => log.states.push(s) });
  return { r, log };
};

suite('إعادة التشغيل', () => {
  test('البداية: شمعة عند 60٪ وإطار واحد مُعلَّم بأنه الأول', () => {
    const { r, log } = make();
    assert(r.start(bars(1000)));
    equal(r.visibleBars.length, 601);
    equal(log.frames.length, 1);
    equal(log.frames[0][1], true);
  });
  test('سلسلة أقصر من أن تُحلَّل لا تبدأ', () => {
    const { r, log } = make();
    equal(r.start(bars(20)), false);
    equal(r.active, false);
    equal(log.frames.length, 0);
  });
  test('لا تنزل عن 20 شمعة ولا تتجاوز الأخيرة', () => {
    const { r } = make();
    r.start(bars(100));
    r.seekRatio(0);
    assert(r.visibleBars.length >= 20, r.visibleBars.length);
    r.seekRatio(1);
    equal(r.visibleBars.length, 100);
    r.step(1);
    equal(r.visibleBars.length, 100);
  });
  test('الخطوة إطار واحد، والإيقاف والسرعة والخروج بلا إعادة حساب', () => {
    const { r, log } = make();
    r.start(bars(100));
    r.step(1);
    equal(log.frames.length, 2);
    r.pause();
    r.setSpeed(4);
    r.stop();
    equal(log.frames.length, 2);
    equal(log.states.at(-1).active, false);
  });
  test('التشغيل عند آخر شمعة لا يفعل شيئًا', () => {
    const { r } = make();
    r.start(bars(100));
    r.seekRatio(1);
    r.play();
    equal(r.playing, false);
  });
});

suite('المدى المعروض في إعادة التشغيل', () => {
  test('آخر شمعة على الشاشة تبقى في مكانها', () => {
    const v = followRange({ from: 500, to: 620 }, 600, 601);
    close(v.from, 501, 1e-9);
    close(v.to, 621, 1e-9);
    const jump = followRange({ from: 500, to: 620 }, 600, 200);
    close(jump.from, 100, 1e-9);
  });
  test('من رجع ينظر في القديم لا يُزحزح مع كل شمعة', () => {
    const v = followRange({ from: 100, to: 200 }, 600, 601);
    equal(v.from, 100);
    equal(v.to, 200);
  });
  test('قفزة بالشريط وآخر شمعة خارج الشاشة: نلحق بها بالعرض نفسه', () => {
    const v = followRange({ from: 100, to: 200 }, 600, 900);
    close(v.to - v.from, 100, 1e-9);
    assert(v.from < 900 && v.to > 900, `${v.from}–${v.to}`);
  });
});
