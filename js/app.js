/* Логика стенда: оглавление, переходы, видео, возврат по бездействию.
   Тексты и настройки — в content.js. */
(() => {
  'use strict';

  const DATA = window.STAND;
  const SLIDES = DATA.slides;
  const SET = Object.assign({ idleSeconds: 120, idleWarningSeconds: 15, videoAspect: 9 / 19.5 }, DATA.settings);
  // Для настройки: index.html?idle=0 отключает авто-возврат, ?idle=10&warn=5 ускоряет его
  const query = new URLSearchParams(location.search);
  if (query.has('idle')) SET.idleSeconds = Math.max(0, +query.get('idle') || 0);
  if (query.has('warn')) SET.idleWarningSeconds = Math.max(0, +query.get('warn') || 0);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const home = $('home');
  const tilesEl = $('tiles');
  const deck = $('deck');
  const rail = $('rail');
  const flood = $('flood');
  const idleEl = $('idle');
  const idleCount = $('idleCount');

  /* ---------- Пиктограммы: одна сетка 64×64, одна толщина линии ---------- */

  const svg = (body, cls = '') =>
    `<svg class="icon ${cls}" viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    card: svg(
      '<rect x="5" y="13" width="54" height="38" rx="8"/><path d="M5 25.5h54"/>' +
        '<circle cx="17" cy="39" r="3.4"/><circle cx="28.5" cy="39" r="3.4"/><circle cx="40" cy="39" r="3.4"/>'
    ),
    delivery: svg(
      '<path d="M32 59C30.6 59 13 43.6 13 28a19 19 0 0 1 38 0c0 15.6-17.6 31-19 31z"/>' +
        '<rect x="22" y="20.5" width="20" height="14" rx="3.2"/><path d="M22 26.5h20"/>'
    ),
    levels: svg(
      '<path d="M4 57h9.2v-8h9.2v-8h9.2v-8h9.2v-8H50v-8h10"/><path d="M55 4l4.6 4.6L55 13.2l-4.6-4.6z"/>'
    ),
    instant: svg('<path d="M36 5 13 37h17l-3 22 24-33H33.5z"/>'),
    invest: svg('<path d="M7 7v50h50"/><path d="M16 45l11-12 9 7 17-20"/><path d="M42.5 20H53v10.5"/>'),
    goal: svg(
      '<circle cx="28" cy="36" r="23"/><circle cx="28" cy="36" r="11.5"/>' +
        '<path d="M28 36 57 7"/><path d="M49 5v10h10"/>'
    ),
  };

  const UI = {
    arrow: svg('<path d="M12 32h40M36 16l16 16-16 16"/>'),
    home: svg(
      '<rect x="8" y="8" width="20" height="20" rx="5"/><rect x="36" y="8" width="20" height="20" rx="5"/>' +
        '<rect x="8" y="36" width="20" height="20" rx="5"/><rect x="36" y="36" width="20" height="20" rx="5"/>',
      'i-home'
    ),
    play: svg('<path class="solid" d="M17 9.6v44.8a3 3 0 0 0 4.6 2.5l35-22.4a3 3 0 0 0 0-5L21.600 7.100A3 3 0 0 0 17 9.600z"/>'),
    open: svg('<path d="M10 24V10h14M40 10h14v14M54 40v14H40M24 54H10V40"/>', 'i-open'),
    close: svg('<path d="M24 10v14H10M54 24H40V10M40 54V40h14M10 40h14v14"/>', 'i-close'),
  };

  /* ---------- Типографика: неразрывные пробелы ---------- */

  function typo(html) {
    return String(html)
      .replace(/(\d)\s+(?=\d{3}(?!\d))/g, '$1 ')
      .replace(/(\d)\s+(₸|\$|€|%|млн|млрд|тыс|дней|дня|день)/g, '$1 $2')
      .replace(/(млн|млрд|тыс\.?)\s+(₸|\$|€)/g, '$1 $2')
      .replace(/\s+([—–])/g, ' $1')
      .replace(/(?<=^|[\s («>])([А-Яа-яЁё]{1,2})\s+(?=\S)/g, '$1 ');
  }

  /* ---------- Сборка экранов ---------- */

  $('homeTitle').textContent = DATA.home.title;
  $('homeLead').innerHTML = typo(DATA.home.lead);
  $('homeHint').innerHTML = typo(DATA.home.hint);

  // QR-код оценки стенда: на оглавлении — в синей плашке, на слайдах — в колонке QR
  if (DATA.rate) {
    home.classList.add('has-rate');
    $('homeTitle').parentElement.insertAdjacentHTML(
      'beforeend',
      `<div class="home-rate"><img class="home-rate-img" src="${DATA.rate.image}" alt="QR-код" draggable="false">` +
        `<p class="home-rate-text"><b>${typo(DATA.rate.title)}</b>` +
        `<span class="home-rate-long">${typo(DATA.rate.homeText || DATA.rate.caption)}</span>` +
        `<span class="home-rate-short">${typo(DATA.rate.caption)}</span></p></div>`
    );
  }

  function qrCard(qr) {
    if (!qr) return '';
    return (
      `<div class="qr-card"><span class="qr-title">${typo(qr.title)}</span>` +
      `<img class="qr-img" src="${qr.image}" alt="QR-код" draggable="false">` +
      `<span class="qr-cap">${typo(qr.caption)}</span></div>`
    );
  }

  const slideEls = [];
  const railBtns = [];

  function blockHTML(block, n) {
    const leads = []
      .concat(block.lead || [])
      .map((t) => `<p>${typo(t)}</p>`)
      .join('');
    const items = (block.items || [])
      .map((item) => {
        if (typeof item === 'string') return `<li>${typo(item)}</li>`;
        const go = item.goto
          ? ` <button type="button" class="goto" data-goto="${item.goto - 1}">${typo(
              item.gotoLabel || 'Решение ' + item.goto
            )}${UI.arrow}</button>`
          : '';
        return `<li>${typo(item.text)}${go}</li>`;
      })
      .join('');
    return (
      `<article class="block"><span class="block-num">${n}</span>` +
      `<h2 class="block-title">${typo(block.title)}</h2>` +
      `<div class="block-body">${leads}${items ? `<ul>${items}</ul>` : ''}</div></article>`
    );
  }

  SLIDES.forEach((s, i) => {
    // Плитка оглавления
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile';
    tile.dataset.index = i;
    tile.style.setProperty('--i', i);
    tile.innerHTML =
      `<span class="tile-icon">${ICONS[s.icon] || ICONS.card}</span>` +
      `<span class="tile-title">${typo(s.title)}</span>` +
      `<span class="tile-foot"><span class="tile-num">Решение ${i + 1}</span>` +
      `<span class="tile-go">${UI.arrow}</span></span>`;
    tilesEl.append(tile);

    // Экран слайда
    const el = document.createElement('section');
    el.className = 'slide';
    el.dataset.index = i;
    const qr = qrCard(s.qr) + qrCard(DATA.rate);
    el.innerHTML =
      `<header class="slide-head"><div>` +
      `<p class="slide-eyebrow">${typo(s.eyebrow)}</p>` +
      `<h1 class="slide-title">${typo(s.title)}</h1></div>` +
      `<div class="slide-brand">` +
      (DATA.brand ? `<span class="slide-brand-name">${typo(DATA.brand)}</span>` : '') +
      `<img class="slide-logo" src="assets/logo.png" alt="Bereke Bank" draggable="false"></div></header>` +
      `<div class="slide-body">` +
      `<div class="blocks">${s.blocks.map((b, n) => blockHTML(b, n + 1)).join('')}</div>` +
      `<aside class="media${qr ? ' has-qr' : ''}">` +
      `<div class="stage" data-state="${s.video ? 'loading' : 'empty'}">` +
      `<div class="screen"><video muted loop playsinline preload="metadata" disablepictureinpicture></video>` +
      `<span class="progress"><i></i></span><span class="paused"><span>${UI.play}</span></span></div>` +
      `<div class="placeholder"><span class="ph-play">${UI.play}</span>` +
      `<span class="ph-title">Место для видео-прототипа</span>` +
      (s.videoNote ? `<span class="ph-note">${typo(s.videoNote)}</span>` : '') +
      (s.video ? `<code class="ph-file">${s.video}</code>` : '') +
      `</div>` +
      `<button type="button" class="expand" aria-label="Развернуть видео">${UI.open}${UI.close}</button>` +
      `</div>` +
      (qr ? `<div class="qr-col">${qr}</div>` : '') +
      `</aside></div>`;
    deck.append(el);
    slideEls.push(el);

    const stage = el.querySelector('.stage');
    const video = el.querySelector('video');
    if (s.video) {
      video.addEventListener('loadedmetadata', () => {
        if (!video.videoWidth) return void (stage.dataset.state = 'empty');
        stage.style.setProperty('--ar', (video.videoWidth / video.videoHeight).toFixed(4));
        stage.dataset.state = 'ready';
        scheduleFit();
        if (state.view === 'slide' && state.index === i) playVideo(i);
      });
      // Файла нет или формат не читается — остаётся заглушка
      video.addEventListener('error', () => {
        stage.dataset.state = 'empty';
      });
      video.src = s.video;
    }
  });

  // Нижняя навигация
  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'rail-btn rail-home';
  homeBtn.innerHTML = `${UI.home}<span>Оглавление</span>`;
  rail.append(homeBtn);
  SLIDES.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rail-btn';
    b.dataset.index = i;
    b.setAttribute('aria-label', `Решение ${i + 1}: ${s.title}`);
    b.innerHTML = `<span class="rail-num">${i + 1}</span><span class="rail-label">${typo(s.short || s.title)}</span>`;
    rail.append(b);
    railBtns.push(b);
  });

  /* ---------- Состояние и переходы ---------- */

  const state = { view: 'home', index: -1, busy: false };

  const stageOf = (i) => (slideEls[i] ? slideEls[i].querySelector('.stage') : null);
  const videoOf = (i) => (slideEls[i] ? slideEls[i].querySelector('video') : null);
  const isReady = (i) => !!stageOf(i) && stageOf(i).dataset.state === 'ready';

  function markCurrent(i) {
    railBtns.forEach((b, k) => {
      if (k === i) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  function activate(i) {
    slideEls.forEach((el, k) => el.classList.toggle('is-active', k === i));
    state.view = 'slide';
    state.index = i;
    app.dataset.view = 'slide';
    markCurrent(i);
    playVideo(i);
    armIdle();
  }

  // Части слайда появляются по очереди; dx задаёт направление при листании
  function enter(el, dx = 0) {
    if (REDUCED) return;
    const parts = [el.querySelector('.slide-head'), ...el.querySelectorAll('.block'), el.querySelector('.media')];
    parts.forEach((part, k) => {
      part.animate(
        { opacity: [0, 1], transform: [dx ? `translateX(${dx}rem)` : 'translateY(1.4rem)', 'none'] },
        { duration: 620, delay: 30 + k * 45, easing: EASE, fill: 'backwards' }
      );
    });
  }

  function homeEnter() {
    if (REDUCED) return;
    const parts = [...home.querySelectorAll('.mark'), ...tilesEl.children];
    parts.forEach((part, k) => {
      part.animate(
        { opacity: [0, 1], transform: ['translateY(1.6rem) scale(0.98)', 'none'] },
        { duration: 720, delay: 40 + k * 40, easing: EASE, fill: 'backwards' }
      );
    });
  }

  // Плитка «разливается» синим на весь экран и открывает слайд
  async function openFromHome(i, tile) {
    if (state.busy || state.view !== 'home' || !slideEls[i]) return;
    state.busy = true;
    try {
      if (tile && !REDUCED) {
        tile.classList.add('is-chosen');
        const r = tile.getBoundingClientRect();
        const W = app.clientWidth;
        const H = app.clientHeight;
        const radius = parseFloat(getComputedStyle(tile).borderTopLeftRadius) || 0;
        flood.style.opacity = '1';
        await flood.animate(
          {
            clipPath: [
              `inset(${r.top}px ${W - r.right}px ${H - r.bottom}px ${r.left}px round ${radius}px)`,
              'inset(0px 0px 0px 0px round 0px)',
            ],
          },
          { duration: 400, easing: EASE }
        ).finished;
      }
      activate(i);
      if (tile && !REDUCED) {
        enter(slideEls[i]);
        flood.style.opacity = '0';
        await flood.animate({ opacity: [1, 0] }, { duration: 340, easing: 'ease-out' }).finished;
      }
    } finally {
      flood.style.opacity = '0';
      if (tile) tile.classList.remove('is-chosen');
      state.busy = false;
    }
  }

  function go(i) {
    if (state.busy || state.view !== 'slide' || i === state.index || !slideEls[i]) return;
    const from = slideEls[state.index];
    const dir = i > state.index ? 1 : -1;
    leave(state.index);
    activate(i);
    if (REDUCED) return;
    state.busy = true;
    from.classList.add('is-leaving');
    from
      .animate(
        { opacity: [1, 0], transform: ['none', `translateX(${-dir * 2.5}rem)`] },
        { duration: 220, easing: 'ease-in' }
      )
      .finished.finally(() => {
        from.classList.remove('is-leaving');
        state.busy = false;
      });
    enter(slideEls[i], dir * 3.5);
  }

  function goHome() {
    if (state.busy || state.view !== 'slide') return;
    const from = slideEls[state.index];
    leave(state.index);
    state.view = 'home';
    state.index = -1;
    app.dataset.view = 'home';
    markCurrent(-1);
    from.classList.remove('is-active');
    armIdle();
    if (REDUCED) return;
    from.classList.add('is-leaving');
    from
      .animate({ opacity: [1, 0], transform: ['none', 'scale(0.985)'] }, { duration: 240, easing: 'ease-in' })
      .finished.finally(() => from.classList.remove('is-leaving'));
    homeEnter();
  }

  /* ---------- Видео ---------- */

  let raf = 0;

  function playVideo(i) {
    cancelAnimationFrame(raf);
    if (stageOf(i) && stageOf(i).dataset.state === 'loading') {
      // Браузер мог отложить загрузку (вкладка была в фоне): открытие слайда запускает её,
      // а дальше сработает loadedmetadata или error
      const kick = videoOf(i).play();
      if (kick) kick.catch(() => {});
      return;
    }
    if (!isReady(i)) return;
    const video = videoOf(i);
    const bar = slideEls[i].querySelector('.progress i');
    stageOf(i).classList.remove('is-paused');
    try {
      video.currentTime = 0;
    } catch (_) {}
    video.muted = true;
    const started = video.play();
    if (started) started.catch(() => {});
    const tick = () => {
      if (video.duration) bar.style.transform = `scaleX(${video.currentTime / video.duration})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function leave(i) {
    cancelAnimationFrame(raf);
    const stage = stageOf(i);
    if (!stage) return;
    videoOf(i).pause();
    stage.classList.remove('is-paused');
    setExpanded(i, false);
  }

  function togglePlay() {
    const i = state.index;
    if (state.view !== 'slide' || !isReady(i)) return;
    const video = videoOf(i);
    if (video.paused) {
      const started = video.play();
      if (started) started.catch(() => {});
      stageOf(i).classList.remove('is-paused');
    } else {
      video.pause();
      stageOf(i).classList.add('is-paused');
    }
  }

  function setExpanded(i, on) {
    const stage = stageOf(i);
    if (!stage) return;
    stage.classList.toggle('is-expanded', on);
    stage.querySelector('.expand').setAttribute('aria-label', on ? 'Свернуть видео' : 'Развернуть видео');
  }

  const isExpanded = () => state.view === 'slide' && stageOf(state.index).classList.contains('is-expanded');

  /* ---------- Возврат к оглавлению по бездействию ---------- */

  let idleTimer = 0;
  let warnTimer = 0;

  function armIdle() {
    clearTimeout(idleTimer);
    clearInterval(warnTimer);
    idleEl.hidden = true;
    if (!SET.idleSeconds || state.view !== 'slide') return;
    let ms = SET.idleSeconds * 1000;
    // Не прерываем ролик: даём досмотреть его до конца
    const i = state.index;
    if (isReady(i) && !stageOf(i).classList.contains('is-paused')) {
      const video = videoOf(i);
      if (isFinite(video.duration)) ms = Math.max(ms, (video.duration - video.currentTime + 10) * 1000);
    }
    idleTimer = setTimeout(warnIdle, ms);
  }

  function warnIdle() {
    let left = Math.max(0, Math.round(SET.idleWarningSeconds));
    if (!left) return goHome();
    idleCount.textContent = left;
    idleEl.hidden = false;
    warnTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(warnTimer);
        idleEl.hidden = true;
        goHome();
      } else {
        idleCount.textContent = left;
      }
    }, 1000);
  }

  /* ---------- Касания, свайпы, клавиатура ---------- */

  const PRESSABLE = '.tile, .rail-btn, .goto, .expand, .idle-stay';
  let pressed = null;

  document.addEventListener(
    'pointerdown',
    (e) => {
      armIdle();
      const target = e.target.closest(PRESSABLE);
      if (target) {
        pressed = target;
        target.classList.add('is-pressed');
      }
    },
    true
  );

  const release = () => {
    if (pressed) pressed.classList.remove('is-pressed');
    pressed = null;
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);

  tilesEl.addEventListener('click', (e) => {
    const tile = e.target.closest('.tile');
    if (tile) openFromHome(+tile.dataset.index, tile);
  });

  rail.addEventListener('click', (e) => {
    const btn = e.target.closest('.rail-btn');
    if (!btn) return;
    if (btn === homeBtn) goHome();
    else go(+btn.dataset.index);
  });

  let swipe = null;
  let swallowClick = false;

  deck.addEventListener('pointerdown', (e) => {
    if (e.isPrimary) swipe = { x: e.clientX, y: e.clientY, t: performance.now() };
  });

  deck.addEventListener('pointerup', (e) => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    const dt = performance.now() - swipe.t;
    swipe = null;
    const min = parseFloat(getComputedStyle(document.documentElement).fontSize) * 5;
    if (Math.abs(dx) > min && Math.abs(dx) > Math.abs(dy) * 1.8 && dt < 800) {
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 80);
      go(state.index + (dx < 0 ? 1 : -1));
    }
  });

  deck.addEventListener('click', (e) => {
    if (swallowClick) return;
    const link = e.target.closest('.goto');
    if (link) return go(+link.dataset.goto);
    if (e.target.closest('.expand')) return setExpanded(state.index, !isExpanded());
    if (e.target.closest('.screen')) togglePlay();
  });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    const onSlide = state.view === 'slide';
    if (k >= '1' && k <= String(SLIDES.length)) {
      const i = +k - 1;
      if (onSlide) go(i);
      else openFromHome(i, tilesEl.children[i]);
    } else if (k === 'Escape' || k === 'Home' || k === '0') {
      if (isExpanded()) setExpanded(state.index, false);
      else goHome();
    } else if (onSlide && (k === 'ArrowRight' || k === 'PageDown')) {
      go(state.index + 1);
    } else if (onSlide && (k === 'ArrowLeft' || k === 'PageUp')) {
      go(state.index - 1);
    } else if (onSlide && k === ' ' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      togglePlay();
    } else if (k === 'f' || k === 'F' || k === 'а' || k === 'А') {
      toggleFullscreen();
    } else {
      return;
    }
    armIdle();
  });

  /* ---------- Киоск: полный экран, запрет системных жестов, экран не гаснет ---------- */

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  }

  // Без клавиатуры: удержание логотипа на оглавлении 3 секунды
  let holdTimer = 0;
  const logo = $('homeLogo');
  logo.addEventListener('pointerdown', () => {
    holdTimer = setTimeout(toggleFullscreen, 3000);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((name) =>
    logo.addEventListener(name, () => clearTimeout(holdTimer))
  );

  ['contextmenu', 'dragstart', 'selectstart', 'gesturestart'].forEach((name) =>
    document.addEventListener(name, (e) => e.preventDefault())
  );
  document.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) e.preventDefault();
    },
    { passive: false }
  );

  async function keepAwake() {
    try {
      if ('wakeLock' in navigator) await navigator.wakeLock.request('screen');
    } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') keepAwake();
  });
  keepAwake();

  /* ---------- Подгонка под экран: ширина видео и кегль текста ---------- */

  const rootPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

  // Колонка видео — ровно по ролику: чем уже ролик, тем больше места тексту
  function layoutMedia() {
    const rem = rootPx();
    slideEls.forEach((el) => {
      const stage = el.querySelector('.stage');
      if (stage.classList.contains('is-expanded')) return;
      const height = el.querySelector('.media').clientHeight;
      const ar = parseFloat(stage.style.getPropertyValue('--ar')) || SET.videoAspect;
      const pad = 2.2 * rem;
      const width = Math.min(35 * rem, Math.max(16 * rem, (height - pad) * ar + pad));
      stage.style.setProperty('--stage-w', (width / rem).toFixed(3) + 'rem');
    });
  }

  // Самый крупный кегль, при котором карточки помещаются по высоте
  const FIT_MAX = 1.25;
  const FIT_MIN = 0.7;

  function fit() {
    const rem = rootPx();
    const found = slideEls.map((el) => {
      const blocks = el.querySelector('.blocks');
      const cards = [...blocks.children];
      // Высоту считаем по раскладке, а не по scrollHeight: тот учитывает сдвиги
      // анимации появления и во время перехода дал бы ложное «не помещается»
      const overflows = () => {
        const gap = parseFloat(getComputedStyle(blocks).rowGap) || 0;
        const used = cards.reduce((sum, card) => sum + card.offsetHeight, 0) + gap * (cards.length - 1);
        return used > blocks.clientHeight + 1;
      };
      let f = FIT_MAX;
      blocks.style.setProperty('--fit', f);
      while (overflows() && f > FIT_MIN) {
        f = +(f - 0.01).toFixed(2);
        blocks.style.setProperty('--fit', f);
      }
      return { blocks, f, wide: blocks.clientWidth >= 60 * rem };
    });
    // Слайды с одинаковой раскладкой получают один кегль — по самому плотному из них.
    // Слайд, которому тесно даже при базовом размере, уменьшается отдельно.
    [true, false].forEach((wide) => {
      const group = found.filter((item) => item.wide === wide);
      const roomy = group.filter((item) => item.f >= 1).map((item) => item.f);
      const shared = roomy.length ? Math.min(...roomy) : 1;
      group.forEach((item) => item.blocks.style.setProperty('--fit', Math.min(item.f, shared)));
    });
  }

  // То же для плиток оглавления: заголовок не должен наезжать на пиктограмму
  function fitTiles() {
    const tiles = [...tilesEl.children];
    const gap = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.6;
    const collides = () =>
      tiles.some((t) => {
        const title = t.querySelector('.tile-title');
        const icon = t.querySelector('.tile-icon');
        return title.offsetTop < icon.offsetTop + icon.offsetHeight + gap;
      });
    let f = 1;
    tilesEl.style.setProperty('--tile-fit', f);
    while (collides() && f > 0.7) {
      f = +(f - 0.03).toFixed(2);
      tilesEl.style.setProperty('--tile-fit', f);
    }
  }

  // Заголовок слайда на альбомном экране держится в одну строку: если рядом
  // с надписью и логотипом ему тесно, кегль немного уменьшается
  function fitTitles() {
    const landscape = innerWidth > innerHeight;
    slideEls.forEach((el) => {
      const title = el.querySelector('.slide-title');
      let f = 1;
      title.style.setProperty('--title-fit', f);
      if (!landscape) return;
      const wraps = () => title.offsetHeight > parseFloat(getComputedStyle(title).lineHeight) * 1.5;
      while (wraps() && f > 0.8) {
        f = +(f - 0.02).toFixed(2);
        title.style.setProperty('--title-fit', f);
      }
    });
  }

  const fitAll = () => {
    fitTitles();
    layoutMedia();
    fit();
    fitTiles();
  };

  let fitTimer = 0;
  function scheduleFit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitAll, 120);
  }
  addEventListener('resize', scheduleFit);
  fitAll();

  /* ---------- Старт ---------- */

  // index.html#3 сразу открывает третий слайд (удобно при настройке)
  const start = /^#([1-9])$/.exec(location.hash);
  if (start && slideEls[+start[1] - 1]) activate(+start[1] - 1);
  else homeEnter();
})();
