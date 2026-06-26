'use strict';

const readline = require('readline');
const chalk = require('chalk');

/**
 * Interactive CLI controller with REPL loop.
 *
 * Commands:
 *   stats       - Show system statistics
 *   hotwords    - Show current top-K hot words
 *   trend <w>   - Show trend for a specific word
 *   rising [N]  - Show top N rising words
 *   falling [N] - Show top N falling words
 *   window <s>  - Change window size in seconds
 *   topk <N>    - Change top-K count
 *   pause       - Pause processing
 *   resume      - Resume processing
 *   load <file> - Load and process a file
 *   quit        - Exit
 *
 * Equivalent to the C++ CliController in the original design.
 */
class CliController {
  /**
   * @param {import('../core/hotword-engine').HotWordEngine} engine
   * @param {import('../io/file-source').FileSource} [fileSource]
   */
  constructor(engine, fileSource) {
    this._engine = engine;
    this._fileSource = fileSource || null;
    this._rl = null;
    this._running = false;
  }

  /**
   * Start the interactive REPL.
   * @returns {Promise<void>}
   */
  async start() {
    this._running = true;
    this._rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: chalk.cyan('hotwords> '),
    });

    console.log(chalk.bold.green('\n=== 热词统计与分析系统 - 交互模式 ==='));
    console.log(chalk.gray('输入 help 查看命令列表，输入 quit 退出\n'));

    this._rl.prompt();

    for await (const line of this._rl) {
      if (!this._running) break;
      await this._handleCommand(line.trim());
      if (this._running) this._rl.prompt();
    }
  }

  /**
   * Stop the REPL.
   */
  stop() {
    this._running = false;
    if (this._rl) {
      this._rl.close();
      this._rl = null;
    }
  }

  // ---- private ----

  async _handleCommand(input) {
    if (!input) return;

    const parts = input.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(' ');

    try {
      switch (cmd) {
        case 'help':
        case '?':
          this._showHelp();
          break;

        case 'stats':
          this._cmdStats();
          break;

        case 'hotwords':
        case 'top':
          this._cmdHotwords(arg);
          break;

        case 'trend':
          this._cmdTrend(arg);
          break;

        case 'rising':
          this._cmdRising(arg);
          break;

        case 'falling':
          this._cmdFalling(arg);
          break;

        case 'window':
        case 'w':
          this._cmdWindow(arg);
          break;

        case 'topk':
        case 'k':
          this._cmdTopK(arg);
          break;

        case 'pause':
          this._engine.pause();
          console.log(chalk.yellow('处理已暂停'));
          break;

        case 'resume':
          this._engine.resume();
          console.log(chalk.green('处理已恢复'));
          break;

        case 'load':
          await this._cmdLoad(arg);
          break;

        case 'quit':
        case 'exit':
        case 'q':
          console.log(chalk.gray('再见！'));
          this.stop();
          break;

        default:
          console.log(chalk.red(`未知命令: ${cmd}。输入 help 查看命令列表。`));
      }
    } catch (err) {
      console.error(chalk.red(`错误: ${err.message}`));
    }
  }

  _showHelp() {
    console.log(chalk.bold('\n可用命令:'));
    console.log(`  ${chalk.cyan('stats')}               查看系统统计`);
    console.log(`  ${chalk.cyan('hotwords [K]')}        查看当前 Top-K 热词`);
    console.log(`  ${chalk.cyan('trend <词>')}          查看指定词的频率趋势`);
    console.log(`  ${chalk.cyan('rising [N]')}          查看上升最快的 N 个词`);
    console.log(`  ${chalk.cyan('falling [N]')}         查看下降最快的 N 个词`);
    console.log(`  ${chalk.cyan('window <秒>')}         修改窗口大小`);
    console.log(`  ${chalk.cyan('topk <N>')}            修改 Top-K 数量`);
    console.log(`  ${chalk.cyan('pause / resume')}      暂停/恢复处理`);
    console.log(`  ${chalk.cyan('load <文件路径>')}     加载并处理数据文件`);
    console.log(`  ${chalk.cyan('quit')}                退出\n`);
  }

  _cmdStats() {
    const stats = this._engine.getStats();
    console.log(chalk.bold('\n系统统计:'));
    console.log(`  运行时间:     ${stats.uptime_seconds}s`);
    console.log(`  已处理行数:   ${stats.lines_processed}`);
    console.log(`  已摄入行数:   ${stats.lines_ingested}`);
    console.log(`  唯一词数:     ${stats.unique_words}`);
    console.log(`  窗口记录数:   ${stats.window_records}`);
    console.log(`  窗口总词数:   ${stats.window_total_words}`);
    console.log(`  趋势桶数:     ${stats.trend_buckets}`);
    console.log(`  状态:         ${stats.paused ? '已暂停' : '运行中'}\n`);
  }

  _cmdHotwords(arg) {
    const k = arg ? parseInt(arg, 10) : undefined;
    const result = this._engine.getHotWords(k);
    console.log(chalk.bold(`\nTop-${result.topK} 热词:`));
    console.log(`  窗口: ${result.windowStart} - ${result.windowEnd}`);
    if (result.words.length === 0) {
      console.log('  (暂无热词数据)');
    } else {
      for (const w of result.words) {
        const bar = this._makeBar(w.count, result.words[0].count);
        console.log(`  ${String(w.rank).padStart(2)}. ${chalk.yellow(w.word.padEnd(12))} ${bar} ${chalk.cyan(w.count)}`);
      }
    }
    console.log('');
  }

  _cmdTrend(word) {
    if (!word) {
      console.log(chalk.red('用法: trend <词>'));
      return;
    }
    const result = this._engine.getWordTrend(word);
    const dirIcon = result.direction === 'rising' ? '📈' : result.direction === 'falling' ? '📉' : '➡️';
    console.log(chalk.bold(`\n"${word}" 趋势分析 ${dirIcon}`));
    console.log(`  方向:     ${result.direction}`);
    console.log(`  斜率:     ${result.slope.toFixed(3)}`);
    console.log(`  置信度:   ${(result.confidence * 100).toFixed(1)}%`);
    console.log(`  数据点:   ${result.dataPoints.length} 个`);
    if (result.dataPoints.length > 0) {
      const last = result.dataPoints[result.dataPoints.length - 1];
      const first = result.dataPoints[0];
      console.log(`  词频范围: ${first.count} → ${last.count}\n`);
    }
  }

  _cmdRising(arg) {
    const n = arg ? parseInt(arg, 10) : 5;
    const rising = this._engine.getTrends().rising.slice(0, n);
    console.log(chalk.bold(`\n📈 上升最快 Top-${n}:`));
    if (rising.length === 0) {
      console.log('  (暂无上升趋势词)');
    } else {
      for (const w of rising) {
        console.log(`  ${chalk.yellow(w.word.padEnd(12))} 斜率=${w.slope.toFixed(3)}`);
      }
    }
    console.log('');
  }

  _cmdFalling(arg) {
    const n = arg ? parseInt(arg, 10) : 5;
    const falling = this._engine.getTrends().falling.slice(0, n);
    console.log(chalk.bold(`\n📉 下降最快 Top-${n}:`));
    if (falling.length === 0) {
      console.log('  (暂无下降趋势词)');
    } else {
      for (const w of falling) {
        console.log(`  ${chalk.yellow(w.word.padEnd(12))} 斜率=${w.slope.toFixed(3)}`);
      }
    }
    console.log('');
  }

  _cmdWindow(arg) {
    const sec = parseInt(arg, 10);
    if (!sec || sec < 1) {
      console.log(chalk.red('用法: window <秒数>  (最小 1 秒)'));
      return;
    }
    this._engine.setWindowSize(sec);
    console.log(chalk.green(`窗口大小已更新为 ${sec} 秒`));
  }

  _cmdTopK(arg) {
    const k = parseInt(arg, 10);
    if (!k || k < 1) {
      console.log(chalk.red('用法: topk <数量>  (最小 1)'));
      return;
    }
    this._engine._topK.setK(k);
    console.log(chalk.green(`Top-K 已更新为 ${k}`));
  }

  async _cmdLoad(filePath) {
    if (!filePath) {
      console.log(chalk.red('用法: load <文件路径>'));
      return;
    }
    const fs = require('fs');
    if (!fs.existsSync(filePath)) {
      console.log(chalk.red(`文件不存在: ${filePath}`));
      return;
    }
    console.log(chalk.gray(`正在加载 ${filePath}...`));
    const { FileSource } = require('../io/file-source');
    const source = new FileSource();
    let count = 0;
    source.on('line', (line) => {
      this._engine.processLine(line);
      count++;
    });
    const result = await source.process(filePath);
    console.log(chalk.green(`完成！已处理 ${count} 行，耗时 ${(result.duration / 1000).toFixed(1)}s`));
  }

  _makeBar(count, maxCount) {
    const maxBar = 20;
    const len = maxCount > 0 ? Math.max(1, Math.round((count / maxCount) * maxBar)) : 1;
    return chalk.green('█'.repeat(len) + '░'.repeat(maxBar - len));
  }
}

module.exports = { CliController };
