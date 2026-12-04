/* لقطة — صفحة الترحيب: الموافقة على العمولة اختيارية وصريحة. */
const send = (type, payload = {}) => chrome.runtime.sendMessage({ type, ...payload }).then((r) => (r && r.ok ? r.data : null));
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

document.getElementById('notify').onclick = async () => {
  const ok = await chrome.permissions.request({ permissions: ['notifications'] });
  await save({ notifyEnabled: ok });
  document.getElementById('notifyDone').hidden = !ok;
};

document.querySelectorAll('input[name=theme]').forEach((r) => {
  r.onchange = async () => {
    document.documentElement.setAttribute('data-theme', r.value);
    await save({ theme: r.value });
  };
});
send('settings:get').then((s) => {
  if (!s) return;
  document.documentElement.setAttribute('data-theme', s.theme || 'auto');
  document.querySelectorAll('input[name=theme]').forEach((r) => (r.checked = r.value === (s.theme || 'auto')));
});
