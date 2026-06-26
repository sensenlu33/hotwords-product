/**
 * ECharts trend chart — light/dark Glassmorphism theme.
 *
 * Features:
 *   - Multi-word area chart with gradient fill (purple → pink)
 *   - X-axis: value axis (seconds), labels in mm:ss format, starts from 0
 *   - Data points placed at actual time positions — no equal-interval compression
 *   - Legend toggle, peak markPoint
 *   - Matching light purple-pink-blue palette
 *   - Dark mode support via setDarkMode()
 */
class ChartManager {
  constructor(domId) {
    this._dom = document.getElementById(domId);
    this._chart = null;
    this._resizeHandler = null;
    this._darkMode = false;
    this._lastData = null;  // cache for theme switch re-render
    if (this._dom && typeof echarts !== 'undefined') {
      this._chart = echarts.init(this._dom);
      this._initEmpty();
    }
  }

  /**
   * Enable/disable dark mode. Re-renders with appropriate colors.
   * @param {boolean} enabled
   */
  setDarkMode(enabled) {
    if (this._darkMode === enabled) return;
    this._darkMode = enabled;
    // Re-render with cached data if available
    if (this._lastData) {
      this.loadTrend(this._lastData.timePoints, this._lastData.series, this._lastData.videoDurationSec);
    }
  }

  loadTrend(timePoints, seriesMap, videoDurationSec) {
    if (!this._chart) return;

    // Cache data for theme switching
    this._lastData = { timePoints: timePoints, series: seriesMap, videoDurationSec: videoDurationSec };

    var words = Object.keys(seriesMap);
    if (words.length === 0 || timePoints.length === 0) {
      this._initEmpty();
      return;
    }

    // Read theme-aware colors from CSS variables
    var style = getComputedStyle(document.documentElement);
    var textMuted = style.getPropertyValue('--text-muted').trim() || '#7a7596';
    var textBody = style.getPropertyValue('--text-body').trim() || '#4a4568';
    var accentPurple = style.getPropertyValue('--accent-purple').trim() || '#7c3aed';
    var accentPink = style.getPropertyValue('--accent-pink').trim() || '#ec4899';
    var accentBlue = style.getPropertyValue('--accent-blue').trim() || '#3b82f6';
    var tooltipBg = style.getPropertyValue('--tooltip-bg').trim() || 'rgba(255,255,255,0.92)';
    var tooltipBorder = style.getPropertyValue('--tooltip-border').trim() || 'rgba(124,58,237,0.20)';
    var tooltipText = style.getPropertyValue('--tooltip-text').trim() || '#1e1b3a';
    var textHeading = style.getPropertyValue('--text-heading').trim() || '#1e1b3a';
    var gridLine = this._darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
    var axisLine = this._darkMode ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)';

    var COLORS = [accentPurple, accentPink, accentBlue, '#a78bfa', '#f472b6', '#60a5fa', '#8b5cf6', '#f9a8d4', '#93c5fd', '#c4b5fd'];

    // Prepend (0, 0) so the curve starts from 00:00
    var pts = [{ sec: 0, label: '00:00:00' }].concat(timePoints);

