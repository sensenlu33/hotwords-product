#!/usr/bin/env node
'use strict';

const path = require('path');
const chalk = require('chalk');
const { program } = require('commander');
const { AppConfig } = require('./config/app-config');
const { HotWordEngine } = require('./core/hotword-engine');
const { FileSource } = require('./io/file-source');
const { StdinSource } = require('./io/stdin-source');
const { CliController } = require('./cli/cli-controller');
const { SnapshotStore } = require('./persistence/snapshot-store');

// ─── CLI Definition ──────────────────────────────────────────

program
  .name('hotwords')
  .description('热词统计与分析系统 - Hot Word Statistics & Analysis System')
  .version('2.0.0')
  .option('-c, --config <path>', '配置文件路径', 'config/config.json')
  .option('-m, --mode <mode>', '运行模式: file|server|cli|pipe', 'file')
  .option('-p, --port <port>', 'HTTP 服务端口', '9580')
  .option('-i, --input <file>', '输入数据文件路径')
  .option('-o, --output <file>', '输出报告文件路径')
  .option('-w, --window <seconds>', '窗口大小（秒）', '600')
  .option('-k, --topk <number>', 'Top-K 数量', '5')
  .option('-s, --speed <multiplier>', '回放速度倍率 (0=全速)', '0')
  .option('--tail <file>', 'server模式启动后自动监控指定文件')
  .parse(process.argv);

// ─── Main ─────────────────────────────────────────────────────

