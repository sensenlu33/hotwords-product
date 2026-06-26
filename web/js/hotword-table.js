/**
 * Real-time hot word table component.
 *
 * Renders the top-K word ranking table with animated bars
 * and rank change indicators.
 */
class HotwordTable {
  constructor(tableBodyId) {
    this._tbody = document.getElementById(tableBodyId);
    this._prevRanks = new Map(); // word → previous rank
  }

  /**
   * Update the table with new hot word data.
   * @param {Array<{word: string, count: number, rank: number}>} words
   */
  update(words) {
    if (!words || words.length === 0) {
      this._tbody.innerHTML = '<tr><td colspan="5" class="empty">暂无热词数据</td></tr>';
      return;
    }

    const maxCount = words[0]?.count || 1;
    const newRanks = new Map();

    const html = words.map((w) => {
      newRanks.set(w.word, w.rank);
      const prevRank = this._prevRanks.get(w.word);
      const change = this._getRankChange(prevRank, w.rank);
      const pct = Math.round((w.count / maxCount) * 100);

      return `
        <tr>
          <td class="rank rank-${w.rank <= 3 ? w.rank : 'other'}">${w.rank}</td>
          <td class="word">${this._escapeHtml(w.word)}${change}</td>
          <td class="count">${w.count}</td>
          <td class="${this._trendClass(change)}">${this._trendIcon(change)}</td>
          <td class="bar-cell">
            <div class="bar-bg"><div class="bar-fill" style="width:${pct}%"></div></div>
          </td>
        </tr>
      `;
    }).join('');

    this._tbody.innerHTML = html;
    this._prevRanks = newRanks;
  }

  _getRankChange(prevRank, newRank) {
    if (!prevRank || prevRank === newRank) return '';
    if (newRank < prevRank) return `<span class="trend-up rank-change">▲${prevRank - newRank}</span>`;
    return `<span class="trend-down rank-change">▼${newRank - prevRank}</span>`;
  }

  _trendClass(change) {
    if (!change) return 'trend-stable';
    if (change.includes('trend-up')) return 'trend-up';
    return 'trend-down';
  }

  _trendIcon(change) {
    if (!change) return '➡️';
    if (change.includes('trend-up')) return '📈';
    return '📉';
  }

  _escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }
}
