/* لقطة — صفحة الترحيب: الموافقة على العمولة اختيارية وصريحة. */
const send = (type, payload = {}) =>
  chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null)).catch(() => null);
const save = (patch) => send('settings:set', { settings: { onboarded: true, ...patch } });

document.querySelectorAll('[data-aff]').forEach((b) => {
  b.onclick = async () => {
    const yes = b.dataset.aff === '1';
    await save({ affiliateEnabled: yes });
    const done = document.getElementById('affDone');
    done.hidden = false;
    done.textContent = yes ? 'شكراً لدعمك 💚' : 'تمام، بدون روابط عمولة.';
  };
});

document.getElementById('stores').onclick = async () => {
  const L = window.Laqta;
  const origins = [...Object.values(L.STORES).filter((s) => s.optional).flatMap((s) => s.origins), ...L.SA_STORES.flatMap((s) => s.origins)];
  const ok = await chrome.permissions.request({ origins });
  if (ok) await send('stores:sync');
  document.getElementById('storesDone').hidden = !ok;
};

send('settings:get').then((s) => {
  if (s) document.documentElement.setAttribute('data-theme', s.theme || 'auto');
});