async function main() {
  const opts = program.opts();

  // Load configuration
  const config = new AppConfig(opts.config);

  // Override config with CLI args (CLI takes priority)
  if (program.args.includes('-w') || process.argv.includes('--window')) {
    config.set('window.size_seconds', parseInt(opts.window, 10));
  }
  if (program.args.includes('-k') || process.argv.includes('--topk')) {
    config.set('window.top_k', parseInt(opts.topk, 10));
  }
  if (program.args.includes('-p') || process.argv.includes('--port')) {
    config.set('server.port', parseInt(opts.port, 10));
  }

  console.log('╔══════════════════════════════════════════╗');
  console.log('║     热词统计与分析系统  v2.0.0           ║');
  console.log('║     Hot Word Analysis System             ║');
  console.log('╚══════════════════════════════════════════╝');
  console.log(`  窗口: ${config.get('window.size_seconds')}s | Top-K: ${config.get('window.top_k')} | 模式: ${opts.mode}\n`);

  // Create engine
  const engine = new HotWordEngine(config);

  // Create snapshot store if persistence is configured
  let snapshotStore = null;
  if (config.get('persistence.backend') === 'json') {
    snapshotStore = new SnapshotStore(config.get('persistence.snapshot_dir'));
  }

  // Auto-snapshot timer (for server mode)
  let snapshotTimer = null;
  if (snapshotStore && opts.mode === 'server') {
    const intervalMin = config.get('persistence.auto_snapshot_interval_minutes') || 5;
    snapshotTimer = setInterval(() => {
      const snap = engine.takeSnapshot();
      const id = snapshotStore.save(snap);
      console.log(`  📸 自动快照已保存: ${id}`);
      // Prune old snapshots
      const maxSnapshots = config.get('persistence.max_snapshots') || 1440;
      snapshotStore.prune(maxSnapshots);
    }, intervalMin * 60 * 1000);
  }

  // ── Run in selected mode ──

  switch (opts.mode) {
    case 'file': {
      // File mode: process input file, write reports, exit
      const inputFile = opts.input || path.join('data', 'input', 'input1.txt');
      const outputFile = opts.output || 'output.txt';

      console.log(`📂 输入文件: ${inputFile}`);
      console.log(`📝 输出文件: ${outputFile}\n`);

      const fs = require('fs');
      const outputStream = fs.createWriteStream(outputFile, { encoding: 'utf-8' });

      // Write header
      outputStream.write('热词统计与分析系统 - 输出结果\n');
      outputStream.write(`生成时间: ${new Date().toISOString()}\n`);
      outputStream.write(`窗口大小: ${config.get('window.size_seconds')} 秒\n`);
      outputStream.write(`Top-K: ${config.get('window.top_k')}\n`);
      outputStream.write('='.repeat(60) + '\n\n');

      // Listen for reports
      engine.on('report', (report) => {
        outputStream.write(`Time: ${Math.floor(report.time / 60)} min\n`);
        if (report.words.length === 0) {
          outputStream.write('  (No valid hot words)\n');
        } else {
          for (let i = 0; i < report.words.length; i++) {
            outputStream.write(`  Top${i + 1}: ${report.words[i].word} (${report.words[i].count})\n`);
          }
        }
        outputStream.write('-'.repeat(24) + '\n');
      });

      // Process file
      const fileSource = new FileSource({ speedMultiplier: parseFloat(opts.speed) });
      fileSource.on('line', (line) => {
        engine.processLine(line);
      });

      const startTime = Date.now();
      const result = await fileSource.process(inputFile);

      // Finalize and flush
      engine.finalize();

      const stats = engine.getStats();
      outputStream.write('\n' + '#'.repeat(60) + '\n');
      outputStream.write('# 热词统计摘要\n');
      outputStream.write('#'.repeat(60) + '\n');
      outputStream.write(`总行数: ${result.linesRead}\n`);
      outputStream.write(`唯一词数: ${stats.unique_words}\n`);
      outputStream.write(`处理耗时: ${(result.duration / 1000).toFixed(1)}s\n`);

      const hotWords = engine.getHotWords(10);
      outputStream.write(`\n最终 Top-10:\n`);
      for (const w of hotWords.words) {
        outputStream.write(`  ${w.rank}. ${w.word}: ${w.count} 次\n`);
      }

      outputStream.end();

      console.log(`\n✅ 处理完成！`);
      console.log(`  总行数: ${result.linesRead}`);
      console.log(`  唯一词数: ${stats.unique_words}`);
      console.log(`  耗时: ${(result.duration / 1000).toFixed(1)}s`);
      console.log(`  吞吐量: ${Math.round(result.linesRead / (result.duration / 1000))} 行/秒`);
      console.log(`  结果已保存到: ${outputFile}`);
      break;
    }

    case 'server': {
      // Server mode: fast-forward input file to populate history, then serve
      const { HttpServer } = require('./server/http-server');

      // Pre-process input file at full speed so all history data is ready
      if (opts.input) {
        const inputFile = opts.input;
        console.log(`⏳ 预加载数据: ${inputFile}`);
        const preSource = new FileSource({ speedMultiplier: 0 });
        let preCount = 0;
        const preStart = Date.now();
        preSource.on('line', (line) => { engine.processLine(line); preCount++; });
        await preSource.process(inputFile);
        const preMs = Date.now() - preStart;
        console.log(`✅ 预加载完成: ${preCount} 行, ${(preMs / 1000).toFixed(1)}s\n`);
      }

      const server = new HttpServer({
        port: config.get('server.port'),
        host: config.get('server.host'),
        engine,
        snapshotStore,
        webDir: path.join(__dirname, '..', 'web'),
      });

      await server.start();

      // Auto-start tail if --tail <file> was specified
      const tailFile = program.opts().tail;
      if (tailFile) {
        const tailPath = path.resolve(tailFile);
        console.log(`📡 自动监控文件: ${tailPath}`);
        server.startTail(tailPath).catch((err) => {
          console.error(`[tail] 启动失败: ${err.message}`);
        });
      }

      console.log('按 Ctrl+C 停止服务\n');

      // Graceful shutdown
      const shutdown = () => {
        console.log('\n正在关闭服务...');
        if (snapshotTimer) clearInterval(snapshotTimer);
        if (snapshotStore) {
          const snap = engine.takeSnapshot();
          snapshotStore.save(snap);
          console.log('📸 最终快照已保存');
        }
        server.stop();
        process.exit(0);
      };

      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      break;
    }

    case 'cli': {
      // CLI interactive mode
      const cliController = new CliController(engine, null);
      console.log(chalk.gray('输入 help 查看命令，quit 退出\n'));

      // If input file specified, load it in background
      if (opts.input) {
        const fs = require('fs');
        if (fs.existsSync(opts.input)) {
          console.log(`正在加载 ${opts.input}...\n`);
          const fileSource = new FileSource({ speedMultiplier: parseFloat(opts.speed) });
          fileSource.on('line', (line) => engine.processLine(line));
          fileSource.process(opts.input).then((result) => {
            engine.finalize();
            console.log(`\n✅ 文件加载完成: ${result.linesRead} 行\nhotwords> `);
          });
        }
      }

      // Wait a tick for file to start loading, then start CLI
      await new Promise((r) => setTimeout(r, 100));
      await cliController.start();
      break;
    }

    case 'pipe': {
      // Pipe mode: read from stdin, write periodic reports to stdout
      engine.on('report', (report) => {
        console.log(`\n[${report.timeStr}] Top-${report.topK}:`);
        for (const w of report.words) {
          console.log(`  ${w.rank}. ${w.word} (${w.count})`);
        }
      });

      await StdinSource.process((line) => {
        engine.processLine(line);
      });

      engine.finalize();
      break;
    }

    default:
      console.error(`未知模式: ${opts.mode}。支持: file, server, cli, pipe`);
      process.exit(1);
  }
}

// Run
main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
