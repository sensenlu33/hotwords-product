/**
 * History query panel — time-range hot word ranking.
 */
(function () {
  'use strict';

  var startInput = document.getElementById('histStart');
  var endInput = document.getElementById('histEnd');
  var histInfo = document.getElementById('histInfo');
  var chipsDiv = document.getElementById('historyChips');
  var btnRefresh = document.getElementById('refreshHistoryBtn');
  var tbody = document.getElementById('historyBody');

  // Offset in seconds — the earliest timestamp in the dataset.
  // All UI inputs are relative (0 = video start), but API needs absolute seconds.
  var timeOffsetSec = 0;

  // ── API call ──

  function queryHistory(startMin, endMin, k) {
    k = k || 10;
    // Convert relative minutes → absolute seconds for API
    var absStart = (startMin * 60) + timeOffsetSec;
    var absEnd = (endMin * 60) + timeOffsetSec;
    fetch('/api/v1/history?start=' + absStart + '&end=' + absEnd + '&k=' + k)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        renderResult(data, startMin, endMin);
      });
  }

  function renderResult(data, startMin, endMin) {
    // Info line — show absolute range for reference
    if (data.availableRange.start != null) {
      var absStartMin = Math.floor(data.availableRange.start / 60);
      var absEndMin = Math.ceil(data.availableRange.end / 60);
      histInfo.textContent =
        '数据范围: ' + absStartMin + '–' + absEndMin + ' min' +
        '（' + data.availableRange.bucketCount + ' 个时间桶）';
    } else {
      histInfo.textContent = '暂无历史数据';
    }

    // Table
    if (!data.words || data.words.length === 0) {
      tbody.innerHTML = '<tr><td colspan="3" class="empty">该区间暂无数据</td></tr>';
      return;
    }

    var maxCount = data.words[0].count;
    tbody.innerHTML = data.words.map(function (w) {
      var barW = Math.round((w.count / maxCount) * 100);
      return '<tr>' +
        '<td class="hrank">' + w.rank + '</td>' +
        '<td class="hword">' + esc(w.word) + '</td>' +
        '<td>' +
          '<span class="hcount">' + w.count + '</span>' +
          '<span class="hbar-bg"><span class="hbar-fill" style="width:' + barW + '%"></span></span>' +
        '</td>' +
      '</tr>';
    }).join('');

    // Highlight active chip
    var chips = chipsDiv.querySelectorAll('.hchip');
    for (var i = 0; i < chips.length; i++) {
      var c = chips[i];
      var s = parseInt(c.dataset.start);
      var e = parseInt(c.dataset.end);
      c.classList.toggle('active', s === startMin && e === endMin);
    }
  }

  // ── Build quick-select chips from available range ──

  function buildChips(durationSec) {
    // durationSec = total video duration in seconds (end - start)
    if (!durationSec || durationSec <= 0) {
      // Poll for it
      setTimeout(function () {
        fetch('/api/v1/history?start=0&end=999999&k=1')
          .then(function (r) { return r.json(); })
          .then(function (data) {
            if (data.availableRange.end != null) {
              timeOffsetSec = data.availableRange.start || 0;
              var dur = (data.availableRange.end - timeOffsetSec);
              buildChips(dur);
            }
          });
      }, 2000);
      return;
    }

    var totalMin = Math.ceil(durationSec / 60);
    var html = '';
    var step = Math.ceil(totalMin / 10); // ~10 chips
    step = Math.max(step, 5);
    for (var s = 0; s < totalMin; s += step) {
      var e = Math.min(s + step, totalMin);
      html += '<button class="hchip" data-start="' + s + '" data-end="' + e + '">' +
        s + '–' + e + 'min</button>';
    }
    chipsDiv.innerHTML = html;

    // Wire clicks
    var chips = chipsDiv.querySelectorAll('.hchip');
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener('click', function () {
        var ss = parseInt(this.dataset.start);
        var ee = parseInt(this.dataset.end);
        startInput.value = ss;
        endInput.value = ee;
        queryHistory(ss, ee);
        btnDone(btnRefresh);
      });
    }
  }

  // ── Refresh button ──

  btnRefresh.addEventListener('click', function () {
    var s = parseInt(startInput.value) || 0;
    var e = parseInt(endInput.value) || 10;
    if (e < s) { var t = s; s = e; e = t; }
    queryHistory(s, e);
    btnDone(btnRefresh);
  });

  // ── Initial load ──
  buildChips(0);

  // ── Helpers ──

  function esc(str) {
    var d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function btnDone(btn) {
    var orig = btn.innerHTML;
    btn.innerHTML = '✓';
    btn.disabled = true;
    setTimeout(function () {
      btn.innerHTML = orig;
      btn.disabled = false;
    }, 800);
  }
})();
