/**
 * Dashboard orchestration — light Glassmorphism edition.
 *
 * Live SSE updates, dark/light theme toggle, multi-word trend chart,
 * hotword row click → auto-select trend chip.
 */
(function () {
  'use strict';

  // ── DOM refs ──
  var statusDot = document.getElementById('statusDot');
  var statusText = document.getElementById('statusText');
  var clock = document.getElementById('clock');
  var topKInput = document.getElementById('topKInput');
  var trendWordChips = document.getElementById('trendWordChips');
  var liveIndicator = document.getElementById('liveIndicator');
  var themeToggle = document.getElementById('themeToggle');

  // ── Components ──
  var table = null;
  if (typeof HotwordTable !== 'undefined') {
    table = new HotwordTable('hotwordBody');
  }

  var chart = null;
  try {
    if (typeof echarts !== 'undefined') {
      chart = new ChartManager('trendChart');
    }
  } catch (e) { /* nop */ }

  var cloud = null;
  try {
    if (typeof WordCloud !== 'undefined') {
      cloud = new WordCloud('wordCloudCanvas', {
        maxWords: 50,
        colorTop: '#7c3aed',
        colorBottom: '#ec4899',
        bgColor: 'rgba(255,255,255,0)',
        fontMin: 12,
        fontMax: 68,
      });
    }
  } catch (e) { /* nop */ }

  // ── State ──
  var selectedWords = [];
  var currentHotWords = [];

  // ═══════════════════════════════════════════════════════
  // Theme toggle
  // ═══════════════════════════════════════════════════════

  var THEME_KEY = 'hotwords-theme';

  function getTheme() {
    var stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeToggle) themeToggle.textContent = theme === 'dark' ? '☀️' : '🌙';
    localStorage.setItem(THEME_KEY, theme);
    // Re-render word cloud with new theme colors
    if (cloud && currentHotWords.length > 0) {
      setTimeout(function () { cloud.render(currentHotWords); }, 100);
    }
    // Update chart theme
    if (chart && typeof chart.setDarkMode === 'function') {
      chart.setDarkMode(theme === 'dark');
    }
  }

  function toggleTheme() {
    var current = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
  }
  applyTheme(getTheme());

  // Listen for OS theme changes
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
      if (!localStorage.getItem(THEME_KEY)) {
        applyTheme(e.matches ? 'dark' : 'light');
      }
    });
  }

  // ═══════════════════════════════════════════════════════
  // Toast notification
  // ═══════════════════════════════════════════════════════

  function toast(msg, type) {
    type = type || 'info';
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () {
      el.classList.add('hiding');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
    }, 2500);
  }

  // ═══════════════════════════════════════════════════════
  // LiveFeed — SSE event stream consumer
  // ═══════════════════════════════════════════════════════

  var _hotwordsThrottle = 0;
  var _cloudThrottle = 0;
  var _statsThrottle = 0;
  var _trendThrottle = 0;

  function LiveFeed() {
    var es = null;
    var reconnectDelay = 1000;  // start at 1s
    var maxDelay = 30000;       // cap at 30s
    var connected = false;

    function setStatus(state) {
      connected = (state === 'connected');
      if (!liveIndicator) return;
      liveIndicator.className = state;
      if (state === 'connected') {
        liveIndicator.innerHTML = '⚡ 实时';
      } else if (state === 'reconnecting') {
        liveIndicator.innerHTML = '🔗 重连中...';
      } else {
        liveIndicator.innerHTML = '⚡ 离线';
      }
      // Also update the legacy status dot
      if (statusDot) {
        statusDot.className = 'status-dot ' + (state === 'connected' ? 'green pulse' : state === 'reconnecting' ? 'yellow' : 'red');
      }
      if (statusText) {
        statusText.textContent = state === 'connected' ? '实时连接' : state === 'reconnecting' ? '重连中' : '已断开';
      }
    }

    function connect() {
      if (es) {
        try { es.close(); } catch (e) { /* ignore */ }
      }

      es = new EventSource('/api/v1/events');

      es.addEventListener('connected', function () {
        setStatus('connected');
        reconnectDelay = 1000;
      });

      es.addEventListener('hotwords', function (e) {
        if (!connected) return;
        var now = Date.now();
        if (now - _hotwordsThrottle < 2000) return;
        _hotwordsThrottle = now;
        try {
          var data = JSON.parse(e.data);
          currentHotWords = data.words || [];
          var k = parseInt(topKInput.value) || 10;
          if (table && currentHotWords.length > 0) {
            table.update(currentHotWords.slice(0, k));
            var winEl = document.getElementById('windowInfo');
            if (winEl) winEl.textContent = '窗口: ' + (data.windowStart || '--') + ' – ' + (data.windowEnd || '--');
            buildWordChips(currentHotWords);
            wireHotwordRowClicks();
          }
        } catch (err) { /* skip malformed */ }
      });

      es.addEventListener('stats', function (e) {
        if (!connected) return;
        var now = Date.now();
        if (now - _statsThrottle < 3000) return;
        _statsThrottle = now;
        try { renderStats(JSON.parse(e.data)); } catch (err) { /* skip */ }
      });

      es.addEventListener('trends', function (e) {
        if (!connected) return;
        var now = Date.now();
        if (now - _trendThrottle < 3000) return;
        _trendThrottle = now;
        // Auto-refresh trend chart only if words are selected
        if (selectedWords.length > 0) {
          refreshTrendChart();
        }
      });

      es.addEventListener('status', function (e) {
        try {
          var d = JSON.parse(e.data);
          if (d.status === 'paused') {
            if (statusText) statusText.textContent = '已暂停';
          } else if (d.status === 'running') {
            if (statusText && connected) statusText.textContent = '实时连接';
          }
        } catch (err) { /* skip */ }
      });

      // Word cloud auto-refresh on hotwords (slower throttle)
      es.addEventListener('hotwords', function () {
        if (!connected) return;
        var now = Date.now();
        if (now - _cloudThrottle < 5000) return;
        _cloudThrottle = now;
        if (cloud && currentHotWords.length > 0) {
          cloud.render(currentHotWords);
        }
      });

      es.onopen = function () {
        setStatus('connected');
        reconnectDelay = 1000;
      };

      es.onerror = function () {
        setStatus('reconnecting');
        try { es.close(); } catch (e2) { /* ignore */ }
        es = null;
        setTimeout(function () {
          reconnectDelay = Math.min(reconnectDelay * 2, maxDelay);
          connect();
        }, reconnectDelay);
      };
    }

    connect();
    return {
      isConnected: function () { return connected; },
    };
  }

  // ═══════════════════════════════════════════════════════
  // Data fetching (manual / fallback)
  // ═══════════════════════════════════════════════════════

  function fetchHotwords(k) {
    return fetch('/api/v1/hotwords?k=' + (k || 50))
      .then(function (r) { return r.json(); });
  }

  function refreshHotwordTable() {
    var k = parseInt(topKInput.value) || 10;
    fetchHotwords(Math.max(k, 20)).then(function (data) {
      currentHotWords = data.words || [];
      if (table && currentHotWords.length > 0) {
        table.update(currentHotWords.slice(0, k));
        var winEl = document.getElementById('windowInfo');
        if (winEl) winEl.textContent = '窗口: ' + data.windowStart + ' – ' + data.windowEnd;
        buildWordChips(currentHotWords);
        wireHotwordRowClicks();
      }
    }).catch(function () {
      // SSE may not be connected yet, silently retry later
    });
  }

  function refreshWordCloud() {
    if (!cloud) return;
    fetchHotwords(50).then(function (data) {
      if (data.words && data.words.length > 0) {
        currentHotWords = data.words;
        cloud.render(data.words);
      }
    });
  }

  function refreshTrendChart() {
    if (!chart) return;
    var words = selectedWords.filter(Boolean);
    if (words.length === 0) { chart.clear(); return; }
    fetch('/api/v1/trends?multi=' + encodeURIComponent(words.join(',')) + '&buckets=200')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data.timePoints && data.timePoints.length > 0) {
          chart.loadTrend(data.timePoints, data.series, data.videoDurationSec || 0);
        } else { chart.clear(); }
      })
      .catch(function () { chart.clear(); });
  }

  function refreshStatsPanel() {
    fetch('/api/v1/stats')
      .then(function (r) { return r.json(); })
      .then(renderStats);
  }

  // ═══════════════════════════════════════════════════════
  // Word chips for trend chart
  // ═══════════════════════════════════════════════════════

  function buildWordChips(words) {
    if (!trendWordChips) return;
    var top = words.slice(0, 15);
    var html = '';
    for (var i = 0; i < top.length; i++) {
      var w = top[i].word;
      var isSel = selectedWords.indexOf(w) !== -1;
      html += '<span class="word-chip' + (isSel ? ' selected' : '') + '" data-word="' + esc(w) + '">' +
        esc(w) + '<span class="text-[0.6rem] opacity-70"> ' + top[i].count + '</span></span>';
    }
    trendWordChips.innerHTML = html;

    var chips = trendWordChips.querySelectorAll('.word-chip');
    for (var j = 0; j < chips.length; j++) {
      chips[j].addEventListener('click', function () {
        toggleWordChip(this);
      });
    }
  }

  function toggleWordChip(chipEl) {
    var word = chipEl.getAttribute('data-word');
    if (!word) return;
    var idx = selectedWords.indexOf(word);
    if (idx !== -1) {
      selectedWords.splice(idx, 1);
      chipEl.classList.remove('selected');
    } else {
      if (selectedWords.length >= 8) {
        var old = selectedWords.shift();
        var oldChip = trendWordChips.querySelector('[data-word="' + esc(old) + '"]');
        if (oldChip) oldChip.classList.remove('selected');
      }
      selectedWords.push(word);
      chipEl.classList.add('selected');
    }
    refreshTrendChart();
  }

  // ── Hotword row click → auto-select trend chip ──
  function wireHotwordRowClicks() {
    var rows = document.querySelectorAll('#hotwordBody tr');
    for (var i = 0; i < rows.length; i++) {
      rows[i].addEventListener('click', function () {
        var wordEl = this.querySelector('.word');
        if (!wordEl) return;
        var word = wordEl.textContent.replace(/[▲▼\d]/g, '').trim();
        if (!word) return;

        var chip = trendWordChips.querySelector('[data-word="' + esc(word) + '"]');
        if (chip) {
          toggleWordChip(chip);
        } else if (selectedWords.length < 8) {
          selectedWords.push(word);
          buildWordChips(currentHotWords);
          var newChip = trendWordChips.querySelector('[data-word="' + esc(word) + '"]');
          if (newChip) newChip.classList.add('selected');
          refreshTrendChart();
        }

        // Switch to trend tab
        var trendTabBtn = document.querySelector('.tab-btn[data-tab="trend"]');
        if (trendTabBtn && !trendTabBtn.classList.contains('active')) {
          trendTabBtn.click();
        }
      });
    }
  }

  // ═══════════════════════════════════════════════════════
  // Tab switching
  // ═══════════════════════════════════════════════════════

  var tabBtns = document.querySelectorAll('.tab-btn');
  var tabTrend = document.getElementById('tabTrend');
  var tabHistory = document.getElementById('tabHistory');

  for (var ti = 0; ti < tabBtns.length; ti++) {
    tabBtns[ti].addEventListener('click', function () {
      var target = this.getAttribute('data-tab');
      for (var j = 0; j < tabBtns.length; j++) {
        tabBtns[j].classList.remove('active');
      }
      this.classList.add('active');
      if (target === 'trend') {
        if (tabTrend) tabTrend.classList.remove('hidden');
        if (tabHistory) tabHistory.classList.add('hidden');
        if (chart) chart.resize();
      } else {
        if (tabTrend) tabTrend.classList.add('hidden');
        if (tabHistory) tabHistory.classList.remove('hidden');
      }
    });
  }

  // ═══════════════════════════════════════════════════════
  // Button wiring
  // ═══════════════════════════════════════════════════════

  var btnHot = document.getElementById('refreshHotwordsBtn');
  if (btnHot) btnHot.addEventListener('click', function () { refreshHotwordTable(); btnDone(btnHot); });

  var btnCloud = document.getElementById('refreshCloudBtn');
  if (btnCloud) btnCloud.addEventListener('click', function () { refreshWordCloud(); btnDone(btnCloud); });

  var btnTrendChart = document.getElementById('refreshTrendChartBtn');
  if (btnTrendChart) btnTrendChart.addEventListener('click', function () { refreshTrendChart(); btnDone(btnTrendChart); });

  var btnStats = document.getElementById('refreshStatsBtn');
  if (btnStats) btnStats.addEventListener('click', function () { refreshStatsPanel(); btnDone(btnStats); });

  topKInput.addEventListener('change', function () {
    var k = parseInt(topKInput.value, 10);
    if (k > 0 && k <= 100) {
      fetch('/api/v1/window', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ top_k: k }),
      }).then(refreshHotwordTable);
    }
  });

  // ═══════════════════════════════════════════════════════
  // Bilibili fetch + history
  // ═══════════════════════════════════════════════════════

  var biliUrlInput = document.getElementById('biliUrlInput');
  var biliFetchBtn = document.getElementById('biliFetchBtn');
  var biliLoadBtn = document.getElementById('biliLoadBtn');
  var biliStatus = document.getElementById('biliStatus');
  var biliActions = document.getElementById('biliActions');
  var biliResult = document.getElementById('biliResult');
  var biliHistory = document.getElementById('biliHistory');
  var biliHistoryList = document.getElementById('biliHistoryList');
  var biliClearBtn = document.getElementById('biliClearHistory');
  var lastFetchedFile = null;

  var BILI_HISTORY_KEY = 'hotwords-bili-history';
  var MAX_HISTORY = 20;

  function loadBiliHistory() {
    try { return JSON.parse(localStorage.getItem(BILI_HISTORY_KEY) || '[]'); } catch (e) { return []; }
  }

  function renderBiliHistory() {
    var history = loadBiliHistory();
    if (!history.length) { if (biliHistory) biliHistory.classList.add('hidden'); return; }
    if (biliHistory) biliHistory.classList.remove('hidden');
    if (!biliHistoryList) return;

    biliHistoryList.innerHTML = history.map(function (h, i) {
      return '<li class="bili-history-item" data-idx="' + i + '">' +
        '<div class="bhi-left">' +
          '<div class="bhi-title" title="' + esc(h.title) + '">' + esc(h.title) + '</div>' +
          '<div class="bhi-meta">' +
            '<span>BV: ' + esc(h.bvid) + '</span>' +
            '<span>' + (h.danmakuCount || 0) + '条</span>' +
            '<span>' + esc(h.time || '') + '</span>' +
          '</div>' +
        '</div>' +
        '<button class="bhi-delete" data-idx="' + i + '" title="删除">×</button>' +
      '</li>';
    }).join('');

    var items = biliHistoryList.querySelectorAll('.bili-history-item');
    for (var j = 0; j < items.length; j++) {
      items[j].addEventListener('click', function (e) {
        if (e.target.classList.contains('bhi-delete')) return;
        var h = loadBiliHistory()[parseInt(this.dataset.idx)];
        if (h && biliUrlInput) biliUrlInput.value = h.url;
      });
    }
    var dels = biliHistoryList.querySelectorAll('.bhi-delete');
    for (var k = 0; k < dels.length; k++) {
      dels[k].addEventListener('click', function (e) {
        e.stopPropagation();
        var history = loadBiliHistory();
        history.splice(parseInt(this.dataset.idx), 1);
        localStorage.setItem(BILI_HISTORY_KEY, JSON.stringify(history));
        renderBiliHistory();
      });
    }
  }

  function saveBiliHistory(bvid, title, url, danmakuCount) {
    var history = loadBiliHistory();
    history = history.filter(function (h) { return h.bvid !== bvid; });
    history.unshift({ bvid: bvid, title: title, url: url, danmakuCount: danmakuCount, time: new Date().toLocaleString('zh-CN') });
    if (history.length > MAX_HISTORY) history = history.slice(0, MAX_HISTORY);
    localStorage.setItem(BILI_HISTORY_KEY, JSON.stringify(history));
    renderBiliHistory();
  }

  if (biliClearBtn) biliClearBtn.addEventListener('click', function () {
    localStorage.removeItem(BILI_HISTORY_KEY);
    renderBiliHistory();
  });

  if (biliFetchBtn) biliFetchBtn.addEventListener('click', function () {
    var url = (biliUrlInput ? biliUrlInput.value : '').trim();
    if (!url) {
      if (biliStatus) { biliStatus.textContent = '请先粘贴 B站视频链接'; biliStatus.className = 'text-xs mt-2 text-[#ec4899]'; }
      return;
    }
    if (biliStatus) { biliStatus.textContent = '正在抓取弹幕...'; biliStatus.className = 'text-xs mt-2 text-[#7a7596]'; }
    biliFetchBtn.disabled = true;

    fetch('/api/v1/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url }),
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        biliFetchBtn.disabled = false;
        if (data.success) {
          if (biliStatus) { biliStatus.textContent = '✅ 获取成功！视频: ' + data.title + ' | ' + data.danmakuCount + ' 条弹幕'; biliStatus.className = 'text-xs mt-2 text-[#10b981]'; }
          lastFetchedFile = data.file;
          if (biliActions) biliActions.classList.remove('hidden');
          if (biliResult) biliResult.innerHTML = '视频 <strong class="text-[#1e1b3a]">' + esc(data.title) + '</strong> · ' +
            Math.floor(data.duration / 60) + '分' + (data.duration % 60) + '秒 · ' + data.danmakuCount + '条弹幕';
          saveBiliHistory(data.bvid, data.title, url, data.danmakuCount);
          toast('弹幕抓取成功！共 ' + data.danmakuCount + ' 条', 'success');
        } else {
          if (biliStatus) { biliStatus.textContent = '❌ ' + (data.error || '获取失败'); biliStatus.className = 'text-xs mt-2 text-[#ec4899]'; }
          if (biliActions) biliActions.classList.add('hidden');
          toast(data.error || '获取失败', 'error');
        }
      })
      .catch(function (err) {
        biliFetchBtn.disabled = false;
        if (biliStatus) { biliStatus.textContent = '❌ 网络错误: ' + err.message; biliStatus.className = 'text-xs mt-2 text-[#ec4899]'; }
        toast('网络错误: ' + err.message, 'error');
      });
  });

  if (biliLoadBtn) biliLoadBtn.addEventListener('click', function () {
    if (!lastFetchedFile) return;
    biliLoadBtn.disabled = true; biliLoadBtn.textContent = '加载中...';
    fetch('/api/v1/load', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: lastFetchedFile }) })
      .then(function (r) { return r.json(); })
      .then(function () {
        biliLoadBtn.textContent = '✓ 已加载';
        if (biliStatus) { biliStatus.textContent = '✅ 数据已加载！刷新热词和词云查看分析结果'; biliStatus.className = 'text-xs mt-2 text-[#10b981]'; }
        toast('数据加载完成，即将刷新面板', 'success');
        setTimeout(function () { refreshHotwordTable(); refreshWordCloud(); biliLoadBtn.textContent = '📂 加载分析'; biliLoadBtn.disabled = false; }, 800);
      })
      .catch(function (err) {
        biliLoadBtn.disabled = false; biliLoadBtn.textContent = '📂 加载分析';
        if (biliStatus) { biliStatus.textContent = '❌ 加载失败: ' + err.message; biliStatus.className = 'text-xs mt-2 text-[#ec4899]'; }
        toast('加载失败: ' + err.message, 'error');
      });
  });

  // ═══════════════════════════════════════════════════════
  // Stats render
  // ═══════════════════════════════════════════════════════

  function renderStats(data) {
    var set = function (id, val) { var el = document.getElementById(id); if (el) el.textContent = val; };
    set('statUptime', formatDuration(data.uptime_seconds || 0));
    set('statLines', (data.lines_processed || 0).toLocaleString());
    set('statUniqueWords', (data.unique_words || 0).toLocaleString());
    set('statWindowRecords', (data.window_records || 0).toLocaleString());
    set('statTrendBuckets', data.trend_buckets || '0');
    if (data.memory) set('statMemory', data.memory.rss_mb + ' MB');
  }

  // ═══════════════════════════════════════════════════════
  // Helpers
  // ═══════════════════════════════════════════════════════

  function btnDone(btn) {
    var orig = btn.innerHTML;
    btn.innerHTML = '✓';
    btn.disabled = true;
    setTimeout(function () { btn.innerHTML = orig; btn.disabled = false; }, 800);
  }

  function esc(s) {
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  function formatDuration(totalSec) {
    if (totalSec < 60) return totalSec + 's';
    var m = Math.floor(totalSec / 60), s = totalSec % 60;
    if (m < 60) return m + 'm ' + s + 's';
    var h = Math.floor(m / 60); m = m % 60;
    return h + 'h ' + m + 'm';
  }

  // ═══════════════════════════════════════════════════════
  // Clock
  // ═══════════════════════════════════════════════════════
  function tick() {
    clock.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  }
  setInterval(tick, 1000);
  tick();

  // ═══════════════════════════════════════════════════════
  // Init
  // ═══════════════════════════════════════════════════════
  if (statusText) statusText.textContent = '连接中...';
  if (statusDot) { statusDot.className = 'status-dot yellow'; }

  // Start SSE live feed
  var feed = LiveFeed();

  // Initial manual load (SSE will take over once connected)
  renderBiliHistory();
  refreshHotwordTable();
  if (chart) chart.resize();
  setTimeout(function () { refreshWordCloud(); }, 600);

  // Periodic fallback refresh in case SSE is stuck (every 30s)
  setInterval(function () {
    if (!feed.isConnected()) {
      refreshHotwordTable();
      if (cloud && currentHotWords.length === 0) refreshWordCloud();
    }
  }, 30000);
})();
