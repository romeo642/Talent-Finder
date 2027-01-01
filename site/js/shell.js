/* Skills Connect app shell.
   Adds screens (Find, My ID, About) and a bottom nav on top of the existing page.
   It never removes elements or changes ids, so js/main.js keeps working. */
(function () {
  const $ = (s) => document.querySelector(s);
  const tag = (el, v) => { if (el) el.dataset.v = v; };
  const main = $('main');
  if (!main) return;

  // 1. Put each existing section on a screen
  const searchSec = $('#search-form') && $('#search-form').closest('section');
  const noticeSec = $('#sql') && $('#sql').closest('section');
  tag(searchSec, 'find');
  ['report-box', 'message-box'].forEach((id) => tag($('#' + id), 'find'));
  ['auth-card', 'apple-age', 'profile-form', 'review-box', 'admin-box', 'pay-card'].forEach((id) => tag($('#' + id), 'account'));
  ['about-finder', 'faq', 'privacy'].forEach((id) => tag($('#' + id), 'about'));
  tag(noticeSec, 'about');

  // 2. Move the share buttons from the hidden ad into the About screen
  const share = $('.ad .share');
  if (share) {
    const s = document.createElement('section');
    s.dataset.v = 'about';
    s.innerHTML = '<h2>Share Skills Connect</h2>';
    s.appendChild(share);
    main.appendChild(s);
  }

  // 3. Tuck the setup tools away at the bottom of About
  const dev = document.createElement('details');
  dev.className = 'dev';
  dev.dataset.v = 'about';
  dev.innerHTML = '<summary class="muted">Developer setup</summary>';
  const conn = $('#connect');
  const sqlBox = $('#sql') && $('#sql').closest('details');
  if (conn) dev.appendChild(conn);
  if (sqlBox) dev.appendChild(sqlBox);
  main.appendChild(dev);
    // Keep the message line (errors, "check your email") visible on every screen
  const status = $('#status');
  if (status) {
    const wrap = document.createElement('div');
    wrap.className = 'notice';
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.id = 'status-dismiss';
    dismiss.setAttribute('aria-label', 'Dismiss notice');
    dismiss.textContent = '×';
    dismiss.addEventListener('click', () => { status.hidden = true; status.textContent = ''; });
    main.prepend(wrap);
    wrap.append(status, dismiss);
    new MutationObserver(() => {
      if (!status.hidden) status.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }).observe(status, { attributes: true, attributeFilter: ['hidden'], childList: true, characterData: true, subtree: true });
  }

  // 4. Quick start: tap a trade to search it
  const form = $('#search-form');
  const q = $('#q');
  if (form && q && searchSec) {
    const skills = ['Plumber', 'Electrician', 'Carpenter', 'Welder', 'Painter', 'Gardener', 'Tailor', 'Cleaner', 'Cook', 'Home tutor'];
    const quick = document.createElement('section');
    quick.id = 'quick'; quick.className = 'sc-hero';
    quick.dataset.v = 'find'; quick.innerHTML = '<p class="sc-eyebrow">LOCAL SKILLS. REAL CONNECTIONS.</p><h2>Your skill. Their need. Connected.</h2><p class="muted">Find skilled people near you, or get found for what you do.</p><p class="sc-trade-label">Choose a trade to start your search</p><div class="chips"></div>';
    const box = quick.querySelector('.chips');
    skills.forEach((name) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name;
      b.addEventListener('click', () => {
        box.querySelectorAll('button').forEach((x) => x.classList.remove('is-on'));
        b.classList.add('is-on');
        q.value = name;
        form.requestSubmit();
        setTimeout(() => { const r = $('#results'); if (r) r.scrollIntoView({ behavior: 'smooth' }); }, 400);
      });
      box.appendChild(b);
    });
      const other = document.createElement('button');
    other.type = 'button';
    other.className = 'other';
    other.textContent = 'Other skills';
    other.addEventListener('click', () => {
      q.value = '';
      q.placeholder = 'Type any skill, e.g. mason, hairdresser, driver';
      q.scrollIntoView({ behavior: 'smooth', block: 'center' });
      q.focus();
    });
    box.appendChild(other);

     searchSec.before(quick);
  }

  // 5. Link from the sign-up checkbox to the privacy notice
  const po = $('#privacy-ok') && $('#privacy-ok').closest('label');
  if (po) {
    const a = document.createElement('button');
    a.type = 'button';
    a.className = 'secondary';
    a.style.marginTop = '8px';
    a.textContent = 'Read the privacy notice';
    a.addEventListener('click', () => { show('about'); const p = $('#privacy'); if (p) p.scrollIntoView(); });
    po.after(a);
  }

  // 6. Bottom navigation and screen switching
  const views = [['find', 'Find', '🔍'], ['account', 'My ID', '👤'], ['about', 'About', 'ℹ️']];
  const bar = document.createElement('nav');
  bar.id = 'tabbar';
  bar.setAttribute('aria-label', 'Main');
  views.forEach(([id, label, icon]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.go = id;
    b.innerHTML = '<span aria-hidden="true">' + icon + '</span>' + label;
    b.addEventListener('click', () => show(id));
    bar.appendChild(b);
  });
  document.body.appendChild(bar);
  const pill = document.createElement('span');
  pill.className = 'dock-pill';
  pill.setAttribute('aria-hidden', 'true');
  bar.prepend(pill);

  function show(v) {
    if (!views.some((x) => x[0] === v)) v = 'find';
    document.body.dataset.view = v;
    bar.querySelectorAll('button').forEach((b) => {
      if (b.dataset.go === v) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (location.hash.slice(1) !== v) history.replaceState(null, '', '#' + v);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1) || 'find');

  // 7. After the person signs in, take them to their own screen
  const authForm = $('#auth-form');
  const signOut = $('#sign-out');
  let acted = false;
  if (authForm) authForm.addEventListener('submit', () => { acted = true; });
  if (signOut) {
    new MutationObserver(() => { if (acted && !signOut.hidden) { acted = false; show('account'); } })
      .observe(signOut, { attributes: true, attributeFilter: ['hidden'] });
  }

  // 8. Install on Android, Add to Home Screen on iPhone, and offline updates
  const hdr = $('header');
  let deferred = null;
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (hdr && !standalone && localStorage.getItem('sc_install_hide') !== '1') {
    const inst = document.createElement('button');
    inst.type = 'button';
    inst.id = 'install-app';
    inst.className = 'secondary';
    inst.textContent = 'Install';
    inst.hidden = !ios;
    const slot = document.querySelector('.head-actions') || hdr;
    slot.appendChild(inst);
    const sheet = document.createElement('section');
    sheet.id = 'install-sheet';
    sheet.hidden = true;
    sheet.innerHTML = '<h2>Add Skills Connect</h2>'
      + '<p class="muted" id="install-copy"></p>'
      + '<ol id="install-steps"><li>Tap the Share button in Safari.</li><li>Tap Add to Home Screen.</li><li>Tap Add. The icon stays on your phone.</li></ol>'
      + '<div class="actions"><button type="button" id="install-go">Install</button><button type="button" id="install-later" class="secondary">Not now</button></div>';
    document.body.appendChild(sheet);
    const steps = sheet.querySelector('#install-steps');
    const go = sheet.querySelector('#install-go');
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferred = event;
      inst.hidden = false;
      steps.hidden = true;
      sheet.querySelector('#install-copy').textContent = 'Install Skills Connect so it opens like an app. Search still needs a connection.';
    });
    inst.addEventListener('click', () => {
      sheet.hidden = false;
      if (deferred) {
        steps.hidden = true;
        go.hidden = false;
        sheet.querySelector('#install-copy').textContent = 'Install Skills Connect so it opens like an app. Search still needs a connection.';
      } else {
        steps.hidden = false;
        go.hidden = true;
        sheet.querySelector('#install-copy').textContent = 'On iPhone, Safari adds the app. Chrome on Android uses the Install button when it is offered.';
      }
    });
    go.addEventListener('click', async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      inst.hidden = true;
      sheet.hidden = true;
    });
    sheet.querySelector('#install-later').addEventListener('click', () => {
      sheet.hidden = true;
      inst.hidden = true;
      localStorage.setItem('sc_install_hide', '1');
    });
  }
  const updateBar = document.createElement('div');
  updateBar.id = 'update-bar';
  updateBar.hidden = true;
  updateBar.innerHTML = '<p>A new version of Skills Connect is ready.</p><button type="button" id="update-now">Update</button>';
  document.body.appendChild(updateBar);
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) updateBar.hidden = false;
        });
      });
    }).catch(() => {});
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      location.reload();
    });
    updateBar.querySelector('#update-now').addEventListener('click', () => {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg && reg.waiting) reg.waiting.postMessage('skip-waiting');
      });
    });
  }
  const offlineStatus = $('#status');
  const markOffline = () => {
    if (!offlineStatus) return;
    if (!navigator.onLine) {
      offlineStatus.hidden = false;
      offlineStatus.textContent = 'You are offline. Saved pages stay open. Search and sign-in wait for a connection.';
    }
  };
  window.addEventListener('offline', markOffline);
  window.addEventListener('online', () => { if (offlineStatus && /offline/.test(offlineStatus.textContent)) offlineStatus.hidden = true; });
  markOffline();
})();
