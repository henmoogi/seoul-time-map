/* 서울 건축 시간 지도 - 동작
   자료: data/buildings.json(건물), data/en.json(건물 글의 영어), data/courses.json(걷기 코스), data/questions.json(탐방 질문), data/wall.geojson(한양도성 선)
   화면 글은 js/lang.js 에 한국어·영어로 있고 _t('이름') 으로 부른다. 건물 글은 L(건물, 칸) 으로 부르면 고른 말로 나온다.
   밖으로 나가는 요청: 지도 타일·스타일·글꼴(OpenFreeMap)과 지도 라이브러리(unpkg)뿐이다. 위치 정보는 기기 밖으로 보내지 않는다.
   아티팩트판(scripts/15_build_artifact.py)은 index.html 에서 window.SEOUL_ART 를 정해 준다. 이때는 건물 자료와 도심 배경을 같은 파일 안에서 읽고 자세한 배경만 함께 올린 파일에서 덧붙이며,
   보던 상태는 주소 대신 sessionStorage 에 두며, 위치 단추를 숨긴다(아티팩트 틀에서 막혀 있음). */
(function () {
  'use strict';

  var ART = window.SEOUL_ART || null;
  var PUB = !!window.SEOUL_PUB; // 공개판(scripts/21_build_public.py). 탐방 질문 자료가 없다
  var NOW = new Date().getFullYear();
  var YMIN = 1392;
  var ERAS = [
    { k: 'joseon', from: 1392, to: 1876, w: 0.26, preset: 1800 },
    { k: 'open', from: 1876, to: 1910, w: 0.17, preset: 1905 },
    { k: 'colonial', from: 1910, to: 1945, w: 0.19, preset: 1935 },
    { k: 'postwar', from: 1945, to: 1980, w: 0.19, preset: 1975 },
    { k: 'modern', from: 1980, to: NOW, w: 0.19, preset: NOW }
  ];
  var ERA_KEYS = ['pre', 'joseon', 'open', 'colonial', 'postwar', 'modern', 'unknown'];
  var TYPES = ['궁궐', '성곽·문', '관아·공공', '종교', '학교', '주거', '상업·업무', '문화·체육', '다리·교통', '제사·사당', '정원·누정', '탑·비', '병원', '기타'];
  var HOME = [[126.9560, 37.5470], [127.0135, 37.5980]];
  // 멀리서 볼 때 이름을 먼저 붙이는 곳(누구나 아는 곳)
  var FIRST = ['khs-13-0001170000000-11', 'khs-11-0000010000000-11', 'khs-12-0000010000000-11', 'khs-13-0001220000000-11', 'khs-13-0002580000000-11', 'khs-13-0001250000000-11',
    'khs-13-0002840000000-11', 'hand-chongdokbu', 'hand-hwasin', 'khs-13-0000320000000-11', 'hand-chosensingu'];
  // 옛 지도처럼 칠하는 색. 바탕 지도(OpenFreeMap positron)의 층 이름에 맞춰 paintPaper 가 바꾼다
  var PAPER = {
    light: { land: '#efe5cf', res: '#e9ddc2', park: '#d6d9bd', wood: '#d3d6b8', water: '#a9c0bb', bld: '#e3d5b7', bo: '#d3c29c', road: '#fbf5e6', cas: '#cdbc98', minor: '#f7efdc', path: '#dccdab', rail: '#b7a37c',
      lab: '#6b5a41', halo: '#f3ead6', wall: '#2f2820', route: '#a8321f', ink: '#2a231c', paper: '#f6eedb', seal: '#a8321f', sealText: '#fff3e0', hill: '74,92,66' },
    dark: { land: '#2b241b', res: '#2f281d', park: '#333723', wood: '#303622', water: '#213d40', bld: '#3a3124', bo: '#4a3f2e', road: '#57493a', cas: '#1f1912', minor: '#453a2c', path: '#3d3427', rail: '#6b5b43',
      lab: '#c2b08c', halo: '#1f1912', wall: '#ecd9ad', route: '#e0664c', ink: '#f0e4ca', paper: '#251f17', seal: '#c04a35', sealText: '#fff3e0', hill: '168,186,140' }
  };
  var MAXB = [[126.88, 37.49], [127.10, 37.66]];
  var RANK_ZOOM = { 1: 0, 2: 0, 3: 15 }; // 2 는 멀리서는 작은 점으로 보인다

  var S = { year: NOW, ghost: false, maybe: false, q: false, today: 'all', types: {}, query: '', sel: null, selQ: null, playing: false, tab: 'places', walk: null, stop: null };
  var DATA = null, QS = null, WALL = null, map = null, byId = {}, qById = {};
  var EN = {}, WALKS = { groups: [], items: [] }, walkById = {};
  var $ = function (id) { return document.getElementById(id); };
  var isNarrow = function () { return window.matchMedia('(max-width: 899px)').matches; };
  function isDark() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark' || t === 'light') return t === 'dark';
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  var dark = isDark();
  var ink = function () { return dark ? PAPER.dark : PAPER.light; };
  var cssVar = function (n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); };
  var eraColor = function (k) { return cssVar('--era-' + k) || '#888'; };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- 한국어·영어 ---------- */
  var T = window.SEOUL_LANG, LANG = 'ko';
  function _t(k, v) {
    var s = T[LANG][k]; if (s == null) s = T.ko[k];
    return v ? s.replace(/\{(\w+)\}/g, function (m, n) { return v[n] == null ? '' : v[n]; }) : s;
  }
  var EN_KEY = { short: 'n', name: 'f', built: 'b', arch: 'a', useThen: 'ut', useNow: 'un', siteNow: 'sn', desig: 'd', summary: 's', see: 'see' };
  function L(it, k) { // 고른 말로 된 건물 글. 영어가 아직 없는 곳은 한국어를 그대로 보여 준다
    var e = LANG === 'en' && EN[it.id];
    if (e) return e[EN_KEY[k]] || '';
    return k === 'built' ? it.built.label : it[k];
  }
  function typeName(x) { return _t('type')[x] || x; }
  function when(Y) { return Y === NOW ? _t('now') : _t('yearOf', { y: Y }); }
  function pickLang() { // 주소·저장한 값 → 브라우저 언어 목록에 한국어가 있으면 한국어, 없으면 영어
    var v = null;
    try { v = localStorage.getItem('seoulmap-lang'); } catch (e) { /* 저장이 막혀 있으면 무시 */ }
    var m = /(?:^#|&)lang=(ko|en)/.exec(location.hash) || /[?&]lang=(ko|en)/.exec(location.search);
    if (m) v = m[1]; else if (location.hash === '#en') v = 'en';
    if (v === 'ko' || v === 'en') return v;
    return (navigator.languages || [navigator.language || 'ko']).some(function (x) { return /^ko/i.test(x); }) ? 'ko' : 'en';
  }
  function paintStatic() {
    document.documentElement.lang = LANG;
    document.title = _t('title');
    [['data-t', null], ['data-t-aria', 'aria-label'], ['data-t-title', 'title'], ['data-t-ph', 'placeholder']].forEach(function (p) {
      Array.prototype.forEach.call(document.querySelectorAll('[' + p[0] + ']'), function (el) {
        var s = _t(el.getAttribute(p[0]));
        if (p[1]) el.setAttribute(p[1], s); else el.textContent = s;
      });
    });
    document.documentElement.classList.toggle('en', LANG === 'en');
  }
  function setLang(l) {
    if (l === LANG) return;
    LANG = l;
    try { localStorage.setItem('seoulmap-lang', l); } catch (e) { /* 무시 */ }
    if (l === 'en' && S.q) setToggle('q', false); // 탐방 질문은 한국어 메모뿐이다
    paintStatic(); paintBands(); paintTypes(); paintLegend(); paintWalks();
    if (map) {
      map.getStyle().layers.forEach(function (x) { if (nameLayers[x.id]) map.setLayoutProperty(x.id, 'text-field', nameField()); });
      addAttr(); drawWalk();
    }
    setYear(S.year, { force: true });
    var it = S.sel && byId[S.sel];
    if ($('card').hidden) return;
    if (it) openCard(renderCard(it), $('card').className); else if (S.walk) openCard(renderWalk(walkById[S.walk]), 'walkcard'); else closeCard();
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------- 연도 눈금(구간별 비율) ---------- */
  function yearToFrac(y) {
    y = clamp(y, YMIN, NOW);
    var acc = 0;
    for (var i = 0; i < ERAS.length; i++) {
      var e = ERAS[i];
      if (y <= e.to || i === ERAS.length - 1) return acc + e.w * clamp((y - e.from) / Math.max(1, e.to - e.from), 0, 1);
      acc += e.w;
    }
    return 1;
  }
  function fracToYear(f) {
    f = clamp(f, 0, 1);
    var acc = 0;
    for (var i = 0; i < ERAS.length; i++) {
      var e = ERAS[i];
      if (f <= acc + e.w || i === ERAS.length - 1) return Math.round(e.from + (f - acc) / e.w * (e.to - e.from));
      acc += e.w;
    }
    return NOW;
  }
  function eraAt(y) {
    for (var i = ERAS.length - 1; i >= 0; i--) if (y >= ERAS[i].from) return ERAS[i];
    return ERAS[0];
  }

  /* ---------- 그 해의 상태 ----------
     spans: [가장 이른 해 a, 확실히 있던 첫 해 b, 확실히 있던 마지막 해 c, 확실히 없어진 해 d] (c,d 가 null 이면 지금도 있음)
     on: 확실히 있음 / maybe: 있었는지 불확실 / ghost: 전에 있었으나 그 해에는 없음 / none: 아직 짓기 전 */
  function stateAt(it, Y) {
    var maybe = false, before = false;
    for (var i = 0; i < it.spans.length; i++) {
      var s = it.spans[i], a = s[0] == null ? s[1] : s[0], b = s[1], c = s[2], d = s[3];
      if (Y >= b && (c == null || Y < c)) return 'on';
      if ((Y >= a && Y < b) || (c != null && Y >= c && Y < d)) maybe = true;
      if (Y >= a) before = true;
    }
    if (maybe) return 'maybe';
    return before ? 'ghost' : 'none';
  }
  function posAt(it, Y) {
    if (it.places) {
      for (var i = 0; i < it.places.length; i++) {
        var p = it.places[i];
        if (Y >= p.from && Y < p.to) return { lon: p.lon, lat: p.lat, label: p.label, i: i };
      }
    }
    return { lon: it.lon, lat: it.lat, label: null };
  }
  function pinKind(it, st) { return st === 'on' ? (it.today === 'gone' ? 'lost' : 'on') : st; }

  /* ---------- 핀 그림 ---------- */
  function drawPin(color, kind) { // 네모 핀. 채움 = 지금도 있음, 빈 네모 = 지금은 없음, 점선 = 그 해에는 없음, 물음표 = 불확실
    var px = 2, size = 26 * px, c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), m = size / 2, paper = ink().paper;
    var box = function (w) { var a = w * px, x = m - a / 2; g.beginPath(); if (g.roundRect) g.roundRect(x, x, a, a, 1.6 * px); else g.rect(x, x, a, a); };
    if (kind === 'on') {
      box(18); g.fillStyle = paper; g.fill(); box(14); g.fillStyle = color; g.fill();
    } else if (kind === 'lost') {
      box(18); g.fillStyle = paper; g.fill(); box(12); g.lineWidth = 2.6 * px; g.strokeStyle = color; g.stroke();
    } else if (kind === 'ghost') {
      box(16); g.fillStyle = paper; g.globalAlpha = 0.6; g.fill(); g.globalAlpha = 0.9;
      box(12.5); g.setLineDash([2.6 * px, 2 * px]); g.lineWidth = 1.7 * px; g.strokeStyle = color; g.stroke();
    } else if (kind === 'maybe') {
      box(19); g.fillStyle = paper; g.globalAlpha = 0.9; g.fill(); g.globalAlpha = 0.24; box(15); g.fillStyle = color; g.fill();
      g.globalAlpha = 1; g.setLineDash([1.2 * px, 2.2 * px]); g.lineCap = 'round'; g.lineWidth = 1.7 * px; g.strokeStyle = color; g.stroke();
      g.setLineDash([]); g.fillStyle = color; g.font = 'bold ' + (11 * px) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('?', m, m + 0.6 * px);
    }
    return g.getImageData(0, 0, size, size);
  }
  function drawQ() {
    var px = 2, size = 28 * px, c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d');
    var x = 4 * px, y = 3 * px, w = 20 * px, h = 17 * px, r = 4 * px;
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + 9 * px, y + h); g.lineTo(x + 4 * px, y + h + 5 * px); g.lineTo(x + 5 * px, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
    g.fillStyle = '#2f4858'; g.fill(); g.lineWidth = 1.6 * px; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold ' + (12 * px) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', x + w / 2, y + h / 2 + 0.5 * px);
    return g.getImageData(0, 0, size, size);
  }

  /* ---------- 바탕 지도 ---------- */
  var nameLayers = {};
  function nameField() {
    return LANG === 'en' ? ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']] : ['coalesce', ['get', 'name:ko'], ['get', 'name:nonlatin'], ['get', 'name']];
  }
  function labelNames(st) {
    st.layers.forEach(function (l) {
      if (l.type === 'symbol' && l.layout && l.layout['text-field'] && JSON.stringify(l.layout['text-field']).indexOf('name') >= 0) {
        nameLayers[l.id] = 1; l.layout['text-field'] = nameField();
      }
      // 화면 한가운데 큰 '서울특별시' 글자는 핀을 가리므로 끈다.
      if (/^label_(city|state|country)/.test(l.id)) { l.layout = l.layout || {}; l.layout.visibility = 'none'; }
      // 도로 번호 방패: 번호 없는 도로에서 나는 경고를 막는다(값이 있을 때만 비교).
      if (Array.isArray(l.filter) && l.filter[0] === 'all' && JSON.stringify(l.filter).indexOf('ref_length') >= 0) {
        l.filter = ['all', ['has', 'ref_length']].concat(l.filter.slice(1));
      }
    });
  }
  /* 바탕 지도를 옛 지도 색으로 칠하고, 숲에는 산봉우리 무늬를 얹는다. 글자는 이 기기의 글꼴로 그리게 해서(glyphs 를 뺌) 건물 이름에 명조를 쓴다. */
  function paintPaper(st) {
    var p = ink(), wood = null, out = [];
    delete st.glyphs;
    st.layers.forEach(function (l) {
      var i = l.id, a = l.paint = l.paint || {};
      if (/shield|airport|^label_|road_oneway/.test(i)) { l.layout = l.layout || {}; l.layout.visibility = 'none'; }
      if (l.type === 'symbol' && l.layout && l.layout['text-field']) l.layout['text-font'] = ['Pretendard', 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR'];
      if (l.type === 'symbol') { a['text-color'] = /water/.test(i) ? (dark ? '#8fb3b2' : '#4d706c') : p.lab; a['text-halo-color'] = p.halo; a['text-halo-width'] = 1.4; }
      else if (i === 'background') a['background-color'] = p.land;
      else if (i === 'park') { a['fill-color'] = p.park; delete a['fill-outline-color']; }
      else if (i === 'water') a['fill-color'] = p.water;
      else if (i === 'landuse_residential') { a['fill-color'] = p.res; a['fill-opacity'] = 0.8; }
      else if (i === 'landcover_wood') { a['fill-color'] = p.wood; a['fill-opacity'] = 1; wood = l; }
      else if (i === 'waterway') a['line-color'] = p.water;
      else if (i === 'building') { a['fill-color'] = p.bld; a['fill-outline-color'] = p.bo; }
      else if (/^road_/.test(i)) a[l.type === 'fill' ? 'fill-color' : 'line-color'] = p.land;
      else if (/^railway.*dashline/.test(i)) a['line-color'] = p.land;
      else if (/^railway/.test(i)) a['line-color'] = p.rail;
      else if (/^(highway|tunnel)/.test(i) && l.type === 'line') a['line-color'] = /casing/.test(i) ? p.cas : /path/.test(i) ? p.path : /minor/.test(i) ? p.minor : p.road;
      else if (/^boundary/.test(i)) a['line-color'] = p.cas;
      out.push(l);
      if (wood === l) out.push({ id: 'hills', type: 'fill', source: l.source, 'source-layer': l['source-layer'], filter: l.filter, paint: { 'fill-pattern': 'hill' } });
    });
    st.layers = out;
    return st;
  }
  function drawHill() {
    var c = document.createElement('canvas'); c.width = 176; c.height = 112;
    var g = c.getContext('2d'); g.lineCap = 'round';
    [[44, 50, 34, 34, 0.62], [132, 106, 36, 38, 0.62], [92, 46, 17, 16, 0.4], [4, 104, 18, 17, 0.4], [180, 104, 18, 17, 0.4]].forEach(function (q) {
      var a = q[0], b = q[1], w = q[2], h = q[3];
      g.strokeStyle = 'rgba(' + ink().hill + ',' + q[4] + ')'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(a - w, b);
      g.quadraticCurveTo(a - w * 0.45, b - h * 0.72, a, b - h); g.quadraticCurveTo(a + w * 0.5, b - h * 0.6, a + w, b); g.stroke();
      g.lineWidth = 1.3;
      for (var i = 1; i < 5; i++) { var y = b - h * (1 - i / 5) * 0.82; g.beginPath(); g.moveTo(a + w * (i / 5) * 0.9, y); g.lineTo(a + w * (i / 5) * 0.72, y + h * 0.34); g.stroke(); }
    });
    return g.getImageData(0, 0, 176, 112);
  }
  function artFonts() { // 아티팩트판은 글꼴도 페이지 안에 들어 있다. 글꼴 주소가 막힌 틀에서도 되게 바로 넣는다
    if (!window.FontFace || !document.fonts) return;
    JSON.parse($('d-fonts').textContent).forEach(function (f) {
      var bin = atob(f.d), a = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      try { document.fonts.add(new FontFace(f.f, a.buffer, { weight: String(f.w) })); } catch (e) { /* 기기 글꼴로 */ }
    });
    $('d-fonts').remove();
  }
  /* 지도 위 이름과 번호에 쓰는 글꼴을 먼저 불러 둔다. 늦으면(2.5초) 기기 글꼴로 먼저 그리고, 글꼴이 오면 다시 그린다. */
  function loadFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var seen = {}, s = '';
    DATA.items.forEach(function (it) { (it.short + (EN[it.id] ? EN[it.id].n : '')).split('').forEach(function (ch) { if (!seen[ch]) { seen[ch] = 1; s += ch; } }); });
    var late = false, all = Promise.all([document.fonts.load('700 16px "Gowun Batang"', s), document.fonts.load('400 16px "Song Myung"', '0123456789')])
      .then(function () { if (late) refont(); }, function () { /* 기기 글꼴로 */ });
    return Promise.race([all, new Promise(function (ok) { setTimeout(function () { late = true; ok(); }, 2500); })]);
  }
  function refont() { // 지도는 한 번 그린 글자를 기억하므로, 글꼴 이름 묶음을 바꿔 새로 그리게 한다
    if (!map || !map.getLayer('stops-pin')) { setTimeout(refont, 600); return; }
    ['labels-r1', 'labels-r2', 'labels-r3', 'q-pins', 'pins-sel', 'stops-label'].forEach(function (l) { map.setLayoutProperty(l, 'text-font', map.getLayoutProperty(l, 'text-font').concat(['sans-serif'])); });
    map.listImages().forEach(function (k) { if (/^num/.test(k)) map.removeImage(k); });
    drawWalk();
  }
  function rasterFallback() {
    return {
      version: 8,
      sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.75, 'raster-opacity': dark ? 0.35 : 0.7 } }]
    };
  }
  /* 아티팩트판의 배경 지도. 도심은 페이지 안에 든 조각(ART.tiles)으로 바로 그리고, 크게 키운 화면(14배율)과 바깥쪽은 함께 올린 묶음 파일로 자세히 그린다.
     폰 앱처럼 딸린 파일을 못 읽는 곳에서는 페이지 안의 조각만 쓴다. 묶는 방법은 15_build_artifact.py 의 pack_name 과 같다. */
  var packs = {};
  function getPack(name, left) { // 걸으며 보다가 연결이 잠깐 끊겨도 배경이 비지 않게 다시 받는다
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 9000);
    return fetch(ART.base + name + '.json', { signal: ctl.signal }).then(function (r) {
      if (!r.ok) throw new Error('map ' + r.status);
      return r.json();
    }).then(function (o) { clearTimeout(timer); ART.fileOk = true; return o; }, function (e) {
      clearTimeout(timer);
      if (!left || ART.noFiles) throw e;
      return new Promise(function (ok) { setTimeout(ok, 800); }).then(function () { return getPack(name, left - 1); });
    });
  }
  function unpack(b64) {
    var bin = atob(b64), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()
      .then(function (buf) { return { data: buf }; });
  }
  function packTile(params) {
    var key = params.url.replace('pack://', ''), v = key.split('-').map(Number), inl = ART.tiles[key];
    if (inl && (v[0] < 14 || ART.noFiles)) return unpack(inl);
    if (ART.noFiles) return Promise.reject(new Error('no tile')); // 오류로 두면 한 단계 작은 배율의 배경이 그대로 남는다
    var name = v[0] <= 11 ? 'low' : v[0] + '-' + (v[1] >> 1) + '-' + (v[2] >> 1);
    if (!packs[name]) packs[name] = getPack(name, 2).catch(function (e) { delete packs[name]; if (!ART.fileOk) ART.noFiles = true; throw e; });
    return packs[name].then(function (p) { if (!p[key]) throw new Error('no tile'); return unpack(p[key]); })
      .catch(function (e) { if (inl) return unpack(inl); throw e; });
  }
  /* 폰 Claude 앱은 페이지를 내용 높이만큼 늘어나는 틀에 넣는다. 화면에 꽉 차는 지도는 내용 높이가 0 이 되어 안 보이므로 높이를 직접 정한다. */
  function fitHeight() {
    var ih = window.innerHeight, sh = (window.screen && window.screen.availHeight) || 800;
    var h = ih >= 480 && ih <= sh ? ih : clamp(sh - 180, 560, 1100);
    document.documentElement.style.setProperty('--app-h', h + 'px');
  }
  function loadStyle() {
    if (ART) {
      if (!ART.proto) { maplibregl.addProtocol('pack', packTile); ART.proto = true; }
      var st = JSON.parse(JSON.stringify(ART.styles.light));
      labelNames(st);
      return Promise.resolve(paintPaper(st));
    }
    var url = 'https://tiles.openfreemap.org/styles/positron';
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('style ' + r.status);
      return r.json();
    }).then(function (st) { labelNames(st); return paintPaper(st); }).catch(function () {
      clearTimeout(timer);
      toast(_t('mapFail'));
      return rasterFallback();
    });
  }

  function mapPadding() { // #map 은 오른쪽 띠를 뺀 자리다
    var card = $('card'), open = !card.hidden, H = $('frame').offsetHeight;
    if (isNarrow()) {
      var top = S.walk ? 86 : 72, bottom = open ? Math.min(card.offsetHeight, H * 0.47) + 14 : $('slip').offsetHeight + 26;
      return { top: top, left: 16, right: 26, bottom: Math.min(bottom, H - top - 110) }; // 지도가 보이는 자리를 적어도 110px 남긴다
    }
    var sheet = open ? card.offsetWidth : $('panel').classList.contains('open') ? $('panel').offsetWidth : 0;
    return { top: sheet ? 44 : 92, left: sheet + 40, right: 88, bottom: 44 };
  }
  /* 종이(목록, 카드)가 열렸는지를 화면 꾸밈에 알린다 */
  function syncSheet() {
    var card = $('card'), f = $('frame'), open = !card.hidden, root = document.documentElement.style;
    f.classList.toggle('sheet', open || (!isNarrow() && $('panel').classList.contains('open')));
    f.classList.toggle('walk', open && card.classList.contains('walkcard'));
    if (!card.classList.contains('tall')) root.setProperty('--card-h', (open && isNarrow() ? card.offsetHeight : 0) + 'px');
    root.setProperty('--slip-h', $('slip').offsetHeight + 'px');
    if (map && open !== S.sheetOpen) { S.sheetOpen = open; foldAttr(); } // 종이가 열리면 지도 자료 표시를 단추로 접는다
    layoutEras();
  }
  function openPanel(k, focus) {
    var was = $('panel').classList.contains('open');
    setTab(k); $('panel').classList.add('open'); syncSheet();
    if (!was) slideMap(-1);
    if (focus && !isNarrow()) $('q').focus({ preventScroll: true });
  }
  function closePanel() {
    if (!$('panel').classList.contains('open')) return;
    $('panel').classList.remove('open'); syncSheet(); slideMap(1);
  }
  function slideMap(d) { // 넓은 화면에서 목록이 열리면 가려지는 만큼 지도를 옆으로 민다
    if (map && !isNarrow() && $('card').hidden) map.panBy([d * $('panel').offsetWidth / 2, 0], { duration: 350 });
  }

  var attrCtl = null;
  function addAttr() { // 지도 자료 표시. 말을 바꾸면 다시 붙인다
    if (attrCtl) { try { map.removeControl(attrCtl); } catch (e) { /* 지도를 새로 만든 뒤면 이미 없다 */ } }
    attrCtl = new maplibregl.AttributionControl({ compact: true, customAttribution: _t('attr') });
    map.addControl(attrCtl, isNarrow() ? 'bottom-left' : 'bottom-right'); // 폰에서는 연도 꼬리표가 가리지 않게 왼쪽에
    foldAttr();
  }
  function foldAttr() { // 자리가 넉넉한 화면에서만 지도 자료를 펼쳐 둔다. 접어도 단추로 볼 수 있다
    if (window.innerWidth < 1240 || S.sheetOpen) { var at = document.querySelector('.maplibregl-ctrl-attrib'); if (at) at.classList.remove('maplibregl-compact-show'); }
  }
  function initMap(style) {
    map = new maplibregl.Map({
      container: 'map', style: style, attributionControl: false, maxBounds: MAXB, minZoom: 11, maxZoom: 19,
      bounds: HOME, fitBoundsOptions: { padding: mapPadding() }, dragRotate: false, pitchWithRotate: false, touchPitch: false, localIdeographFontFamily: ''
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    addAttr();
    // 바탕 타일을 다 받기 전에(스타일만 준비되면) 핀부터 올린다.
    map.once('style.load', function () {
      ERA_KEYS.forEach(function (k) {
        ['on', 'lost', 'ghost', 'maybe'].forEach(function (kind) {
          map.addImage(k + '-' + kind, drawPin(eraColor(k), kind), { pixelRatio: 2 });
        });
      });
      map.addImage('q-note', drawQ(), { pixelRatio: 2 });
      if (!map.hasImage('hill')) map.addImage('hill', drawHill(), { pixelRatio: 2 });
      var empty = { type: 'FeatureCollection', features: [] };
      map.addSource('wall', { type: 'geojson', data: WALL });
      map.addSource('pins', { type: 'geojson', data: empty });
      map.addSource('qs', { type: 'geojson', data: empty });
      map.addSource('sel', { type: 'geojson', data: empty });
      map.addSource('me', { type: 'geojson', data: empty });
      map.addSource('route', { type: 'geojson', data: empty });
      map.addSource('stops', { type: 'geojson', data: empty });

      var C = ink(), SERIF = ['Gowun Batang Bold', 'Gowun Batang', 'Nanum Myeongjo', 'AppleMyungjo', 'Batang', 'serif']; // 첫 이름의 Bold 가 굵기를 정한다
      map.addLayer({ id: 'wall-casing', type: 'line', source: 'wall', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.halo, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 9], 'line-opacity': 0.9 } });
      map.addLayer({ id: 'wall-line', type: 'line', source: 'wall', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.wall, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.4, 13.5, 3.2, 16, 5] } });

      map.addLayer({ id: 'me-acc', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 7, 'circle-color': '#1a73e8', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });

      var rl = { 'line-cap': 'round', 'line-join': 'round' };
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: rl, paint: { 'line-color': C.halo, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 11], 'line-opacity': 0.9 } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: rl, filter: ['==', ['get', 'next'], 0],
        paint: { 'line-color': C.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.8, 16, 5.2], 'line-dasharray': [0.1, 1.9] } });
      map.addLayer({ id: 'route-next', type: 'line', source: 'route', layout: rl, filter: ['==', ['get', 'next'], 1],
        paint: { 'line-color': C.route, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.2, 16, 6] } });

      map.addLayer({ id: 'sel-halo', type: 'circle', source: 'sel',
        paint: { 'circle-radius': 23, 'circle-color': C.route, 'circle-opacity': 0.08, 'circle-stroke-color': C.route, 'circle-stroke-width': 2.2 } });

      var textColor = C.ink, haloColor = C.paper;
      [3, 2, 1].forEach(function (r) {
        map.addLayer({ id: 'pins-r' + r, type: 'symbol', source: 'pins', minzoom: RANK_ZOOM[r], filter: ['==', ['get', 'rank'], r],
          layout: { 'icon-image': ['get', 'icon'], 'icon-size': r === 1 ? ['interpolate', ['linear'], ['zoom'], 11.5, 0.78, 13, 1] : r === 2 ? ['interpolate', ['linear'], ['zoom'], 11.5, 0.36, 13, 0.52, 14.4, 0.84] : 0.72, 'icon-allow-overlap': true, 'icon-ignore-placement': true,
            'symbol-sort-key': ['get', 'sort'] } });
      });
      [3, 2, 1].forEach(function (r) {
        map.addLayer({ id: 'labels-r' + r, type: 'symbol', source: 'pins', minzoom: r === 1 ? 11 : r === 2 ? 14 : 15.3, filter: ['==', ['get', 'rank'], r],
          layout: { 'text-field': ['get', 'short'], 'text-font': SERIF, 'text-size': r === 1 ? ['interpolate', ['linear'], ['zoom'], 12, 13, 13.2, 14.5] : 13.5,
            'text-anchor': 'top', 'text-offset': [0, 0.72], 'text-max-width': 9, 'text-line-height': 1.15, 'text-padding': 3, 'symbol-sort-key': ['get', 'lb'] },
          paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 1.8,
            'text-opacity': ['case', ['==', ['get', 'sort'], 1], 1, 0.72] } });
      });
      map.addLayer({ id: 'q-pins', type: 'symbol', source: 'qs',
        layout: { 'icon-image': 'q-note', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-offset': [16, -22],
          'text-field': ['step', ['zoom'], '', 14, ['get', 'title']], 'text-font': SERIF, 'text-size': 13, 'text-anchor': 'left', 'text-offset': [2.2, -1.5], 'text-optional': true },
        paint: { 'text-color': dark ? '#cfe3ee' : '#2f4858', 'text-halo-color': haloColor, 'text-halo-width': 1.6 } });
      map.addLayer({ id: 'pins-sel', type: 'symbol', source: 'sel', filter: ['has', 'icon'],
        layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.35, 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'text-field': ['get', 'short'], 'text-font': SERIF, 'text-size': 17, 'text-anchor': 'top', 'text-offset': [0, 1.45], 'text-max-width': 9, 'text-allow-overlap': true },
        paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 2.2 } });
      map.addLayer({ id: 'stops-label', type: 'symbol', source: 'stops',
        layout: { 'symbol-sort-key': ['-', 0, ['get', 'sort']],
          'text-field': ['get', 'short'], 'text-font': SERIF, 'text-size': 14, 'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'], 'text-radial-offset': ['case', ['==', ['get', 'sort'], 100], 1.8, 1.28], 'text-max-width': 11, 'text-line-height': 1.15, 'text-padding': 1 },
        paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 1.8 } });
      map.addLayer({ id: 'stops-pin', type: 'symbol', source: 'stops',
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-padding': 0, 'symbol-sort-key': ['get', 'sort'] } });

      foldAttr();
      map.on('click', onMapClick);
      map.on('mousemove', function (e) {
        var f = hitFeatures(e.point, 6);
        map.getCanvas().style.cursor = f.length ? 'pointer' : '';
      });
      ready();
    });
    // 바탕 스타일이 가리키는 그림이 없을 때(어두운 스타일의 무늬 등) 빈 그림으로 채워 경고를 막는다.
    map.on('styleimagemissing', function (e) {
      if (!map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
    });
    if (ART) map.on('error', function () { /* 배경 조각 하나를 못 받아도 핀과 카드는 그대로 쓴다 */ });
    window.__map = map; // 시험·점검용
  }

  var HIT_LAYERS = ['stops-pin', 'stops-label', 'pins-r1', 'pins-r2', 'pins-r3', 'pins-sel', 'q-pins'];
  function hitFeatures(pt, tol) {
    var layers = HIT_LAYERS.filter(function (l) { return map.getLayer(l); });
    var fs = map.queryRenderedFeatures([[pt.x - tol, pt.y - tol], [pt.x + tol, pt.y + tol]], { layers: layers });
    var seen = {}, out = [];
    fs.forEach(function (f) {
      var id = f.properties.id;
      if (!id || seen[id]) return;
      seen[id] = 1;
      var p = map.project(f.geometry.coordinates);
      var off = f.layer.id === 'q-pins' ? { x: 8, y: -11 } : { x: 0, y: 0 };
      out.push({ id: id, q: f.layer.id === 'q-pins', d: Math.hypot(p.x + off.x - pt.x, p.y + off.y - pt.y) });
    });
    out.sort(function (a, b) { return a.d - b.d; });
    return out;
  }
  function onMapClick(e) {
    var hits = hitFeatures(e.point, isNarrow() ? 16 : 11);
    if (map.getZoom() < 13.6) { var big = hits.filter(function (h) { return h.q || isStop(h.id) || byId[h.id].rank === 1; }); if (big.length) hits = big; }
    if (!hits.length) { if (!isNarrow()) return; closeCard(); return; }
    var st = hits.filter(function (h) { return isStop(h.id); })[0];
    if (st) { select(st.id); return; } // 코스에서는 번호 핀이 먼저다
    var near = hits.filter(function (h) { return h.d - hits[0].d < 9; });
    if (near.length === 1) { near[0].q ? selectQ(near[0].id) : select(near[0].id, { fromMap: true }); return; }
    showPicker(near);
  }

  /* ---------- 계산과 그리기 ---------- */
  function passFilters(it) {
    if (S.today !== 'all' && it.today !== S.today) return false;
    var keys = Object.keys(S.types);
    if (keys.length && !S.types[it.type]) return false;
    return true;
  }
  function compute() {
    var Y = S.year, feats = [], nOn = 0, nLost = 0, nGhost = 0, nMaybe = 0, vis = [];
    DATA.items.forEach(function (it) {
      var st = stateAt(it, Y);
      it._st = st;
      if (st === 'on') { nOn++; if (it.today === 'gone') nLost++; }
      else if (st === 'ghost') nGhost++;
      else if (st === 'maybe') nMaybe++;
      var show = (st === 'on' || (st === 'maybe' && S.maybe) || (st === 'ghost' && S.ghost)) && passFilters(it);
      it._vis = show;
      if (!show) return;
      vis.push(it);
      var p = posAt(it, Y), kind = pinKind(it, st);
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        properties: { id: it.id, short: it.id === S.sel ? '' : L(it, 'short').length > 14 ? plain(L(it, 'short')) : L(it, 'short'), rank: it.rank, icon: it.era + '-' + kind, sort: (kind === 'on' || kind === 'lost') ? 1 : 0,
          lb: FIRST.indexOf(it.id) >= 0 ? FIRST.indexOf(it.id) : ((kind === 'on' || kind === 'lost') ? 20 : 60) + it.short.length } });
    });
    S.counts = { on: nOn, lost: nLost, ghost: nGhost, maybe: nMaybe };
    S.visible = vis;
    if (map && map.getSource('pins')) {
      map.getSource('pins').setData({ type: 'FeatureCollection', features: feats });
      var wallVis = Y >= 1396 ? 'visible' : 'none';
      map.setLayoutProperty('wall-line', 'visibility', wallVis);
      map.setLayoutProperty('wall-casing', 'visibility', wallVis);
      updateSel();
    }
  }
  function updateSel() {
    if (!map || !map.getSource('sel')) return;
    var feats = [];
    if (S.sel && byId[S.sel]) {
      var it = byId[S.sel], st = stateAt(it, S.year), p = posAt(it, S.year);
      var props = { id: it.id, short: L(it, 'short'), icon: it.era + '-' + (st === 'none' ? 'ghost' : pinKind(it, st)) };
      if (!isStop(it.id)) feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: props });
    } else if (S.selQ && qById[S.selQ] && qById[S.selQ].lat) {
      var q = qById[S.selQ];
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [q.lon, q.lat] }, properties: {} });
    }
    map.getSource('sel').setData({ type: 'FeatureCollection', features: feats });
  }
  function updateQ() {
    if (!map || !map.getSource('qs')) return;
    var feats = [];
    if (S.q) QS.items.forEach(function (q) {
      if (q.lat == null) return;
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [q.lon, q.lat] }, properties: { id: q.id, title: q.title } });
    });
    map.getSource('qs').setData({ type: 'FeatureCollection', features: feats });
  }

  /* ---------- 연도 띠 ---------- */
  var listTimer = 0, hashTimer = 0;
  function setYear(y, opt) {
    opt = opt || {};
    y = clamp(Math.round(y), YMIN, NOW);
    S.year = y;
    var inp = $('yearInput');
    if (document.activeElement !== inp || opt.force) inp.value = y;
    $('thumb').style.top = (yearToFrac(y) * 100) + '%';
    var tk = $('track');
    tk.setAttribute('aria-valuenow', y);
    tk.setAttribute('aria-valuetext', _t(y === NOW ? 'todayYear' : 'yearOf', { y: y }));
    var e = eraAt(y), el = $('eraLabel');
    el.textContent = y === NOW ? _t('today') : _t('era')[e.k];
    el.style.setProperty('--c', eraColor(e.k));
    layoutEras();
    compute();
    var c = S.counts;
    $('countLabel').innerHTML = y === NOW ? _t('slipNow', { a: c.on, b: c.ghost }) : _t(c.lost ? 'slipThen' : 'slipThen0', { y: y, a: c.on, b: c.lost });
    clearTimeout(listTimer);
    listTimer = setTimeout(function () { renderList(); refreshCardNow(); }, 30);
    clearTimeout(hashTimer);
    hashTimer = setTimeout(writeHash, 250);
  }
  function paintBands() {
    var acc = 0;
    $('bands').innerHTML = ERAS.map(function (e) {
      var s = '<div style="top:' + (acc * 100) + '%;height:calc(' + (e.w * 100) + '% - 2px);--c:' + eraColor(e.k) + '">' + esc(_t('band')[e.k] || _t('era')[e.k]) + '</div>'; acc += e.w; return s;
    }).join('');
    $('eraChips').innerHTML = ERAS.map(function (e) {
      return '<button class="chip" data-k="' + e.k + '" data-y="' + e.preset + '" title="' + esc(_t('era')[e.k]) + ' ' + e.from + '-' + (e.to === NOW ? _t('today') : e.to) + '"><small>' + e.from + '</small>' + esc(_t('band')[e.k] || _t('era')[e.k]) + '</button>';
    }).join('');
    layoutEras();
  }
  /* 시대 이름을 연표 옆에 놓는다. 연도 꼬리표와 겹치면 아래로 밀고, 밀 자리가 없으면 숨긴다. */
  function layoutEras() {
    var H = $('track').offsetHeight, y = yearToFrac(S.year) * H, half = 24, acc = 0;
    Array.prototype.forEach.call($('eraChips').children, function (c, i) {
      var a = acc * H, b = (acc + ERAS[i].w) * H, h = c.offsetHeight || 36, off = false; acc += ERAS[i].w;
      if (a < y + half && a + h > y - half) { a = y + half + 1; off = a + h > b + 2; }
      c.style.top = a.toFixed(1) + 'px'; c.classList.toggle('off', off);
    });
  }
  function buildTimebar() {
    $('track').setAttribute('aria-valuemax', NOW);
    var inp = $('yearInput');
    paintBands();
    $('eraChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('.chip');
      if (b) { stopPlay(); setYear(+b.getAttribute('data-y'), { force: true }); }
    });
    var track = $('track'), thumb = $('thumb'), drag = null; // drag = { y0: 누른 자리, off: 꼬리표를 잡은 자리와 가운데의 차이, moved }
    function yearFrom(clientY, off) {
      var r = track.getBoundingClientRect();
      setYear(fracToYear((clientY - off - r.top) / r.height), { force: true });
    }
    [track, thumb].forEach(function (el) {
      el.addEventListener('pointerdown', function (ev) {
        if (ev.button) return;
        stopPlay();
        var r = thumb.getBoundingClientRect();
        drag = { y0: ev.clientY, off: el === thumb ? ev.clientY - (r.top + r.height / 2) : 0, moved: el === track, tag: el === thumb };
        try { el.setPointerCapture(ev.pointerId); } catch (e) { /* 무시 */ }
        if (el === track) { yearFrom(ev.clientY, 0); track.focus({ preventScroll: true }); }
        ev.preventDefault();
      });
      el.addEventListener('pointermove', function (ev) {
        if (!drag) return;
        if (!drag.moved && Math.abs(ev.clientY - drag.y0) < 4) return;
        drag.moved = true; if (document.activeElement === inp) inp.blur();
        yearFrom(ev.clientY, drag.off);
      });
      el.addEventListener('pointerup', function () { if (drag && drag.tag && !drag.moved) inp.focus({ preventScroll: true }); drag = null; }); // 꼬리표를 끌지 않고 누르기만 하면 연도를 적을 수 있다
      ['pointercancel', 'lostpointercapture'].forEach(function (n) { el.addEventListener(n, function () { drag = null; }); });
    });
    thumb.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    track.addEventListener('keydown', function (ev) {
      var d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[ev.key];
      if (d) { stopPlay(); setYear(S.year + d, { force: true }); ev.preventDefault(); }
      else if (ev.key === 'Home') { setYear(YMIN, { force: true }); ev.preventDefault(); }
      else if (ev.key === 'End') { setYear(NOW, { force: true }); ev.preventDefault(); }
    });
    [['stepB1', -1], ['stepF1', 1]].forEach(function (p) {
      var b = $(p[0]), rep = 0, wait = 0;
      var go = function () { stopPlay(); setYear(S.year + p[1], { force: true }); };
      b.addEventListener('click', function (ev) { if (ev.detail === 0) go(); });
      b.addEventListener('pointerdown', function () { go(); wait = setTimeout(function () { rep = setInterval(go, 90); }, 420); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) {
        b.addEventListener(n, function () { clearTimeout(wait); clearInterval(rep); });
      });
    });
    $('btnPlay').addEventListener('click', function () { S.playing ? stopPlay() : startPlay(); });
    inp.addEventListener('focus', function () { stopPlay(); inp.select(); });
    inp.addEventListener('input', function () {
      var v = inp.value.replace(/[^0-9]/g, '');
      if (v !== inp.value) inp.value = v;
      if (v.length === 4) setYear(+v);
    });
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') inp.blur(); });
    inp.addEventListener('blur', function () { setYear(+inp.value || S.year, { force: true }); });
    [['tglGhost', 'ghost'], ['tglMaybe', 'maybe'], ['tglQ', 'q']].forEach(function (p) {
      $(p[0]).addEventListener('click', function () { setToggle(p[1], !S[p[1]]); });
    });
  }
  function setToggle(k, v) {
    S[k] = !!v;
    $({ ghost: 'tglGhost', maybe: 'tglMaybe', q: 'tglQ' }[k]).setAttribute('aria-pressed', S[k] ? 'true' : 'false');
    if (k === 'q') { updateQ(); if (!S.q && S.selQ) closeCard(); }
    compute(); renderList(); writeHash();
  }
  var playTimer = 0;
  function startPlay() {
    if (S.year >= NOW) setYear(YMIN, { force: true });
    S.playing = true;
    $('playIcon').setAttribute('d', 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z');
    $('btnPlay').setAttribute('aria-label', _t('stop'));
    playTimer = setInterval(function () {
      var step = S.year < 1870 ? 4 : 1;
      if (S.year >= NOW) { stopPlay(); return; }
      setYear(S.year + step, { force: true });
    }, 110);
  }
  function stopPlay() {
    if (!S.playing) return;
    S.playing = false; clearInterval(playTimer);
    $('playIcon').setAttribute('d', 'M7 4.5v15l12-7.5z');
    $('btnPlay').setAttribute('aria-label', _t('play'));
  }

  /* ---------- 목록 ---------- */
  function stateWord(it, st, Y) {
    var w = Y === NOW && LANG === 'ko' ? _t('now') : _t('yearOf', { y: Y });
    if (st === 'on') return it.today === 'gone' ? _t('swOnGone', { w: w }) : (Y === NOW ? _t('swStand') : _t('swOn', { w: w }));
    return _t(st === 'maybe' ? 'swMaybe' : st === 'ghost' ? 'swGhost' : 'swNone', { w: w });
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }
  function styleHas(it, q) { // '고딕', 'gothic' 처럼 양식 이름으로도 찾는다
    return !!it.style && it.style.k.some(function (k) { return norm(T.ko.style[k]).indexOf(q) >= 0 || norm(T.en.style[k]).indexOf(q) >= 0; });
  }
  function enHas(it, q) { var e = EN[it.id]; return !!e && [e.n, e.f, e.sn, e.a].some(function (x) { return norm(x).indexOf(q) >= 0; }); }
  function renderList() {
    var ul = $('list'), q = norm(S.query), rows = [], items;
    if (q) {
      items = DATA.items.filter(function (it) {
        return norm(it.name).indexOf(q) >= 0 || norm(it.short).indexOf(q) >= 0 || (it.alias || []).some(function (a) { return norm(a).indexOf(q) >= 0; }) ||
          norm(it.siteNow).indexOf(q) >= 0 || norm(it.arch).indexOf(q) >= 0 || enHas(it, q) || styleHas(it, q);
      });
      $('listHead').innerHTML = _t('found', { n: items.length });
    } else {
      items = (S.visible || []).slice();
      $('listHead').innerHTML = _t(LANG === 'en' && items.length === 1 ? 'shown1' : 'shown', { w: when(S.year), n: items.length });
    }
    items.sort(function (a, b) { return a.rank - b.rank || String(L(a, 'short')).localeCompare(String(L(b, 'short')), LANG); });
    if (S.q && !q) {
      QS.items.forEach(function (x) {
        rows.push('<li class="q-row' + (S.selQ === x.id ? ' sel' : '') + '" data-q="' + esc(x.id) + '"><span class="dot"></span><span><div class="nm">' + esc(x.title) +
          '</div><div class="sub">' + _t('qTag') + ' · ' + esc(x.where) + '</div></span></li>');
      });
    }
    items.slice(0, 400).forEach(function (it) {
      var st = it._st || stateAt(it, S.year), kind = st === 'none' ? 'none' : pinKind(it, st);
      rows.push('<li data-id="' + esc(it.id) + '"' + (S.sel === it.id ? ' class="sel"' : '') + '><span class="dot ' + kind + '" style="--c:' + eraColor(it.era) + '"></span><span><div class="nm">' +
        esc(L(it, 'short')) + '</div><div class="sub">' + esc(typeName(it.type)) + ' · ' + esc(L(it, 'built')) + (q ? ' · ' + esc(stateWord(it, st, S.year)) : (kind !== 'on' ? ' · ' + esc(stateWord(it, st, S.year)) : '')) + '</div></span></li>');
    });
    if (!rows.length) rows.push('<li class="empty">' + _t(q ? 'noFound' : 'noMatch') + '</li>');
    ul.innerHTML = rows.join('');
  }
  function paintTypes() {
    $('typeChips').innerHTML = TYPES.filter(function (x) { return DATA.items.some(function (it) { return it.type === x; }); })
      .map(function (x) { return '<button data-k="' + esc(x) + '"' + (S.types[x] ? ' class="on"' : '') + '>' + esc(typeName(x)) + '</button>'; }).join('');
  }
  function buildPanel() {
    paintTypes();
    $('typeChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      var k = b.getAttribute('data-k');
      if (S.types[k]) delete S.types[k]; else S.types[k] = 1;
      b.classList.toggle('on', !!S.types[k]);
      compute(); renderList();
    });
    document.querySelector('.seg').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      S.today = b.getAttribute('data-today');
      Array.prototype.forEach.call(document.querySelectorAll('.seg button'), function (x) { x.classList.toggle('on', x === b); });
      if (S.today === 'gone' && S.year === NOW && !S.ghost) { setToggle('ghost', true); toast(_t('ghostOn')); }
      compute(); renderList();
    });
    var qi = $('q'), t = 0;
    qi.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { S.query = qi.value; renderList(); }, 120); });
    $('list').addEventListener('click', function (ev) {
      var li = ev.target.closest('li'); if (!li) return;
      if (li.getAttribute('data-q')) selectQ(li.getAttribute('data-q'), { fly: true });
      else if (li.getAttribute('data-id')) select(li.getAttribute('data-id'), { fly: true });
    });
    $('btnPanel').addEventListener('click', function () { openPanel('places', true); });
    $('btnFilter').addEventListener('click', function () { openPanel('places'); });
    $('btnWalks').addEventListener('click', function () { openPanel('walks'); });
    $('btnLegend').addEventListener('click', function () { openPanel('places'); $('legend').open = true; });
    $('tabPlaces').addEventListener('click', function () { setTab('places'); });
    $('tabWalks').addEventListener('click', function () { setTab('walks'); });
    $('walks').addEventListener('click', function (ev) { var li = ev.target.closest('[data-walk]'); if (li) openWalk(li.getAttribute('data-walk')); });
    Array.prototype.forEach.call(document.querySelectorAll('.langbtn'), function (b) { b.addEventListener('click', function () { setLang(LANG === 'ko' ? 'en' : 'ko'); }); });
    $('walkbar').addEventListener('click', onWalkClick);
    $('btnPanelClose').addEventListener('click', closePanel);
    var card = $('card'), sy = null; // 폰: 카드 위쪽을 밀어 올리면 커지고, 내리면 작아지거나 닫힌다
    card.addEventListener('touchstart', function (ev) {
      var t = ev.touches[0]; sy = isNarrow() && ev.touches.length === 1 && t.clientY - card.getBoundingClientRect().top < 72 ? t.clientY : null;
    }, { passive: true });
    card.addEventListener('touchend', function (ev) {
      if (sy == null) return;
      var dy = ev.changedTouches[0].clientY - sy; sy = null;
      if (dy < -36) growCard(true);
      else if (dy > 36) { if (card.classList.contains('tall')) growCard(false); else closeCard(); }
    }, { passive: true });
    paintLegend(); paintWalks();
  }
  function paintLegend() {
    var c = DATA.meta.counts;
    var pin = function (cls, k) { return '<div class="lg"><i' + (cls ? ' class="' + cls + '"' : '') + ' style="--c:' + eraColor('joseon') + '"></i>' + _t(k) + '</div>'; };
    $('legendBody').innerHTML =
      '<h4>' + _t('lgColor') + '</h4>' + ERA_KEYS.map(function (k) {
        return '<div class="lg"><i style="--c:' + eraColor(k) + '"></i>' + esc(_t('era')[k]) + '</div>'; }).join('') +
      '<h4>' + _t('lgShape') + '</h4>' + pin('', 'lg1') + pin('lost', 'lg2') + pin('ghost', 'lg3') + pin('maybe', 'lg4') +
      '<div class="lg"><i class="num">1</i>' + _t('lg7') + '</div><div class="lg"><i class="numd">1</i>' + _t('lg8') + '</div>' +
      '<div class="lg"><i class="wall"></i>' + _t('lg5') + '</div>' + (LANG === 'ko' && QS.items.length ? '<div class="lg"><i class="q"></i>' + _t('lg6') + '</div>' : '') +
      '<h4>' + _t('lgData') + '</h4>' +
      '<p>' + _t('lgP1', { t: c.total, k: c.khs, h: c.hand, g: c.gone, d: esc(DATA.meta.generated) }) + '</p>' +
      '<p>' + _t('lgP2') + '</p><p>' + _t('lgP3') + '</p><p>' + _t('lgP4') + (ART ? '' : _t('lgP5')) + '</p>';
  }

  /* ---------- 카드 ---------- */
  function lifeBar(it) {
    var c = eraColor(it.era), segs = '';
    it.spans.forEach(function (s) {
      var a = s[0] == null ? s[1] : s[0], b = s[1], cc = s[2], d = s[3];
      var seg = function (cls, y1, y2) {
        if (y2 <= y1) return;
        var l = yearToFrac(y1) * 100, w = Math.max(0.7, (yearToFrac(y2) - yearToFrac(y1)) * 100);
        segs += '<div class="' + cls + '" style="left:' + l + '%;width:' + w + '%;--c:' + c + '"></div>';
      };
      seg('maybe', Math.max(a, YMIN), b);
      seg('sure', Math.max(b, YMIN), cc == null ? NOW + 1 : cc);
      if (cc != null) seg('maybe', cc, d);
    });
    var axis = [1392, 1876, 1910, 1945, 1980, NOW].map(function (y) {
      return '<span style="left:' + (yearToFrac(y) * 100) + '%">' + (y === NOW ? _t('today') : y) + '</span>';
    }).join('');
    return '<div class="life"><div class="life-bar" id="lifeBar" title="' + _t('lifeTip') + '">' + segs + '<div class="cur" id="lifeCur" style="left:' + (yearToFrac(S.year) * 100) + '%"></div></div>' +
      '<div class="life-axis">' + axis + '</div><div class="life-cap">' + _t('lifeCap') + '</div></div>';
  }
  function nowLine(it) {
    var Y = S.year, st = stateAt(it, Y), w = { w: when(Y) }, t, sub = '', btn = '';
    var p = posAt(it, Y);
    if (st === 'on') t = _t(it.today === 'gone' && Y !== NOW ? 'nlOnGone' : 'nlOn', w);
    else if (st === 'maybe') { t = _t('nlMaybe', w); sub = _t('nlMaybeS'); }
    else if (st === 'ghost') {
      var later = it.spans.some(function (s) { return s[1] > Y; });
      t = _t('nlGone', w) + (later ? _t('nlBefore') : (it.today === 'gone' ? _t('nlLost') : ''));
    } else if (it.built.prec === 'unknown' || it.built.prec === 'era') { t = _t('nlUnk', w); sub = _t('nlUnkS'); }
    else t = _t('nlNone', w);
    if (st === 'on' && p.label) sub = _t('nlPlace', { p: LANG === 'en' && EN[it.id] ? EN[it.id].pl[p.i] : p.label });
    if (st !== 'on') {
      var target = null;
      for (var i = it.spans.length - 1; i >= 0; i--) {
        var s = it.spans[i];
        if (s[1] <= Y && s[2] != null && s[2] > s[1]) { target = s[2] - 1; break; }
      }
      if (target == null) { var f = it.spans[0]; target = (f[2] != null && f[2] <= f[1]) ? null : f[1]; }
      if (target != null && target !== Y) btn = '<button data-goyear="' + target + '">' + _t('nlGo', { y: target }) + '</button>';
    }
    return '<div class="now" id="nowLine">' + esc(t) + (sub ? '<small>' + esc(sub) + '</small>' : '') + btn + '</div>';
  }
  var X_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var BACK_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M14.5 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function cardTop(cls) { // 테마를 걷는 동안에는 테마 목록으로, 아니면 목록이나 지도로 돌아간다
    var walk = !!S.walk && (S.sel == null || isStop(S.sel)), list = !isNarrow() && $('panel').classList.contains('open');
    return '<button class="card-grip" id="cardGrip" aria-label="' + _t('grip') + '"></button><div class="card-head">' +
      '<button class="backbtn" ' + (walk ? 'data-act="themes"' : 'data-close="1"') + '>' + BACK_SVG + _t(walk ? 'wBack' : list ? 'backList' : 'backMap') + '</button>' +
      '<button class="iconbtn card-close" id="cardClose" aria-label="' + _t('close') + '">' + X_SVG + '</button></div><div class="card-scroll card' + (cls || '') + '">';
  }
  function titleTag(s) { return '<h2' + (s.length > 14 ? ' class="long"' : s.length > 8 ? ' class="mid"' : '') + '>' + esc(s) + '</h2>'; }
  function walksOf(id) { return WALKS.items.filter(function (w) { return w.stops.some(function (s) { return s.id === id; }); }); }
  function kakaoTo(it) { return 'https://map.kakao.com/link/to/' + encodeURIComponent(it.short.replace(/[,]/g, ' ')) + ',' + it.lat + ',' + it.lon; }
  function renderCard(it) {
    var c = eraColor(it.era), h = cardTop(), en = LANG === 'en', stop = stopHtml(it);
    if (stop) { // 테마에서 들르는 곳: 도장판, 몇 번째인지, 이름, 이야기
      var w = curWalk(), sy = w.stops[S.stop].y;
      h += '<div class="walk-t">' + esc(w.t[LANG]) + '</div>' + bookHtml(w) + '<hr class="stop-hr"><div class="kicker" style="--c:' + eraColor(eraAt(sy).k) + '">' + (en ? _t('ordEn', { i: S.stop + 1, n: w.stops.length }) : _t('ord')[S.stop] + ' 번째') + ' · ' + _t(sy === NOW ? 'atNow' : 'atYear', { y: sy }) + '</div>';
    } else h += '<div class="kicker" style="--c:' + c + '">' + esc(_t('era')[it.era]) + ' · ' + esc(typeName(it.type)) + '</div>';
    h += '<div class="hd">' + titleTag(L(it, 'short')) + (it.today === 'gone' ? '<div class="seal">' + _t('seal') + '</div>' : '') + '</div>';
    var formal = [];
    if (en) { formal.push(it.short); if (L(it, 'name')) formal.push(L(it, 'name')); }
    else {
      if (it.name !== it.short) formal.push(it.name);
      if (it.hanja) formal.push(it.hanja);
      if (it.alias && it.alias.length) formal.push(_t('alias') + it.alias.join(', '));
    }
    if (formal.length) h += '<div class="formal">' + esc(formal.join(' · ')) + '</div>';
    h += stop;
    h += nowLine(it);
    h += lifeBar(it);
    var evs = '', sum = L(it, 'summary'), ws = walksOf(it.id).filter(function (x) { return x.id !== S.walk; });
    if (sum) h += '<p class="summary">' + esc(sum) + '</p>';
    if (it.events && it.events.length) {
      evs = '<h3>' + _t('hEvents') + '</h3><ul class="events">' + it.events.map(function (e, i) {
        var yr = e.y + (e.y2 && e.y2 !== e.y ? (en ? '-' : '~') + (Math.floor(e.y / 100) === Math.floor(e.y2 / 100) ? String(e.y2).slice(-2) : e.y2) : '');
        var w = en && EN[it.id] ? EN[it.id].ev[i] : e.w;
        return '<li><span class="yr" data-goyear="' + clamp(e.y, YMIN, NOW) + '" title="' + _t('goYear') + '">' + yr + '</span><span><span class="k">' + esc(_t('evt')[e.t] || _t('evElse')) + '</span>' + esc(w || '') + '</span></li>';
      }).join('') + '</ul>';
    }
    h += evs;
    h += '<dl class="facts">';
    h += '<dt>' + _t('fBuilt') + '</dt><dd>' + esc(L(it, 'built')) + '</dd>';
    var arch = L(it, 'arch'), use1 = L(it, 'useThen'), use2 = L(it, 'useNow'), site = L(it, 'siteNow'), desig = L(it, 'desig'), see = L(it, 'see');
    if (it.style) h += '<dt>' + _t('fStyle') + '</dt><dd>' + esc(it.style[LANG]) + (it.style.f ? '<small class="stylef">' + esc(en ? it.style.fe : it.style.f) + '</small>' : '') + '<span class="stylechips">' + it.style.k.map(function (k) {
      return '<button data-style="' + k + '" title="' + _t('styleTip') + '">' + esc(_t('style')[k]) + ' ' + DATA.items.filter(function (x) { return x.style && x.style.k.indexOf(k) >= 0; }).length + '</button>'; }).join('') + '</span></dd>';
    if (arch) h += '<dt>' + _t('fArch') + '</dt><dd>' + esc(arch) + '</dd>';
    var showNow = use2 && !(it.today === 'gone' && site) && use2 !== use1;
    if (use1 || showNow) h += '<dt>' + _t('fUse') + '</dt><dd>' + esc(use1 || _t('fNoRec')) + (showNow ? ' → ' + esc(use2) : '') + '</dd>';
    if (site) h += '<dt>' + _t('fSite') + '</dt><dd>' + esc(site) + '</dd>';
    if (desig) h += '<dt>' + _t('fDesig') + '</dt><dd>' + esc(desig) + '</dd>';
    if (it.addr) h += '<dt>' + _t('fAddr') + '</dt><dd>' + esc(it.addr) + '</dd>';
    if (ws.length) h += '<dt>' + _t('fWalk') + '</dt><dd>' + ws.map(function (x) { return '<button class="linkbtn" data-walkto="' + esc(x.id) + '">' + esc(x.t[LANG]) + '</button>'; }).join('') + '</dd>';
    h += '</dl>';
    if (it.visit) h += '<div class="visit"><b>' + _t('wTip') + '</b> ' + esc(it.visit[LANG]) + ' <small>' + _t('visitAsof') + '</small></div>';
    if (see) h += '<h3>' + _t('hSee') + '</h3><div class="see">' + esc(see) + '</div>';
    if (it.notes && it.notes.length) h += en ? '<p class="ennote">' + _t(it.notes.length === 1 ? 'notes1' : 'notes', { n: it.notes.length }) + '</p>'
      : '<details class="notebox"><summary>' + _t('notes', { n: it.notes.length }) + '</summary><ul class="notes">' + it.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></details>';
    var nm = encodeURIComponent(it.short.replace(/[,]/g, ' ')), A = function (u, s, cls) { return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(u) + '" target="_blank" rel="noopener">' + s + '</a>'; };
    h += '<div class="links">';
    if (it.portal) {
      var k = it.id.split('-');
      h += A(en && EN[it.id] && EN[it.id].kr ? 'https://english.khs.go.kr/chaen/search/selectGeneralSearchDetail.do?mn=EN_02_02&sCcebKdcd=' + k[1] + '&ccebAsno=' + k[2] + '&sCcebCtcd=' + k[3] : it.portal, _t('portal'), 'primary');
    }
    if (en) h += A('https://www.google.com/maps/search/?api=1&query=' + it.lat + ',' + it.lon, _t('google'));
    if (stop) h += A(kakaoTo(it), _t('kakaoTo'));
    h += A('https://map.kakao.com/link/map/' + nm + ',' + it.lat + ',' + it.lon, _t('kakaoAt'));
    if (!en && it.today !== 'gone') h += A('https://map.naver.com/p/search/' + encodeURIComponent(it.short), _t('naver'));
    h += '</div>';
    h += '<h3>' + _t('hSrc') + '</h3><div class="kicker"><span class="src">' + _t(it.src === 'khs' ? 'srcKhs' : 'srcHand') + '</span></div>';
    if (it.sources && it.sources.length) h += srcList(it.sources);
    h += '</div><div class="card-foot">';
    if (stop) return h + stopFoot() + '</div>';
    return h + (ws.length ? '<button class="inkbtn dark" data-walkto="' + esc(ws[0].id) + '">' + _t('walkIt') + '</button>' : '') + '<a class="inkbtn" href="' + esc(kakaoTo(it)) + '" target="_blank" rel="noopener">' + _t('kakaoTo') + '</a></div>';
  }
  function srcList(a) {
    return '<ul class="sources">' + a.map(function (s) {
      return '<li>' + (s.u ? '<a href="' + esc(s.u) + '" target="_blank" rel="noopener">' + esc(s.t || s.u) + '</a>' : esc(s.t)) + '</li>';
    }).join('') + '</ul>';
  }

  function openCard(html, cls) {
    var card = $('card');
    card.className = cls || '';
    card.innerHTML = html;
    card.hidden = false; syncSheet();
    var cl = $('cardClose'); if (cl) cl.addEventListener('click', closeCard);
    var gr = $('cardGrip'); if (gr) gr.addEventListener('click', function () { growCard(!card.classList.contains('tall')); });
    card.onclick = function (ev) {
      if (ev.target.closest('[data-close]')) { closeCard(); return; }
      var wt = ev.target.closest('[data-walkto]');
      if (wt) { var id = S.sel, wk = wt.getAttribute('data-walkto'); openWalk(wk, { still: true }); goStop(Math.max(0, stopIndex(id))); return; }
      if (onWalkClick(ev)) return;
      var sb = ev.target.closest('[data-style]');
      if (sb) { $('q').value = _t('style')[sb.getAttribute('data-style')]; S.query = $('q').value; closeCard(); openPanel('places'); renderList(); $('list').scrollTop = 0; return; }
      var g = ev.target.closest('[data-goyear]');
      if (g) { stopPlay(); setYear(+g.getAttribute('data-goyear'), { force: true }); return; }
      var pk = ev.target.closest('[data-pick]');
      if (pk) { pk.getAttribute('data-isq') ? selectQ(pk.getAttribute('data-pick')) : select(pk.getAttribute('data-pick'), { fromMap: true }); return; }
      var lb = ev.target.closest('#lifeBar');
      if (lb) { var r = lb.getBoundingClientRect(); stopPlay(); setYear(fracToYear((ev.clientX - r.left) / r.width), { force: true }); }
    };
    var sc = card.querySelector('.card-scroll'); if (sc) sc.scrollTop = 0;
  }
  function growCard(big) { var c = $('card'); if (big) c.classList.add('tall'); else { c.classList.remove('tall'); syncSheet(); } }
  function refreshCardNow() {
    if (!S.sel || $('card').hidden) return;
    var it = byId[S.sel], n = $('nowLine'), cur = $('lifeCur');
    if (n) n.outerHTML = nowLine(it);
    if (cur) cur.style.left = (yearToFrac(S.year) * 100) + '%';
  }
  /* easeTo 에 padding 을 주면 지도에 계속 남아 다음 fitBounds 의 여백과 겹친다. 그래서 가려지지 않은 자리의 한가운데로 옮기는 offset 을 쓴다. */
  function padOffset(p) { return [(p.left - p.right) / 2, (p.top - p.bottom) / 2]; }
  function ensureVisible(lon, lat, force, minZoom) {
    if (!map) return;
    var pad = mapPadding(), p = map.project([lon, lat]), w = map.getContainer().clientWidth, hh = map.getContainer().clientHeight;
    var inside = p.x > pad.left + 10 && p.x < w - pad.right - 10 && p.y > pad.top + 10 && p.y < hh - pad.bottom - 10;
    var z = Math.max(map.getZoom(), minZoom || 0);
    if (force || !inside || z > map.getZoom()) map.easeTo({ center: [lon, lat], zoom: z, offset: padOffset(pad), duration: 600 });
  }
  function select(id, opt) {
    opt = opt || {};
    var it = byId[id]; if (!it) return;
    var si = stopIndex(id); if (si >= 0) { goStop(si); return; }
    S.sel = id; S.selQ = null;
    if (isNarrow()) closePanel();
    openCard(renderCard(it));
    compute(); markListSel();
    var p = posAt(it, S.year);
    setTimeout(function () { ensureVisible(p.lon, p.lat, !!opt.fly, opt.fly ? 15.2 : 0); }, 30);
    writeHash();
  }
  function selectQ(id, opt) {
    opt = opt || {};
    var q = qById[id]; if (!q) return;
    S.selQ = id; S.sel = null;
    var h = cardTop(' qcard') + '<div class="kicker">' + _t('qTag') + ' · ' + _t('qMine') + '</div>' + titleTag(q.title) + '<div class="formal">' + esc(q.where) + '</div>' +
      '<p class="qtext">' + esc(q.q) + '</p>' + (q.said ? '<p class="said">"' + esc(q.said) + '"</p>' : '') +
      '<span class="pending">' + esc(QS.status) + '</span>' +
      '<h3>' + _t('qTodo') + '</h3><div class="see">' + esc(q.todo) + '</div>' +
      '<h3>' + _t('hSrc') + '</h3><ul class="sources"><li>' + esc(QS.source) + '</li><li>' + _t('qNote') + '</li></ul></div>';
    openCard(h);
    updateSel(); markListSel();
    if (isNarrow()) closePanel();
    if (q.lat != null) setTimeout(function () { ensureVisible(q.lon, q.lat, !!opt.fly, opt.fly ? 15 : 0); }, 30);
    else toast(_t('qNoPos'));
  }
  function showPicker(hits) {
    var h = cardTop() + '<h2 class="mid">' + _t('pick', { n: hits.length }) + '</h2><div class="formal">' + _t('pickS') + '</div><ul class="pick">' +
      hits.slice(0, 10).map(function (x) {
        if (x.q) { var q = qById[x.id]; return '<li data-pick="' + esc(x.id) + '" data-isq="1"><span class="dot" style="--c:#2f4858"></span><span><div class="nm">' + esc(q.title) + '</div><div class="sub">' + _t('qTag') + '</div></span></li>'; }
        var it = byId[x.id];
        return '<li data-pick="' + esc(x.id) + '"><span class="dot" style="--c:' + eraColor(it.era) + '"></span><span><div class="nm">' + esc(L(it, 'short')) + '</div><div class="sub">' + esc(typeName(it.type)) + ' · ' + esc(L(it, 'built')) + '</div></span></li>';
      }).join('') + '</ul></div>';
    S.sel = null; S.selQ = null;
    openCard(h); updateSel(); markListSel();
  }
  function closeCard() {
    $('card').hidden = true; $('card').innerHTML = ''; $('card').className = ''; syncSheet();
    S.sel = null; S.selQ = null;
    compute(); markListSel(); writeHash();
    var w = curWalk(); if (w && S.stop != null) { var p = w.stops[S.stop].p; ensureVisible(p[0], p[1], isNarrow(), 0); } // 카드가 가리던 자리까지 써서 다시 가운데로
  }
  function markListSel() {
    Array.prototype.forEach.call(document.querySelectorAll('#list li'), function (li) {
      li.classList.toggle('sel', (!!S.sel && li.getAttribute('data-id') === S.sel) || (!!S.selQ && li.getAttribute('data-q') === S.selQ));
    });
  }

  /* ---------- 걷기 코스 ----------
     S.walk = 고른 코스, S.stop = 지금 들른 곳의 번호(0부터, 코스 소개를 볼 때는 null). 들르는 곳으로 가면 연도가 그곳의 해로 옮겨 간다.
     도장은 장소마다 하나이고 이 기기(localStorage)에만 남는다. 한 곳에 찍으면 다른 코스에서도 다녀온 곳으로 나온다. */
  var stamps = {};
  try { stamps = JSON.parse(localStorage.getItem('seoulmap-stamps') || '{}') || {}; } catch (e) { stamps = {}; }
  function saveStamps() { try { localStorage.setItem('seoulmap-stamps', JSON.stringify(stamps)); } catch (e) { /* 저장이 막혀 있으면 이번에만 남는다 */ } }
  function curWalk() { return S.walk ? walkById[S.walk] : null; }
  function stopIndex(id) { var w = curWalk(); if (!w) return -1; for (var i = 0; i < w.stops.length; i++) if (w.stops[i].id === id) return i; return -1; }
  function isStop(id) { return stopIndex(id) >= 0; }
  function stampCount(w) { return w.stops.filter(function (s) { return stamps[s.id]; }).length; }
  function fmtDist(m) { return m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + 'm' : (m / 1000).toFixed(1) + 'km'; }
  function fmtTime(m) { // 한 시간에 4km 로 걷는 것으로 셈한다
    var n = Math.max(1, Math.round(m / 1000 / 4 * 60)), h = Math.floor(n / 60);
    return !h ? _t('min', { m: n }) : n % 60 ? _t('hourMin', { h: h, m: n % 60 }) : _t('hour', { h: h });
  }
  function walkMeta(w) { return _t('wMeta', { d: fmtDist(w.m), m: fmtTime(w.m), n: w.stops.length }); }
  function setTab(k) {
    S.tab = k;
    $('panel').classList.toggle('tab-walks', k === 'walks');
    $('tabPlaces').setAttribute('aria-selected', k === 'places' ? 'true' : 'false');
    $('tabWalks').setAttribute('aria-selected', k === 'walks' ? 'true' : 'false');
  }
  function paintWalks() {
    $('tabWalksN').textContent = WALKS.items.length; $('btnWalksT').textContent = _t('nThemes', { n: WALKS.items.length });
    $('walks').innerHTML = '<p class="walks-intro">' + _t('wIntro') + '</p>' + WALKS.groups.map(function (g) {
      var a = WALKS.items.filter(function (w) { return w.g === g.id; });
      return a.length ? '<h3>' + esc(g[LANG]) + '</h3><ul>' + a.map(function (w) {
        var n = stampCount(w);
        return '<li><button data-walk="' + esc(w.id) + '"' + (S.walk === w.id ? ' class="sel"' : '') + '><span class="nm">' + esc(w.t[LANG]) + '</span><span class="sub">' + walkMeta(w) +
          (n ? ' <b class="stampn">' + _t('wStampN', { a: n, n: w.stops.length }) + '</b>' : '') + '</span></button></li>';
      }).join('') + '</ul>' : '';
    }).join('');
  }
  function drawNum(n, cur, done) { // 네모 번호. 붉은 칸 = 도장 찍은 곳, 먹색 큰 칸 = 지금 보는 곳
    var px = 2, size = (cur ? 41 : 30) * px, m = size / 2, c = document.createElement('canvas'), p = ink(); // 이름이 바로 옆에 붙도록 그림을 번호 크기에 맞춘다
    c.width = c.height = size;
    var g = c.getContext('2d'), a = (cur ? 36 : 25) * px;
    var box = function (w) { g.beginPath(); if (g.roundRect) g.roundRect(m - w / 2, m - w / 2, w, w, 4 * px); else g.rect(m - w / 2, m - w / 2, w, w); };
    box(a + 4 * px); g.fillStyle = p.paper; g.fill();
    box(a); g.fillStyle = done ? p.seal : cur ? p.ink : p.paper; g.fill();
    if (!done && !cur) { box(a - 2 * px); g.lineWidth = 2 * px; g.strokeStyle = p.ink; g.stroke(); }
    g.fillStyle = done ? p.sealText : cur ? p.paper : p.ink; g.font = '400 ' + ((cur ? 22 : 16) * px) + 'px "Song Myung", "Gowun Batang", serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    var t = g.measureText(String(n)); g.fillText(String(n), m, m + (t.actualBoundingBoxAscent - t.actualBoundingBoxDescent) / 2);
    return g.getImageData(0, 0, size, size);
  }
  /* 도장판. 이름을 네모 안에 두세 줄로 나눠 적는다(건물 이름의 뒷말에서 끊음). */
  var TAIL = /^(.{2,}?)(정거장|형무소|체육관|방송국|우편국|발전소|거래소|전습소|사랑채|고가차도|고가도로|문화원|관측소|의사당|식물원|음악당|동관|총독부|일보사|고등학교|여학교|중학교|대학교|하우스|스퀘어|백화점|도서관|박물관|미술관|기념관|전시관|아케이드|경기장|운동장|공사관|영사관|대사관|예배당|신문사|교회|성당|회관|빌딩|타워|상가|극장|학교|학당|병원|은행|호텔|공원|공장|청사|본관|본점|지점|터널|시장|여관|사옥|아파트|사택|저택|가옥|주택|관사|신궁|서원|향교|별장|의원|공소|수도원|회사|은행|교당|서원|기지)$/;
  var STAMP = { '누하동 이상범 가옥과 화실': '누하동/이상범/가옥', '서소문성지 역사박물관': '서소문/성지/박물관', '이화여자고등학교 심슨기념관': '이화여고/심슨/기념관', '창경궁 팔각칠층석탑': '창경궁/팔각/석탑', '중앙정보부 6국 건물': '중앙/정보부/6국', '조선총독부 체신국 청사': '총독부/체신국/청사', '조선총독부 도서관': '총독부/도서관', '조선총독부미술관': '총독부/미술관', '조선총독부박물관': '총독부/박물관', '서울로7017': '서울로/7017', '한국순교복자성직수도회 옛 본원': '순교복자/수도회/본원', '경성제국대학 법문학부·서울대 문리대': '경성/제국대학', '국군기무사령부 본관': '국군/기무사/본관', '남대문로 한국전력공사 사옥': '남대문로/한국전력/사옥', '서울특별시청 신청사': '서울시/신청사', '서울특별시청사': '서울시/청사', '기독교장로회 선교교육원': '기독교/장로회/교육원', '동대문부인병원 옛 건물': '동대문/부인병원', '정동 러시아정교회 성당': '정동/정교회/성당', '혜화동 옛 서울시장 공관': '서울시장/공관', '동양척식주식회사 경성지점': '동양척식/주식회사', '국립극장 해오름극장': '국립극장/해오름', '배화여자고등학교 캠벨기념관': '배화여고/캠벨/기념관', '경성중학교·서울고등학교': '경성/중학교', '송현동 미국대사관 직원숙소': '송현동/미대사관/숙소', '구세군중앙회관': '구세군/중앙/회관', '양정고등보통학교 교사': '양정고보/교사', '가회동백인제가옥': '가회동/백인제/가옥', '성북동이종석별장': '성북동/이종석/별장', '상허이태준가옥': '상허/이태준/가옥', '해공신익희가옥': '해공/신익희/가옥', '대한민국역사박물관': '대한민국/역사/박물관', '동대문디자인플라자': '동대문/디자인/플라자', '한성전기회사 사옥': '한성/전기회사/사옥', '동국대학교 구 본관': '동국대/본관' }; // 규칙으로 잘 안 끊기는 긴 이름
  function stampName(it, n) {
    var s = L(it, 'short').replace(/\(.*?\)/g, '').trim(), a = [];
    if (LANG === 'en') return '<span>' + (isNarrow() ? n + 1 : esc(s)) + '</span>'; // 영어 이름은 좁은 칸에 안 들어가 번호로 적는다
    s = s.replace(/^(옛|구) /, '');
    if (STAMP[s]) return '<span>' + STAMP[s].split('/').map(esc).join('<br>') + '</span>';
    s.split(/[\s·]+/).filter(function (w) { return !/^(옛|구|및|터|건물)$/.test(w); }).forEach(function (w) {
      var m = w.length > 3 && TAIL.exec(w);
      if (m) a.push(m[1], m[2]); else if (w.length > 4) a.push(w.slice(0, Math.ceil(w.length / 2)), w.slice(Math.ceil(w.length / 2))); else a.push(w);
    });
    if (a.length > 3) a = a.slice(0, 3);
    return '<span>' + a.map(esc).join('<br>') + '</span>';
  }
  function bookHtml(w) {
    return '<div class="book" id="book">' + w.stops.map(function (s, i) {
      var it = byId[s.id], h = stampName(it, i), len = Math.max.apply(null, h.replace(/<\/?span>/g, '').split('<br>').map(function (x) { return x.length; }));
      return '<button data-act="go" data-n="' + i + '" class="' + (stamps[s.id] ? 'done ' : '') + (S.stop === i ? 'cur ' : '') + (LANG === 'en' || len > 4 ? 'l5' : len > 3 ? 'l4' : '') + (h.split('<br>').length > 2 ? ' r3' : '') + '" title="' + (i + 1) + '. ' + esc(L(it, 'short')) + '">' + h + '</button>';
    }).join('') + '</div>';
  }
  function plain(s) { return s.replace(/\s*\([^)]*\)$/, ''); } // 지도와 좁은 칸에서는 괄호 속 옛 이름을 뺀다
  function stopFeature(s, i, w) {
    var near = 0, done = !!stamps[s.id], cur = S.stop === i, key = 'num' + (i + 1) + (cur ? 'c' : '') + (done ? 'd' : '');
    for (var k = 0; k < i; k++) if (Math.abs(w.stops[k].p[0] - s.p[0]) < 0.00012 && Math.abs(w.stops[k].p[1] - s.p[1]) < 0.0001) near++;
    if (!map.hasImage(key)) map.addImage(key, drawNum(i + 1, cur, done), { pixelRatio: 2 });
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [s.p[0] + near * 0.00018, s.p[1]] }, // 같은 자리에 겹친 번호는 옆으로 조금 옮긴다
      properties: { id: s.id, n: i, icon: key, short: byId[s.id] ? plain(L(byId[s.id], 'short')) : '', sort: cur ? 100 : i } };
  }
  function drawWalk() {
    if (!map || !map.getSource('route')) return;
    var w = curWalk(), FC = function (f) { return { type: 'FeatureCollection', features: f }; };
    map.getSource('route').setData(FC(w ? w.lines.map(function (ln, i) { return { type: 'Feature', geometry: { type: 'LineString', coordinates: ln }, properties: { next: S.stop === i ? 1 : 0 } }; }) : []));
    map.getSource('stops').setData(FC(w ? w.stops.map(function (s, i) { return stopFeature(s, i, w); }) : []));
    [1, 2, 3].forEach(function (r) { // 코스를 걷는 동안 다른 건물은 흐리게 두고 이름을 끈다
      map.setPaintProperty('pins-r' + r, 'icon-opacity', w ? 0.3 : 1);
      map.setLayoutProperty('labels-r' + r, 'visibility', w ? 'none' : 'visible');
    });
    paintWalkbar();
  }
  function paintWalkbar() {
    var w = curWalk(), b = $('walkbar');
    b.hidden = !w; document.documentElement.classList.toggle('walking', !!w); syncSheet();
    if (!w) return;
    var i = S.stop, n = w.stops.length, arrow = function (act, d, dis) {
      return '<button class="iconbtn" data-act="' + act + '" aria-label="' + _t(act === 'prev' ? 'wPrev' : 'wNext') + '"' + (dis ? ' disabled' : '') + '><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
    };
    b.innerHTML = arrow('prev', 'M15 5l-7 7 7 7', i == null) +
      '<button class="wb-main" data-act="open"><span class="wb-t">' + esc(w.t[LANG]) + '</span><span class="wb-s">' + (i == null ? walkMeta(w) : (i + 1) + '/' + n + ' · ' + esc(plain(L(byId[w.stops[i].id], 'short')))) + '</span></button>' +
      arrow('next', 'M9 5l7 7-7 7', i === n - 1) +
      '<button class="iconbtn" data-act="leave" aria-label="' + _t('wLeave') + '" title="' + _t('wLeave') + '">' + X_SVG + '</button>';
  }
  function fitWalk(w) {
    if (!map) return;
    var b = [[180, 90], [-180, -90]];
    w.lines.concat([w.stops.map(function (s) { return s.p; })]).forEach(function (ln) { ln.forEach(function (p) {
      b[0][0] = Math.min(b[0][0], p[0]); b[0][1] = Math.min(b[0][1], p[1]); b[1][0] = Math.max(b[1][0], p[0]); b[1][1] = Math.max(b[1][1], p[1]); }); });
    map.fitBounds(b, { padding: mapPadding(), maxZoom: 16.5, duration: 700 });
  }
  function openWalk(id, opt) {
    var w = walkById[id]; if (!w) return;
    stopPlay(); S.walk = id; S.stop = null; S.sel = null; S.selQ = null;
    if (isNarrow()) closePanel();
    openCard(renderWalk(w), 'walkcard');
    compute(); drawWalk(); paintWalks(); markListSel();
    if (!opt || !opt.still) setTimeout(function () { fitWalk(w); }, 30);
    writeHash();
  }
  function leaveWalk() {
    S.walk = null; S.stop = null;
    if (!$('card').hidden) closeCard();
    drawWalk(); compute(); paintWalks(); writeHash();
  }
  function goStop(i, opt) {
    var w = curWalk(); if (!w || !w.stops[i]) return;
    opt = opt || {};
    stopPlay(); S.stop = i; S.sel = w.stops[i].id; S.selQ = null;
    if (isNarrow()) closePanel();
    openCard(renderCard(byId[S.sel]), 'walkcard stopcard');
    drawWalk(); compute(); markListSel();
    var p = w.stops[i].p;
    setTimeout(function () { ensureVisible(p[0], p[1], true, 16); }, 30);
    if (opt.year == null) travel(w.stops[i].y); else setYear(opt.year, { force: true });
    writeHash();
  }
  /* 연도를 한 번에 바꾸지 않고 띠 위를 미끄러지듯 옮긴다. 움직임을 줄이도록 설정한 기기에서는 바로 바꾼다. */
  var travelTimer = 0;
  function travel(y) {
    clearInterval(travelTimer);
    var from = yearToFrac(S.year), to = yearToFrac(y), k = 0, N = 14;
    if (S.year === y || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { setYear(y, { force: true }); return; }
    travelTimer = setInterval(function () {
      k++;
      var e = 1 - Math.pow(1 - k / N, 3);
      if (k >= N) { clearInterval(travelTimer); setYear(y, { force: true }); } else setYear(fracToYear(from + (to - from) * e), { force: true });
    }, 45);
  }
  function stopHtml(it) {
    var w = curWalk(), i = S.stop;
    if (!w || i == null || w.stops[i].id !== it.id) return '';
    var s = w.stops[i], nx = w.stops[i + 1];
    var h = '<div class="stop"><p class="say">' + esc(s[LANG]) + '</p>';
    h += '<div class="stop-links"><button data-act="prev">' + (i ? _t('wPrev') : _t('wAll')) + '</button>' + (i ? '<button data-act="overview">' + _t('wAll') + '</button>' : '') + (s.y === NOW ? '' : '<button data-act="now">' + _t('wSeeNow') + '</button>');
    if (nx) {
      var a = encodeURIComponent(it.short.replace(/,/g, ' ')) + ',' + s.p[1] + ',' + s.p[0], b = encodeURIComponent(byId[nx.id].short.replace(/,/g, ' ')) + ',' + nx.p[1] + ',' + nx.p[0];
      h += '<a class="kakao" href="https://map.kakao.com/link/by/walk/' + a + '/' + b + '" target="_blank" rel="noopener">' + _t('wKakaoNext') + '</a>';
    }
    return h + '</div></div>';
  }
  function stopFoot() { // 카드 아래에 늘 보이는 도장과 다음 곳
    var w = curWalk(), i = S.stop, s = w.stops[i], nx = w.stops[i + 1], done = !!stamps[s.id];
    return '<button data-act="stamp" class="inkbtn stamp' + (done ? ' on' : '') + '" aria-pressed="' + done + '" title="' + _t('wStampTip') + '">' + _t(done ? 'wStamped' : 'wStamp') + '</button>' +
      (nx ? '<button data-act="next" class="inkbtn dark next"><b>' + _t('wNextTo', { p: esc(plain(L(byId[nx.id], 'short'))) }) + '</b><small>' + fmtDist(w.legs[i]) + ' · ' + fmtTime(w.legs[i]) + '</small></button>'
        : '<button data-act="overview" class="inkbtn dark next"><b>' + _t('wEnd') + '</b><small>' + _t('wAll') + '</small></button>');
  }
  function renderWalk(w) {
    var g = WALKS.groups.filter(function (x) { return x.id === w.g; })[0], n = stampCount(w), first = 0;
    while (first < w.stops.length && stamps[w.stops[first].id]) first++;
    if (first >= w.stops.length) first = 0;
    var h = cardTop() + '<div class="kicker">' + esc(g[LANG]) + (n ? ' · <span class="stampn">' + _t('wStampN', { a: n, n: w.stops.length }) + '</span>' : '') + '</div>';
    h += '<div class="walk-t">' + esc(w.t[LANG]) + '</div><div class="formal">' + walkMeta(w) + '. ' + _t('wTimeNote') + '</div>';
    h += '<p class="summary">' + esc(w.intro[LANG]) + '</p>' + bookHtml(w);
    if (w.tip) h += '<div class="visit"><b>' + _t('wTip') + '</b> ' + esc(w.tip[LANG]) + '</div>';
    h += '<h3>' + _t('wStops') + '</h3><ol class="stops">' + w.stops.map(function (s, i) {
      var it = byId[s.id];
      return '<li' + (stamps[s.id] ? ' class="done"' : '') + '><button data-act="go" data-n="' + i + '"><i>' + (i + 1) + '</i><span><span class="nm">' + esc(L(it, 'short')) + '</span><span class="sub">' + (s.y === NOW ? _t('today') : _t('yearOf', { y: s.y })) +
        (it.today === 'gone' ? ' · ' + _t('tagGone') : '') + '</span></span></button>' + (w.legs[i] != null ? '<span class="leg">' + fmtDist(w.legs[i]) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
    if (w.src && w.src.length) h += '<h3>' + _t('wSrc') + '</h3>' + srcList(w.src);
    return h + '</div><div class="card-foot"><button class="inkbtn dark" data-act="go" data-n="' + first + '">' + (first ? _t('wResume', { n: first + 1 }) : _t('wStart')) + '</button></div>';
  }
  function onWalkClick(ev) {
    var b = ev.target.closest('[data-act]'), w = curWalk(); if (!b || !w) return false;
    var act = b.getAttribute('data-act');
    if (act === 'go') goStop(+b.getAttribute('data-n'));
    else if (act === 'next') goStop(S.stop == null ? 0 : Math.min(S.stop + 1, w.stops.length - 1));
    else if (act === 'prev') { if (S.stop > 0) goStop(S.stop - 1); else openWalk(w.id); }
    else if (act === 'overview') openWalk(w.id);
    else if (act === 'open') { if (S.stop == null) openWalk(w.id); else if ($('card').hidden || S.sel !== w.stops[S.stop].id) goStop(S.stop, { year: S.year }); else openWalk(w.id); }
    else if (act === 'leave') leaveWalk();
    else if (act === 'themes') { leaveWalk(); openPanel('walks'); }
    else if (act === 'now') travel(NOW);
    else if (act === 'stamp') {
      var id = w.stops[S.stop].id;
      if (stamps[id]) delete stamps[id]; else stamps[id] = new Date().toISOString().slice(0, 10);
      saveStamps(); drawWalk(); paintWalks();
      b.classList.toggle('on', !!stamps[id]); b.setAttribute('aria-pressed', !!stamps[id]); b.textContent = _t(stamps[id] ? 'wStamped' : 'wStamp');
      if ($('book')) $('book').outerHTML = bookHtml(w);
      if (stamps[id] && stampCount(w) === w.stops.length) toast(_t('wDone'));
    }
    return true;
  }

  /* ---------- 내 위치 ---------- */
  function circlePoly(lon, lat, radiusM) {
    var pts = [], n = 48, dLat = radiusM / 111320, dLon = radiusM / (111320 * Math.cos(lat * Math.PI / 180));
    for (var i = 0; i <= n; i++) { var t = i / n * 2 * Math.PI; pts.push([lon + dLon * Math.cos(t), lat + dLat * Math.sin(t)]); }
    return pts;
  }
  function locate() {
    var btn = $('btnLocate');
    if (!('geolocation' in navigator)) { toast(_t('locNo')); return; }
    btn.classList.add('busy');
    navigator.geolocation.getCurrentPosition(function (pos) {
      btn.classList.remove('busy'); btn.classList.add('active');
      var lon = pos.coords.longitude, lat = pos.coords.latitude, acc = Math.min(pos.coords.accuracy || 0, 2000);
      var feats = [{ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: {} }];
      if (acc > 15) feats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [circlePoly(lon, lat, acc)] }, properties: {} });
      map.getSource('me').setData({ type: 'FeatureCollection', features: feats });
      var inBox = lon > MAXB[0][0] && lon < MAXB[1][0] && lat > MAXB[0][1] && lat < MAXB[1][1];
      if (inBox) {
        map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 15.5), offset: padOffset(mapPadding()), duration: 700 });
        var inData = lon > 126.955 && lon < 127.025 && lat > 37.542 && lat < 37.605;
        toast(_t(inData ? 'locOk' : 'locOut'));
      } else {
        var km = Math.round(Math.hypot((lon - 126.985) * 88.8, (lat - 37.572) * 111.3));
        toast(_t('locFar', { k: km }));
      }
    }, function (err) {
      btn.classList.remove('busy');
      toast(_t(err.code === 1 ? 'loc1' : err.code === 3 ? 'loc3' : 'loc2'));
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  }

  /* ---------- 그 밖 ---------- */
  var toastTimer = 0;
  function toast(msg) {
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 4200);
  }
  function writeHash() {
    if (!document.documentElement.hasAttribute('data-ready')) return; // 주소의 연도를 읽기 전에 덮어쓰지 않게
    var p = ['y=' + S.year];
    if (S.walk) p.push('w=' + S.walk + (S.stop != null ? '&n=' + (S.stop + 1) : ''));
    else if (S.sel) p.push('sel=' + encodeURIComponent(S.sel));
    if (S.ghost) p.push('g=1');
    if (S.maybe) p.push('m=1');
    if (S.q) p.push('q=1');
    if (map && S.viewMoved) { var c = map.getCenter(); p.push('ll=' + c.lat.toFixed(5) + ',' + c.lng.toFixed(5) + ',' + map.getZoom().toFixed(2)); }
    try {
      if (ART) sessionStorage.setItem('seoulmap', p.join('&'));
      else history.replaceState(null, '', (inSearch() ? location.pathname : '') + '#' + p.join('&')); // ?y=... 로 열었으면 옛 값이 남지 않게 # 꼴로 바꾼다
    } catch (e) { /* 파일로 열거나 저장이 막혀 있으면 무시 */ }
  }
  function inSearch() { return /[?&](y|sel|w)=/.test(location.search); } // 링크를 옮기는 곳에서 # 뒤가 잘릴 수 있어 ?y=1752&sel=... 꼴도 읽는다
  function readHash() {
    var o = {};
    var src = location.hash.replace(/^#/, '');
    if (!/(^|&)(y|sel|w)=/.test(src) && inSearch()) src = location.search.slice(1) + '&' + src;
    if (ART) { try { src = sessionStorage.getItem('seoulmap') || ''; } catch (e) { src = ''; } }
    src.split('&').forEach(function (kv) {
      var i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });
    return o;
  }
  function ready() {
    var h = readHash();
    if (h.g === '1') setToggle('ghost', true);
    if (h.m === '1') setToggle('maybe', true);
    if (h.q === '1') setToggle('q', true);
    updateQ();
    if (h.ll) {
      var v = h.ll.split(',').map(Number);
      if (v.length === 3 && v.every(isFinite)) { map.jumpTo({ center: [v[1], v[0]], zoom: v[2] }); S.viewMoved = true; }
    }
    if (S.walk || S.sel) { // 지도가 열리기 전에 코스나 건물을 이미 골랐거나, 밝은·어두운 화면을 바꿔 지도만 새로 만든 경우
      setYear(S.year, { force: true });
      if (!h.ll) { var w = curWalk(), it = byId[S.sel]; if (w && S.stop == null) fitWalk(w); else { var q = w && S.stop != null ? { lon: w.stops[S.stop].p[0], lat: w.stops[S.stop].p[1] } : posAt(it, S.year); ensureVisible(q.lon, q.lat, true, 16); } }
    } else setYear(h.y ? +h.y : NOW, { force: true });
    if (S.walk || S.sel) { /* 위에서 맞춤 */ }
    else if (h.w && walkById[h.w]) { openWalk(h.w, { still: !!h.ll }); if (h.n) goStop(clamp(+h.n - 1, 0, walkById[h.w].stops.length - 1), { year: h.y ? +h.y : null }); }
    else if (h.sel && byId[h.sel]) select(h.sel, { fly: !h.ll });
    drawWalk();
    map.on('moveend', function (ev) { if (ev.originalEvent) { S.viewMoved = true; clearTimeout(hashTimer); hashTimer = setTimeout(writeHash, 300); } });
    // 같은 창에서 주소 끝(#y=...)만 바꿔도 따라간다. writeHash 는 replaceState 라 이 이벤트를 부르지 않는다.
    if (!ART) window.addEventListener('hashchange', function () {
      var n = readHash();
      if (n.w && walkById[n.w] && (n.w !== S.walk || +n.n - 1 !== S.stop)) { openWalk(n.w); if (n.n) goStop(+n.n - 1); return; }
      if (n.y && isFinite(+n.y)) { stopPlay(); setYear(+n.y, { force: true }); }
      if (n.sel && byId[n.sel] && n.sel !== S.sel) select(n.sel, { fly: true });
    });
    document.documentElement.setAttribute('data-ready', '1');
    var ld = $('loading'); if (ld) ld.hidden = true;
  }
  /* 밝은·어두운 화면을 바꾸면 핀 색과 배경 지도도 다시 그린다(보던 연도와 카드는 그대로). */
  function watchTheme() {
    var redo = function () {
      if (isDark() === dark) return;
      writeHash(); dark = !dark;
      document.documentElement.removeAttribute('data-ready');
      loadStyle().then(function (st) { if (map) { map.remove(); attrCtl = null; } paintBands(); paintLegend(); initMap(st); });
    };
    new MutationObserver(redo).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redo);
  }
  function boot() {
    LANG = pickLang(); paintStatic();
    if (ART) {
      document.documentElement.classList.add('art');
      fitHeight(); window.addEventListener('resize', fitHeight);
      var m = JSON.parse($('d-map').textContent);
      ART.styles = m.styles; ART.tiles = m.tiles; m = null; $('d-map').remove();
      artFonts();
    }
    var get = ART ? function (u) { return Promise.resolve(JSON.parse($('d-' + u.replace(/^data\/|\.\w+$/g, '')).textContent)); } : function (u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }); };
    Promise.all([get('data/buildings.json?v=8564faca'), PUB ? { items: [] } : get('data/questions.json'), get('data/wall.geojson?v=ad807c11'), loadStyle(), get('data/en.json?v=e6a9e383'), get('data/courses.json?v=ba1bc1f0')]).then(function (res) {
      DATA = res[0]; QS = res[1]; WALL = res[2]; EN = res[4]; WALKS = res[5];
      WALKS.items.forEach(function (w) { walkById[w.id] = w; });
      DATA.items.forEach(function (it) { byId[it.id] = it; });
      QS.items.forEach(function (q) { qById[q.id] = q; });
      if (!QS.items.length) $('tglQ').hidden = true;
      buildTimebar(); buildPanel();
      syncSheet();
      if ('ResizeObserver' in window) { var ro = new ResizeObserver(syncSheet); [$('card'), $('slip'), $('track')].forEach(function (x) { ro.observe(x); }); } else window.addEventListener('resize', syncSheet);
      S.year = NOW; $('yearInput').value = NOW; $('thumb').style.top = '100%';
      loadFonts().then(function () { initMap(res[3]); });
      if (ART) { $('btnLocate').hidden = true; watchTheme(); } else $('btnLocate').addEventListener('click', locate);
      $('btnHome').addEventListener('click', function () { map.fitBounds(HOME, { padding: mapPadding(), duration: 700 }); });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') { if (!$('card').hidden && !(isNarrow() && $('panel').classList.contains('open'))) closeCard(); else closePanel(); }
      });
    }).catch(function (e) {
      document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;display:grid;place-items:center;background:var(--bg);z-index:99;padding:24px;text-align:center">' + _t('failed') + '<br>' + _t(ART || PUB ? 'failArt' : 'failPc') + '<br><small>' + esc(e.message) + '</small></div>');
    });
  }
  window.__app = { state: S, setYear: setYear, select: select, setLang: setLang, openWalk: openWalk, goStop: goStop, leaveWalk: leaveWalk, stateAt: stateAt, data: function () { return DATA; }, walks: function () { return WALKS; } };
  boot();
})();
