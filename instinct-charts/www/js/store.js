/* تخزين محلي بسيط مع تعامل آمن مع الأخطاء، ونسخة دائمة على الهاتف */

import { mirrorStorage } from './native.js';

const PREFIX = 'bolbol:';
const LEGACY_PREFIX = 'instinct:'; // الاسم القديم قبل تسمية البرنامج «بلبل فيو»

/* ------------------------------------------------------------------
 * نقل البيانات المحفوظة من البادئة القديمة إلى الجديدة.
 *
 * تغيير اسم البرنامج يجب ألا يُفقد المستخدم قائمة متابعته وتنبيهاته
 * وإعداداته، وهي محفوظة بالبادئة القديمة في متصفّحه. فتُنسخ مرة واحدة
 * عند أول تشغيل بعد التسمية، ولا تُحذف القديمة: لو رجع إلى نسخة أقدم
 * من البرنامج وجد بياناته كما هي.
 * ---------------------------------------------------------------- */
let migrated = false;
function migrateOnce() {
  if (migrated) return;
  migrated = true;
  try {
    if (localStorage.getItem(PREFIX + '__migrated') === '1') return;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(LEGACY_PREFIX)) continue;
      const nk = PREFIX + k.slice(LEGACY_PREFIX.length);
      if (localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k));
    }
    localStorage.setItem(PREFIX + '__migrated', '1');
  } catch {
    /* التخزين غير متاح — لا شيء يُنقل ولا شيء يُكسر */
  }
}

export function load(key, fallback) {
  migrateOnce();
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  const raw = JSON.stringify(value);
  try {
    localStorage.setItem(PREFIX + key, raw);
  } catch {
    /* التخزين غير متاح — نتجاهل بهدوء */
  }
  mirrorStorage(PREFIX + key, raw);
}
