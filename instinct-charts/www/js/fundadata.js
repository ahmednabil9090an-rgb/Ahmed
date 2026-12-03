/*
 * تحميل القوائم المالية المضمَّنة (data/fundamentals.json).
 *
 * الملف يُبنى بأداة خارج التطبيق (tools/build-fundamentals.mjs) من قوائم
 * سنوية؛ فلا يحتاج التطبيق شبكةً لحساب القيمة العادلة. في النسخة المستقلة
 * يكون مضمَّنًا في الصفحة نفسها (window.__FUNDA__)، وفيما عداها يُجلب
 * من ملفات التطبيق، وهي محزومة داخل تطبيق الهاتف.
 */

let pending = null;

export function loadFundamentalsData() {
  if (!pending) {
    pending = (async () => {
      if (window.__FUNDA__) return window.__FUNDA__;
      try {
        const res = await fetch('data/fundamentals.json');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
      } catch {
        pending = null; // الفشل لا يُخزَّن فتُعاد المحاولة لاحقًا
        return null;
      }
    })();
  }
  return pending;
}