    var self = this;
    var series = words.map(function (word, idx) {
      var raw = [0].concat(seriesMap[word]);
      var data = [];
      var maxVal = 0, maxSec = 0;
      for (var i = 0; i < raw.length; i++) {
        var s = pts[i].sec;
        var c = raw[i];
        data.push([s, c]);
        if (c > maxVal) { maxVal = c; maxSec = s; }
      }
      var c = COLORS[idx % COLORS.length];

      return {
        name: word,
        type: 'line',
        data: data,
        smooth: true,
        symbol: 'circle',
        symbolSize: 3,
        lineStyle: { width: 2.5, color: c },
        itemStyle: { color: c },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: c + '20' },
            { offset: 1, color: c + '00' }
          ])
        },
        emphasis: { focus: 'series' },
        markPoint: maxVal > 0 ? {
          data: [{
            name: '峰值',
            coord: [maxSec, maxVal],
            value: maxVal,
            symbol: 'circle',
            symbolSize: 10,
            itemStyle: { color: accentPurple, borderColor: '#fff', borderWidth: 2 },
            label: { show: true, formatter: maxVal, fontSize: 10, fontWeight: 'bold', color: accentPurple, position: 'top', distance: 6 }
          }],
          animation: false
        } : undefined
      };
    });

    var maxX = pts[pts.length - 1].sec;
    var tickInterval = this._niceInterval(maxX);

    function fmtSec(sec) {
      var m = Math.floor(sec / 60);
      var s = Math.floor(sec % 60);
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }

    this._chart.setOption({
      color: COLORS,
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: tooltipBg,
        borderColor: tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tooltipText, fontSize: 12 },
        formatter: function (params) {
          var sec = params[0].data[0];
          var html = '<div style="font-weight:600;margin-bottom:4px;color:' + textBody + '">' + fmtSec(sec) + '</div>';
          for (var i = 0; i < params.length; i++) {
            html += '<div style="display:flex;align-items:center;gap:6px;margin:2px 0">' +
              '<span style="width:8px;height:8px;border-radius:50%;background:' + params[i].color + '"></span>' +
              '<span style="color:' + textHeading + '">' + params[i].seriesName + '</span>' +
              '<span style="font-weight:700;color:' + accentPurple + ';margin-left:auto;padding-left:12px">' + params[i].data[1] + ' 次</span>' +
              '</div>';
          }
          return html;
        }
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        textStyle: { color: textBody, fontSize: 11 },
        pageTextStyle: { color: textMuted },
        inactiveColor: '#c4b5fd',
        icon: 'roundRect',
        itemWidth: 10,
        itemHeight: 3
      },
      grid: { left: 50, right: 25, top: 15, bottom: 35 },
      xAxis: {
        type: 'value',
        min: 0,
        max: maxX,
        interval: tickInterval,
        axisLine: { lineStyle: { color: axisLine } },
        axisTick: { show: false },
        axisLabel: {
          color: textMuted, fontSize: 10,
          formatter: function (v) { return fmtSec(v); }
        },
        splitLine: { show: false },
        minorTick: { show: false }
      },
      yAxis: {
        type: 'value',
        name: '词频',
        nameTextStyle: { color: textMuted, fontSize: 11 },
        axisLabel: { color: textMuted, fontSize: 10 },
        splitLine: { lineStyle: { color: gridLine } },
        minInterval: 1
      },
      series: series,
      animation: true,
      animationDuration: 500
    }, true);

    if (self._resizeHandler) window.removeEventListener('resize', self._resizeHandler);
    self._resizeHandler = function () { self._chart.resize(); };
    window.addEventListener('resize', self._resizeHandler);
  }

  _niceInterval(maxSec) {
    var targetTicks = 10;
    var rough = maxSec / targetTicks;
    var steps = [60, 120, 300, 600, 900, 1200, 1800, 3600];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i] >= rough) return steps[i];
    }
    return steps[steps.length - 1];
  }

  clear() {
    this._lastData = null;
    if (this._chart) { this._chart.clear(); this._initEmpty(); }
  }

  resize() {
    if (this._chart) this._chart.resize();
  }

  _initEmpty() {
    if (!this._chart) return;
    var style = getComputedStyle(document.documentElement);
    var textMuted = style.getPropertyValue('--text-muted').trim() || '#7a7596';
    this._chart.setOption({
      backgroundColor: 'transparent',
      title: {
        text: '选择词语查看趋势分析',
        left: 'center', top: 'center',
        textStyle: { color: textMuted, fontSize: 14, fontWeight: 'normal' }
      },
      xAxis: { show: false }, yAxis: { show: false }, series: []
    }, true);
  }
}
