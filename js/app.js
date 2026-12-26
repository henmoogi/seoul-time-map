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
  var HOME = [[126.9575, 37.5470], [127.0135, 37.5990]];
  var MAXB = [[126.88, 37.49], [127.10, 37.66]];
  var RANK_ZOOM = { 1: 0, 2: 13.4, 3: 15 };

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
    if (it) openCard(renderCard(it), $('card').className); else if (S.walk) openCard(renderWalk(walkById[S.walk])); else closeCard();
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
  function drawPin(color, kind) {
    var px = 2, size = 26 * px, c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), m = size / 2;
    var halo = dark ? '#1c1b19' : '#ffffff';
    g.lineJoin = 'round';
    if (kind === 'on') {
      g.beginPath(); g.arc(m, m, 8 * px, 0, 6.2832); g.fillStyle = halo; g.fill();
      g.beginPath(); g.arc(m, m, 6.2 * px, 0, 6.2832); g.fillStyle = color; g.fill();
    } else if (kind === 'lost') {
      g.beginPath(); g.arc(m, m, 11.5 * px, 0, 6.2832); g.fillStyle = halo; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
      g.beginPath(); g.arc(m, m, 4.6 * px, 0, 6.2832); g.fillStyle = color; g.fill();
      g.setLineDash([3.2 * px, 2.4 * px]); g.lineWidth = 1.9 * px; g.strokeStyle = color;
      g.beginPath(); g.arc(m, m, 9 * px, 0, 6.2832); g.stroke();
    } else if (kind === 'ghost') {
      g.beginPath(); g.arc(m, m, 8.6 * px, 0, 6.2832); g.fillStyle = halo; g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1;
      g.setLineDash([3 * px, 2.4 * px]); g.lineWidth = 1.9 * px; g.strokeStyle = color; g.globalAlpha = 0.9;
      g.beginPath(); g.arc(m, m, 6.4 * px, 0, 6.2832); g.stroke();
    } else if (kind === 'maybe') {
      g.beginPath(); g.arc(m, m, 8.6 * px, 0, 6.2832); g.fillStyle = halo; g.globalAlpha = 0.8; g.fill();
      g.globalAlpha = 0.32; g.beginPath(); g.arc(m, m, 6.6 * px, 0, 6.2832); g.fillStyle = color; g.fill();
      g.globalAlpha = 1; g.setLineDash([1.2 * px, 2.2 * px]); g.lineCap = 'round'; g.lineWidth = 1.8 * px; g.strokeStyle = color;
      g.beginPath(); g.arc(m, m, 6.6 * px, 0, 6.2832); g.stroke();
      g.setLineDash([]); g.fillStyle = color; g.font = 'bold ' + (9.5 * px) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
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
  function rasterFallback() {
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자' } },
      layers: [{ id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-saturation': -0.75, 'raster-opacity': dark ? 0.55 : 0.9 } }]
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
      var st = JSON.parse(JSON.stringify(dark ? ART.styles.dark : ART.styles.light));
      labelNames(st);
      return Promise.resolve(st);
    }
    var url = 'https://tiles.openfreemap.org/styles/' + (dark ? 'dark' : 'positron');
    var ctl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('style ' + r.status);
      return r.json();
    }).then(function (st) { labelNames(st); return st; }).catch(function () {
      clearTimeout(timer);
      toast(_t('mapFail'));
      return rasterFallback();
    });
  }

  function mapPadding() {
    if (isNarrow()) {
      var card = $('card');
      var H = $('app').offsetHeight, top = S.walk && card.hidden ? 124 : 64; // 카드가 열려 있으면 코스 막대는 숨는다
      var ch = card.hidden ? 0 : Math.min(card.offsetHeight, H * 0.6), bottom = $('timebar').offsetHeight + ch + 12;
      return { top: top, left: 24, right: 24, bottom: Math.min(bottom, H - top - 110) }; // 지도가 보이는 자리를 적어도 110px 남긴다
    }
    return { top: S.walk ? 84 : 30, left: $('panel').offsetWidth + 30, right: ($('card').hidden ? 30 : $('card').offsetWidth + 90), bottom: $('timebar').offsetHeight + 40 };
  }

  var attrCtl = null;
  function addAttr() { // 지도 자료 표시. 말을 바꾸면 다시 붙인다
    if (attrCtl) { try { map.removeControl(attrCtl); } catch (e) { /* 지도를 새로 만든 뒤면 이미 없다 */ } }
    attrCtl = new maplibregl.AttributionControl({ compact: true, customAttribution: _t('attr') });
    map.addControl(attrCtl, 'bottom-right');
    if (isNarrow()) { var at = document.querySelector('.maplibregl-ctrl-attrib'); if (at) at.classList.remove('maplibregl-compact-show'); }
  }
  function initMap(style) {
    map = new maplibregl.Map({
      container: 'map', style: style, attributionControl: false, maxBounds: MAXB, minZoom: 11, maxZoom: 19,
      bounds: HOME, fitBoundsOptions: { padding: mapPadding() }, dragRotate: false, pitchWithRotate: false, touchPitch: false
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
      var empty = { type: 'FeatureCollection', features: [] };
      map.addSource('wall', { type: 'geojson', data: WALL });
      map.addSource('pins', { type: 'geojson', data: empty });
      map.addSource('qs', { type: 'geojson', data: empty });
      map.addSource('sel', { type: 'geojson', data: empty });
      map.addSource('me', { type: 'geojson', data: empty });
      map.addSource('route', { type: 'geojson', data: empty });
      map.addSource('stops', { type: 'geojson', data: empty });

      map.addLayer({ id: 'wall-casing', type: 'line', source: 'wall', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#1c1b19' : '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 16, 7], 'line-opacity': 0.8 } });
      map.addLayer({ id: 'wall-line', type: 'line', source: 'wall', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': dark ? '#c9b38e' : '#7d6a4f', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.8, 16, 3.6] } });

      map.addLayer({ id: 'me-acc', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1a73e8', 'fill-opacity': 0.12 } });
      map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 7, 'circle-color': '#1a73e8', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 } });

      var ink = dark ? '#f1eee8' : '#1f1d1a', paper = dark ? '#1c1b19' : '#ffffff', rl = { 'line-cap': 'round', 'line-join': 'round' };
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: rl, paint: { 'line-color': paper, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 11], 'line-opacity': 0.9 } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: rl, filter: ['==', ['get', 'next'], 0],
        paint: { 'line-color': ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.6, 16, 5], 'line-dasharray': [0.1, 1.9] } });
      map.addLayer({ id: 'route-next', type: 'line', source: 'route', layout: rl, filter: ['==', ['get', 'next'], 1],
        paint: { 'line-color': ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 5.5] } });

      map.addLayer({ id: 'sel-halo', type: 'circle', source: 'sel',
        paint: { 'circle-radius': 19, 'circle-color': dark ? '#ffffff' : '#1f1d1a', 'circle-opacity': 0.14, 'circle-stroke-color': dark ? '#ffffff' : '#1f1d1a', 'circle-stroke-width': 2, 'circle-stroke-opacity': 0.85 } });

      var textColor = dark ? '#f1eee8' : '#2a2622', haloColor = dark ? '#1c1b19' : '#ffffff';
      [3, 2, 1].forEach(function (r) {
        map.addLayer({ id: 'pins-r' + r, type: 'symbol', source: 'pins', minzoom: RANK_ZOOM[r], filter: ['==', ['get', 'rank'], r],
          layout: { 'icon-image': ['get', 'icon'], 'icon-size': r === 1 ? 1.12 : (r === 2 ? 0.94 : 0.8), 'icon-allow-overlap': true, 'icon-ignore-placement': true,
            'symbol-sort-key': ['get', 'sort'] } });
      });
      [3, 2, 1].forEach(function (r) {
        map.addLayer({ id: 'labels-r' + r, type: 'symbol', source: 'pins', minzoom: r === 1 ? 11 : RANK_ZOOM[r] + (r === 2 ? 0.6 : 0.3), filter: ['==', ['get', 'rank'], r],
          layout: { 'text-field': ['get', 'short'], 'text-font': [r === 1 ? 'Noto Sans Bold' : 'Noto Sans Regular'], 'text-size': r === 1 ? 13 : 12,
            'text-anchor': 'top', 'text-offset': [0, 0.85], 'text-max-width': 8, 'text-padding': 3, 'symbol-sort-key': ['-', 2, ['get', 'sort']] },
          paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 1.6,
            'text-opacity': ['case', ['==', ['get', 'sort'], 1], 1, 0.72] } });
      });
      map.addLayer({ id: 'q-pins', type: 'symbol', source: 'qs',
        layout: { 'icon-image': 'q-note', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-offset': [16, -22],
          'text-field': ['step', ['zoom'], '', 14, ['get', 'title']], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-anchor': 'left', 'text-offset': [2.2, -1.5], 'text-optional': true },
        paint: { 'text-color': dark ? '#cfe3ee' : '#2f4858', 'text-halo-color': haloColor, 'text-halo-width': 1.6 } });
      map.addLayer({ id: 'pins-sel', type: 'symbol', source: 'sel', filter: ['has', 'icon'],
        layout: { 'icon-image': ['get', 'icon'], 'icon-size': 1.2, 'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'text-field': ['get', 'short'], 'text-font': ['Noto Sans Bold'], 'text-size': 13.5, 'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-allow-overlap': true, 'text-ignore-placement': true },
        paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 2 } });
      map.addLayer({ id: 'stops-pin', type: 'symbol', source: 'stops',
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'sort'],
          'text-field': ['get', 'short'], 'text-font': ['Noto Sans Bold'], 'text-size': 12.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.35, 'text-max-width': 9, 'text-optional': true, 'text-padding': 2 },
        paint: { 'text-color': textColor, 'text-halo-color': haloColor, 'text-halo-width': 1.8 } });

      if (isNarrow()) { var at = document.querySelector('.maplibregl-ctrl-attrib'); if (at) at.classList.remove('maplibregl-compact-show'); }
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

  var HIT_LAYERS = ['stops-pin', 'pins-r1', 'pins-r2', 'pins-r3', 'pins-sel', 'q-pins'];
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
        properties: { id: it.id, short: it.id === S.sel ? '' : L(it, 'short'), rank: it.rank, icon: it.era + '-' + kind, sort: (kind === 'on' || kind === 'lost') ? 1 : 0 } });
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
      if (isStop(it.id)) props = {}; // 코스에서 들르는 곳은 번호 핀이 따로 있다
      feats.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: props });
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
    $('thumb').style.left = (yearToFrac(y) * 100) + '%';
    var tk = $('track');
    tk.setAttribute('aria-valuenow', y);
    tk.setAttribute('aria-valuetext', _t(y === NOW ? 'todayYear' : 'yearOf', { y: y }));
    var e = eraAt(y), el = $('eraLabel');
    el.textContent = y === NOW ? _t('today') : _t('era')[e.k];
    el.style.setProperty('--c', eraColor(e.k));
    Array.prototype.forEach.call(document.querySelectorAll('#eraChips .chip'), function (c) {
      c.classList.toggle('on', c.getAttribute('data-k') === e.k);
    });
    compute();
    var c = S.counts;
    $('countLabel').textContent = y === NOW
      ? _t('cntNow', { a: c.on, b: c.ghost })
      : _t('cntThen', { a: c.on }) + (c.lost ? _t('cntLost', { b: c.lost }) : '');
    clearTimeout(listTimer);
    listTimer = setTimeout(function () { renderList(); refreshCardNow(); }, 30);
    clearTimeout(hashTimer);
    hashTimer = setTimeout(writeHash, 250);
  }
  function paintBands() {
    $('bands').innerHTML = ERAS.map(function (e) {
      return '<div style="width:' + (e.w * 100) + '%;--c:' + eraColor(e.k) + '">' + esc(_t('band')[e.k] || _t('era')[e.k]) + '</div>';
    }).join('');
    var ticks = [[1392, 0], [1592, 1], [1750, 1], [1876, 0], [1910, 0], [1945, 0], [1980, 0], [NOW, 0]];
    $('ticks').innerHTML = ticks.map(function (t) {
      return '<span class="' + (t[1] ? 'wide' : '') + '" style="left:' + (yearToFrac(t[0]) * 100) + '%">' + (t[0] === NOW ? _t('today') : t[0]) + '</span>';
    }).join('');
    $('eraChips').innerHTML = ERAS.map(function (e) {
      return '<button class="chip" data-k="' + e.k + '" data-y="' + e.preset + '" title="' + esc(_t('era')[e.k]) + ' ' + e.from + '-' + (e.to === NOW ? _t('today') : e.to) + '">' +
        '<i style="--c:' + eraColor(e.k) + '"></i>' + (e.preset === NOW ? _t('today') : esc(_t('band')[e.k] || _t('era')[e.k]) + ' <small>' + e.preset + '</small>') + '</button>';
    }).join('');
  }
  function buildTimebar() {
    $('track').setAttribute('aria-valuemax', NOW);
    paintBands();
    $('eraChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('.chip');
      if (b) { stopPlay(); setYear(+b.getAttribute('data-y'), { force: true }); }
    });
    var track = $('track'), dragging = false;
    function fromEvent(ev) {
      var r = track.getBoundingClientRect();
      setYear(fracToYear((ev.clientX - r.left) / r.width), { force: true });
    }
    track.addEventListener('pointerdown', function (ev) {
      dragging = true; stopPlay();
      try { track.setPointerCapture(ev.pointerId); } catch (e) { /* 무시 */ }
      fromEvent(ev); ev.preventDefault(); track.focus({ preventScroll: true });
    });
    track.addEventListener('pointermove', function (ev) { if (dragging) fromEvent(ev); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (n) {
      track.addEventListener(n, function () { dragging = false; });
    });
    track.addEventListener('keydown', function (ev) {
      var d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[ev.key];
      if (d) { stopPlay(); setYear(S.year + d, { force: true }); ev.preventDefault(); }
      else if (ev.key === 'Home') { setYear(YMIN, { force: true }); ev.preventDefault(); }
      else if (ev.key === 'End') { setYear(NOW, { force: true }); ev.preventDefault(); }
    });
    [['stepB10', -10], ['stepB1', -1], ['stepF1', 1], ['stepF10', 10]].forEach(function (p) {
      var b = $(p[0]), rep = 0, wait = 0;
      var go = function () { stopPlay(); setYear(S.year + p[1], { force: true }); };
      b.addEventListener('click', function (ev) { if (ev.detail === 0) go(); });
      b.addEventListener('pointerdown', function () { go(); wait = setTimeout(function () { rep = setInterval(go, 90); }, 420); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (n) {
        b.addEventListener(n, function () { clearTimeout(wait); clearInterval(rep); });
      });
    });
    $('btnPlay').addEventListener('click', function () { S.playing ? stopPlay() : startPlay(); });
    var inp = $('yearInput');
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
    $('btnPanel').addEventListener('click', function () { setTab('places'); $('panel').classList.add('open'); });
    $('btnWalks').addEventListener('click', function () { setTab('walks'); $('panel').classList.add('open'); });
    $('tabPlaces').addEventListener('click', function () { setTab('places'); });
    $('tabWalks').addEventListener('click', function () { setTab('walks'); });
    $('walks').addEventListener('click', function (ev) { var li = ev.target.closest('[data-walk]'); if (li) openWalk(li.getAttribute('data-walk')); });
    Array.prototype.forEach.call(document.querySelectorAll('.langbtn'), function (b) { b.addEventListener('click', function () { setLang(LANG === 'ko' ? 'en' : 'ko'); }); });
    $('walkbar').addEventListener('click', onWalkClick);
    $('btnPanelClose').addEventListener('click', function () { $('panel').classList.remove('open'); });
    var card = $('card'), sy = null; // 폰: 카드 위쪽을 밀어 올리면 커지고, 내리면 작아지거나 닫힌다
    card.addEventListener('touchstart', function (ev) {
      var t = ev.touches[0]; sy = isNarrow() && ev.touches.length === 1 && t.clientY - card.getBoundingClientRect().top < 72 ? t.clientY : null;
    }, { passive: true });
    card.addEventListener('touchend', function (ev) {
      if (sy == null) return;
      var dy = ev.changedTouches[0].clientY - sy; sy = null;
      if (dy < -36) card.classList.add('tall');
      else if (dy > 36) { if (card.classList.contains('tall')) card.classList.remove('tall'); else closeCard(); }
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
      '<div class="lg"><i class="num">1</i>' + _t('lg7') + '</div>' +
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
  function cardTop(cls) {
    return '<button class="card-grip" id="cardGrip" aria-label="' + _t('grip') + '"></button>' +
      '<button class="iconbtn card-close" id="cardClose" aria-label="' + _t('close') + '">' + X_SVG + '</button><div class="card-scroll card' + (cls || '') + '">';
  }
  function renderCard(it) {
    var c = eraColor(it.era), h = cardTop(), en = LANG === 'en', stop = stopHtml(it);
    h += '<div class="card-tags">' + (stop ? '<span class="tag stopno">' + (S.stop + 1) + ' / ' + walkById[S.walk].stops.length + '</span>' : '') +
      '<span class="tag era" style="--c:' + c + '">' + esc(_t('era')[it.era]) + '</span>' + (stop ? '' : '<span class="tag">' + esc(typeName(it.type)) + '</span>') +
      (it.today === 'gone' ? '<span class="tag">' + _t('tagGone') + '</span>' : '') + (stop ? '' : '<span class="tag src">' + _t(it.src === 'khs' ? 'srcKhs' : 'srcHand') + '</span>') + '</div>';
    h += '<h2>' + esc(L(it, 'short')) + '</h2>';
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
    h += '<dl class="facts">';
    h += '<dt>' + _t('fBuilt') + '</dt><dd>' + esc(L(it, 'built')) + '</dd>';
    var arch = L(it, 'arch'), use1 = L(it, 'useThen'), use2 = L(it, 'useNow'), site = L(it, 'siteNow'), desig = L(it, 'desig'), sum = L(it, 'summary'), see = L(it, 'see');
    if (it.style) h += '<dt>' + _t('fStyle') + '</dt><dd>' + esc(it.style[LANG]) + (it.style.f ? '<small class="stylef">' + esc(en ? it.style.fe : it.style.f) + '</small>' : '') + '<span class="stylechips">' + it.style.k.map(function (k) {
      return '<button data-style="' + k + '" title="' + _t('styleTip') + '">' + esc(_t('style')[k]) + ' ' + DATA.items.filter(function (x) { return x.style && x.style.k.indexOf(k) >= 0; }).length + '</button>'; }).join('') + '</span></dd>';
    if (arch) h += '<dt>' + _t('fArch') + '</dt><dd>' + esc(arch) + '</dd>';
    var showNow = use2 && !(it.today === 'gone' && site) && use2 !== use1;
    if (use1 || showNow) h += '<dt>' + _t('fUse') + '</dt><dd>' + esc(use1 || _t('fNoRec')) + (showNow ? ' → ' + esc(use2) : '') + '</dd>';
    if (site) h += '<dt>' + _t('fSite') + '</dt><dd>' + esc(site) + '</dd>';
    if (desig) h += '<dt>' + _t('fDesig') + '</dt><dd>' + esc(desig) + '</dd>';
    if (it.addr) h += '<dt>' + _t('fAddr') + '</dt><dd>' + esc(it.addr) + '</dd>';
    h += '</dl>';
    if (sum) h += '<p class="summary">' + esc(sum) + '</p>';
    if (it.visit) h += '<div class="visit"><b>' + _t('wTip') + '</b> ' + esc(it.visit[LANG]) + ' <small>' + _t('visitAsof') + '</small></div>';
    if (see) h += '<h3>' + _t('hSee') + '</h3><div class="see">' + esc(see) + '</div>';
    if (it.events && it.events.length) {
      h += '<h3>' + _t('hEvents') + '</h3><ul class="events">' + it.events.map(function (e, i) {
        var yr = e.y + (e.y2 && e.y2 !== e.y ? (en ? '-' : '~') + (Math.floor(e.y / 100) === Math.floor(e.y2 / 100) ? String(e.y2).slice(-2) : e.y2) : '');
        var w = en && EN[it.id] ? EN[it.id].ev[i] : e.w;
        return '<li><span class="yr" data-goyear="' + clamp(e.y, YMIN, NOW) + '" title="' + _t('goYear') + '">' + yr + '</span><span><span class="k">' + esc(_t('evt')[e.t] || _t('evElse')) + '</span>' + esc(w || '') + '</span></li>';
      }).join('') + '</ul>';
    }
    if (it.notes && it.notes.length) h += en ? '<p class="ennote">' + _t(it.notes.length === 1 ? 'notes1' : 'notes', { n: it.notes.length }) + '</p>'
      : '<details class="notebox"><summary>' + _t('notes', { n: it.notes.length }) + '</summary><ul class="notes">' + it.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul></details>';
    var nm = encodeURIComponent(it.short.replace(/[,]/g, ' ')), A = function (u, s, cls) { return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(u) + '" target="_blank" rel="noopener">' + s + '</a>'; };
    h += '<div class="links">';
    if (it.portal) {
      var k = it.id.split('-');
      h += A(en && EN[it.id] && EN[it.id].kr ? 'https://english.khs.go.kr/chaen/search/selectGeneralSearchDetail.do?mn=EN_02_02&sCcebKdcd=' + k[1] + '&ccebAsno=' + k[2] + '&sCcebCtcd=' + k[3] : it.portal, _t('portal'), 'primary');
    }
    if (en) h += A('https://www.google.com/maps/search/?api=1&query=' + it.lat + ',' + it.lon, _t('google'));
    h += A('https://map.kakao.com/link/to/' + nm + ',' + it.lat + ',' + it.lon, _t('kakaoTo')) + A('https://map.kakao.com/link/map/' + nm + ',' + it.lat + ',' + it.lon, _t('kakaoAt'));
    if (!en && it.today !== 'gone') h += A('https://map.naver.com/p/search/' + encodeURIComponent(it.short), _t('naver'));
    h += '</div>';
    if (it.sources && it.sources.length) h += '<h3>' + _t('hSrc') + '</h3>' + srcList(it.sources);
    return h + '</div>';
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
    card.hidden = false;
    var cl = $('cardClose'); if (cl) cl.addEventListener('click', closeCard);
    var gr = $('cardGrip'); if (gr) gr.addEventListener('click', function () { card.classList.toggle('tall'); });
    card.onclick = function (ev) {
      if (onWalkClick(ev)) return;
      var sb = ev.target.closest('[data-style]');
      if (sb) { setTab('places'); $('q').value = _t('style')[sb.getAttribute('data-style')]; S.query = $('q').value; renderList(); $('list').scrollTop = 0; $('panel').classList.add('open'); return; }
      var g = ev.target.closest('[data-goyear]');
      if (g) { stopPlay(); setYear(+g.getAttribute('data-goyear'), { force: true }); return; }
      var pk = ev.target.closest('[data-pick]');
      if (pk) { pk.getAttribute('data-isq') ? selectQ(pk.getAttribute('data-pick')) : select(pk.getAttribute('data-pick'), { fromMap: true }); return; }
      var lb = ev.target.closest('#lifeBar');
      if (lb) { var r = lb.getBoundingClientRect(); stopPlay(); setYear(fracToYear((ev.clientX - r.left) / r.width), { force: true }); }
    };
    var sc = card.querySelector('.card-scroll'); if (sc) sc.scrollTop = 0;
  }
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
    openCard(renderCard(it));
    compute(); markListSel();
    if (isNarrow()) $('panel').classList.remove('open');
    var p = posAt(it, S.year);
    setTimeout(function () { ensureVisible(p.lon, p.lat, !!opt.fly, opt.fly ? 15.2 : 0); }, 30);
    writeHash();
  }
  function selectQ(id, opt) {
    opt = opt || {};
    var q = qById[id]; if (!q) return;
    S.selQ = id; S.sel = null;
    var h = cardTop(' qcard') + '<div class="card-tags"><span class="tag" style="background:#2f4858;color:#fff">' + _t('qTag') + '</span><span class="tag src">' + _t('qMine') + '</span></div>' +
      '<h2>' + esc(q.title) + '</h2><div class="formal">' + esc(q.where) + '</div>' +
      '<p class="qtext">' + esc(q.q) + '</p>' + (q.said ? '<p class="said">"' + esc(q.said) + '"</p>' : '') +
      '<span class="pending">' + esc(QS.status) + '</span>' +
      '<h3>' + _t('qTodo') + '</h3><div class="see">' + esc(q.todo) + '</div>' +
      '<h3>' + _t('hSrc') + '</h3><ul class="sources"><li>' + esc(QS.source) + '</li><li>' + _t('qNote') + '</li></ul></div>';
    openCard(h);
    updateSel(); markListSel();
    if (isNarrow()) $('panel').classList.remove('open');
    if (q.lat != null) setTimeout(function () { ensureVisible(q.lon, q.lat, !!opt.fly, opt.fly ? 15 : 0); }, 30);
    else toast(_t('qNoPos'));
  }
  function showPicker(hits) {
    var h = cardTop() + '<h2>' + _t('pick', { n: hits.length }) + '</h2><div class="formal">' + _t('pickS') + '</div><ul class="pick">' +
      hits.slice(0, 10).map(function (x) {
        if (x.q) { var q = qById[x.id]; return '<li data-pick="' + esc(x.id) + '" data-isq="1"><span class="dot" style="--c:#2f4858;border-radius:3px"></span><span><div class="nm">' + esc(q.title) + '</div><div class="sub">' + _t('qTag') + '</div></span></li>'; }
        var it = byId[x.id];
        return '<li data-pick="' + esc(x.id) + '"><span class="dot" style="--c:' + eraColor(it.era) + '"></span><span><div class="nm">' + esc(L(it, 'short')) + '</div><div class="sub">' + esc(typeName(it.type)) + ' · ' + esc(L(it, 'built')) + '</div></span></li>';
      }).join('') + '</ul></div>';
    S.sel = null; S.selQ = null;
    openCard(h); updateSel(); markListSel();
  }
  function closeCard() {
    $('card').hidden = true; $('card').innerHTML = '';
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
    $('tabWalksN').textContent = WALKS.items.length;
    $('walks').innerHTML = '<p class="walks-intro">' + _t('wIntro') + '</p>' + WALKS.groups.map(function (g) {
      var a = WALKS.items.filter(function (w) { return w.g === g.id; });
      return a.length ? '<h3>' + esc(g[LANG]) + '</h3><ul>' + a.map(function (w) {
        var n = stampCount(w);
        return '<li><button data-walk="' + esc(w.id) + '"' + (S.walk === w.id ? ' class="sel"' : '') + '><span class="nm">' + esc(w.t[LANG]) + '</span><span class="sub">' + walkMeta(w) +
          (n ? ' <b class="stampn">' + _t('wStampN', { a: n, n: w.stops.length }) + '</b>' : '') + '</span></button></li>';
      }).join('') + '</ul>' : '';
    }).join('');
  }
  function drawNum(n, cur, done) {
    var px = 2, size = 34 * px, m = size / 2, c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d'), ink = done ? '#2e7d32' : (dark ? '#f1eee8' : '#1f1d1a'), paper = done ? '#ffffff' : (dark ? '#1c1b19' : '#ffffff'), r = cur ? 14 : 10.5;
    g.beginPath(); g.arc(m, m, (r + 2) * px, 0, 6.2832); g.fillStyle = dark && !done ? '#1c1b19' : '#ffffff'; g.fill();
    g.beginPath(); g.arc(m, m, r * px, 0, 6.2832); g.fillStyle = ink; g.fill();
    g.fillStyle = paper; g.font = 'bold ' + ((cur ? 15 : 12) * px) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), m, m + 0.8 * px);
    return g.getImageData(0, 0, size, size);
  }
  function stopFeature(s, i, w) {
    var near = 0, done = !!stamps[s.id], cur = S.stop === i, key = 'num' + (i + 1) + (cur ? 'c' : '') + (done ? 'd' : '');
    for (var k = 0; k < i; k++) if (Math.abs(w.stops[k].p[0] - s.p[0]) < 0.00012 && Math.abs(w.stops[k].p[1] - s.p[1]) < 0.0001) near++;
    if (!map.hasImage(key)) map.addImage(key, drawNum(i + 1, cur, done), { pixelRatio: 2 });
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [s.p[0] + near * 0.00018, s.p[1]] }, // 같은 자리에 겹친 번호는 옆으로 조금 옮긴다
      properties: { id: s.id, n: i, icon: key, short: byId[s.id] ? L(byId[s.id], 'short') : '', sort: cur ? 100 : i } };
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
    b.hidden = !w; document.documentElement.classList.toggle('walking', !!w);
    if (!w) return;
    var i = S.stop, n = w.stops.length, arrow = function (act, d, dis) {
      return '<button class="iconbtn" data-act="' + act + '" aria-label="' + _t(act === 'prev' ? 'wPrev' : 'wNext') + '"' + (dis ? ' disabled' : '') + '><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
    };
    b.innerHTML = arrow('prev', 'M15 5l-7 7 7 7', i == null) +
      '<button class="wb-main" data-act="open"><span class="wb-t">' + esc(w.t[LANG]) + '</span><span class="wb-s">' + (i == null ? walkMeta(w) : (i + 1) + '/' + n + ' · ' + esc(L(byId[w.stops[i].id], 'short'))) + '</span></button>' +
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
    openCard(renderWalk(w), 'walkcard');
    if (isNarrow()) $('panel').classList.remove('open');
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
    openCard(renderCard(byId[S.sel]));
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
    var s = w.stops[i], nx = w.stops[i + 1], done = !!stamps[s.id];
    var h = '<div class="stop"><p class="say">' + esc(s[LANG]) + '</p>';
    h += '<div class="stop-year">' + (s.y === NOW ? '' : _t('wYear', { y: s.y }) + ' <button data-act="now">' + _t('wSeeNow') + '</button>') + '</div>';
    h += '<div class="stop-nav"><button data-act="stamp" class="stamp' + (done ? ' on' : '') + '" aria-pressed="' + done + '" title="' + _t('wStampTip') + '">' + _t(done ? 'wStamped' : 'wStamp') + '</button>';
    if (nx) h += '<button data-act="next" class="next"><b>' + _t('wNextTo', { p: esc(L(byId[nx.id], 'short')) }) + '</b><small>' + fmtDist(w.legs[i]) + ' · ' + fmtTime(w.legs[i]) + '</small></button>';
    else h += '<button data-act="overview" class="next"><b>' + _t('wEnd') + '</b><small>' + _t('wAll') + '</small></button>';
    h += '</div>';
    h += '<div class="stop-links"><button data-act="prev">' + (i ? '← ' + _t('wPrev') : _t('wAll')) + '</button>' + (i ? '<button data-act="overview">' + _t('wAll') + '</button>' : '');
    if (nx) {
      var a = encodeURIComponent(it.short.replace(/,/g, ' ')) + ',' + s.p[1] + ',' + s.p[0], b = encodeURIComponent(byId[nx.id].short.replace(/,/g, ' ')) + ',' + nx.p[1] + ',' + nx.p[0];
      h += '<a class="kakao" href="https://map.kakao.com/link/by/walk/' + a + '/' + b + '" target="_blank" rel="noopener">' + _t('wKakaoNext') + '</a>';
    }
    return h + '</div></div>';
  }
  function renderWalk(w) {
    var g = WALKS.groups.filter(function (x) { return x.id === w.g; })[0], n = stampCount(w), first = 0;
    while (first < w.stops.length && stamps[w.stops[first].id]) first++;
    if (first >= w.stops.length) first = 0;
    var h = cardTop() + '<div class="card-tags"><span class="tag">' + esc(g[LANG]) + '</span>' + (n ? '<span class="tag stampn">' + _t('wStampN', { a: n, n: w.stops.length }) + '</span>' : '') + '</div>';
    h += '<h2>' + esc(w.t[LANG]) + '</h2><div class="formal">' + walkMeta(w) + '. ' + _t('wTimeNote') + '</div>';
    h += '<p class="summary">' + esc(w.intro[LANG]) + '</p>';
    if (w.tip) h += '<div class="see"><b>' + _t('wTip') + '</b> ' + esc(w.tip[LANG]) + '</div>';
    h += '<button class="startbtn" data-act="go" data-n="' + first + '">' + (first ? _t('wResume', { n: first + 1 }) : _t('wStart')) + '</button>';
    h += '<h3>' + _t('wStops') + '</h3><ol class="stops">' + w.stops.map(function (s, i) {
      var it = byId[s.id];
      return '<li' + (stamps[s.id] ? ' class="done"' : '') + '><button data-act="go" data-n="' + i + '"><i>' + (i + 1) + '</i><span><span class="nm">' + esc(L(it, 'short')) + '</span><span class="sub">' + (s.y === NOW ? _t('today') : _t('yearOf', { y: s.y })) +
        (it.today === 'gone' ? ' · ' + _t('tagGone') : '') + '</span></span></button>' + (w.legs[i] != null ? '<span class="leg">' + fmtDist(w.legs[i]) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
    if (w.src && w.src.length) h += '<h3>' + _t('wSrc') + '</h3>' + srcList(w.src);
    return h + '</div>';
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
    else if (act === 'now') travel(NOW);
    else if (act === 'stamp') {
      var id = w.stops[S.stop].id;
      if (stamps[id]) delete stamps[id]; else stamps[id] = new Date().toISOString().slice(0, 10);
      saveStamps(); drawWalk(); paintWalks();
      b.classList.toggle('on', !!stamps[id]); b.setAttribute('aria-pressed', !!stamps[id]); b.textContent = _t(stamps[id] ? 'wStamped' : 'wStamp');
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
    }
    var get = ART ? function (u) { return Promise.resolve(JSON.parse($('d-' + u.replace(/^data\/|\.\w+$/g, '')).textContent)); } : function (u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }); };
    Promise.all([get('data/buildings.json?v=c8131cad'), PUB ? { items: [] } : get('data/questions.json'), get('data/wall.geojson?v=ad807c11'), loadStyle(), get('data/en.json?v=5217674f'), get('data/courses.json?v=a2a08994')]).then(function (res) {
      DATA = res[0]; QS = res[1]; WALL = res[2]; EN = res[4]; WALKS = res[5];
      WALKS.items.forEach(function (w) { walkById[w.id] = w; });
      DATA.items.forEach(function (it) { byId[it.id] = it; });
      QS.items.forEach(function (q) { qById[q.id] = q; });
      if (!QS.items.length) $('tglQ').hidden = true;
      buildTimebar(); buildPanel();
      var tb = $('timebar'), syncH = function () { document.documentElement.style.setProperty('--tb-h', tb.offsetHeight + 'px'); };
      syncH();
      if ('ResizeObserver' in window) new ResizeObserver(syncH).observe(tb); else window.addEventListener('resize', syncH);
      S.year = NOW; $('yearInput').value = NOW; $('thumb').style.left = '100%';
      initMap(res[3]);
      if (ART) { $('btnLocate').hidden = true; watchTheme(); } else $('btnLocate').addEventListener('click', locate);
      $('btnHome').addEventListener('click', function () { map.fitBounds(HOME, { padding: mapPadding(), duration: 700 }); });
      document.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') { if ($('panel').classList.contains('open')) $('panel').classList.remove('open'); else if (!$('card').hidden) closeCard(); }
      });
    }).catch(function (e) {
      document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;display:grid;place-items:center;background:var(--bg);z-index:99;padding:24px;text-align:center">' + _t('failed') + '<br>' + _t(ART || PUB ? 'failArt' : 'failPc') + '<br><small>' + esc(e.message) + '</small></div>');
    });
  }
  window.__app = { state: S, setYear: setYear, select: select, setLang: setLang, openWalk: openWalk, goStop: goStop, leaveWalk: leaveWalk, stateAt: stateAt, data: function () { return DATA; }, walks: function () { return WALKS; } };
  boot();
})();
