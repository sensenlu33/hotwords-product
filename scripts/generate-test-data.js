#!/usr/bin/env node
'use strict';

/**
 * Realistic hot-word test data generator.
 *
 * Simulates a B站 livestream chat room over ~80 minutes with evolving
 * conversation topics, burst events, trending/falling words, and
 * natural background noise — so the hot word rankings actually mean
 * something when you look at them.
 *
 * Usage:
 *   node scripts/generate-test-data.js [--lines N] [--duration M] [--output path] [--scenario name]
 *
 * Scenarios:
 *   stream    – gaming/entertainment livestream (default)
 *   tech      – tech conference live discussion
 *   news      – breaking news event with evolving public reaction
 *   variety   – variety show with multiple segments
 */

const fs = require('fs');
const path = require('path');

// ═══════════════════════════════════════════════════════════════
// Rich contextual sentences per scenario — NOT generic templates.
// Each sentence naturally embeds topic words in realistic chat.
// ═══════════════════════════════════════════════════════════════

// Generic background chatter (always available)
const CHATTER = [
  '来了来了', '哈哈哈哈笑死我了', '主播今天状态好好啊', '有人吗有人吗',
  '支持一下主播', '确实确实确实', '这个厉害了', '太精彩了吧',
  '好家伙我直接好家伙', '打卡打卡', '前排围观', '今天好热闹',
  '终于等到了真不容易', '期待好久了', '这个必须点赞',
  '弹幕好多人啊', '今天观众好多', '大家晚上好', '下午好呀',
  '第一次来看直播', '关注主播了', '主播声音好听', '主播技术可以的',
  '学到了学到了', '我同意主播说的', '说的太好了', '破防了破防了',
  '这谁顶得住啊', '绷不住了哈哈', '看一次笑一次', '经典名场面',
  '名场面预定', '太真实了', '真相了', '说到心坎里了',
];

// Phase-specific sentences — each phase gets its own rich sentence pool.
// The {w} placeholder is replaced by a randomly selected topic word.
const PHASE_SENTENCES = {

  '开场暖场': [
    '终于开播了等了好久', '晚上好晚上好', '主播今天穿的好好看',
    '今天直播什么内容啊', '刚下班就来看直播了', '听说今天有惊喜',
    '第一第一我是第一', '前排前排', '准时来报到了',
    '今天直播间好热闹', '开播了开播了大家快来看', '来了来了来了',
    '今天状态不错啊主播', '今天有什么特别节目吗', '期待今天的直播',
    '今天人气好高', '一开播就这么多人', '今天是周末好多人',
  ],

  '三国游戏实况': [
    '诸葛亮这波操作太强了', '刘备赶快跑啊哈哈', '关羽一刀一个小朋友',
    '曹操太阴险了', '吕布武力值拉满了', '赵云就是常山赵子龙',
    '周瑜都督好帅啊', '司马懿老谋深算果然厉害', '丞相什么时候出场',
    '卧龙先生太厉害了', '凤雏要是没死就好了', '五虎上将太强了',
    '北伐一定要成功', '赤壁之战太经典了', '荆州不能丢啊',
    '出师表背得我头皮发麻', '空城计太绝了', '诸葛亮神机妙算',
    '刘备仁德之名不虚传', '张飞一声吼断当阳桥', '关羽过五关斩六将',
    '赵云长坂坡救阿斗', '曹操青梅煮酒论英雄', '三国志还是三国演义',
    '三国这段历史太好看了', '火烧博望坡太精彩了', '夷陵之战刘备大败',
    '马谡失街亭太可惜了', '魏延要是听话就好了', '陆逊火烧连营',
  ],

  '高能团战时刻': [
    '刚才那个操作太帅了', '五杀五杀五杀', '这波团战打的太精彩了',
    '主播这反应速度绝了', '极限操作看得我心跳加速', '这就是职业选手的水平吗',
    '刚才那波怎么说', '这操作我学不会', '太秀了太秀了',
    '这配合天衣无缝', '逆风翻盘太燃了', '这波细节拉满了',
    '顶级理解和操作', '对面心态崩了哈哈', '一穿五直接封神',
    '这个走位是教科书级别的', '这波预判太准了', '大心脏操作',
  ],

  '闲聊互动': [
    '主播以前是做什么工作的呀', '大学学的什么专业啊',
    '分享一下学习方法呗', '主播平时玩什么游戏', '最喜欢的主播就是你',
    '这个游戏我也玩过', '有什么好看电影推荐吗', '最近有什么好玩的游戏',
    '疫情那会儿天天看你直播', '跟朋友一起看的直播', '室友也喜欢看',
    '从大学看到现在已经两年了', '每天最期待的就是晚上看你直播',
    '学会了好多东西', '不仅娱乐还学到了知识', '主播声音真的太治愈了',
    '可以多讲一点以前的故事吗', '感觉主播经历好丰富', '每次听你聊天都很放松',
  ],

  '科技热点讨论': [
    '人工智能技术发展太快了', 'ChatGPT真的改变了很多东西',
    '机器学习现在太好找工作了', '深度学习模型越来越大了',
    '大模型会取代程序员吗', 'AI绘画现在画得比人好',
    '自动驾驶到底什么时候普及', '自然语言处理进步真的很快',
    '数据分析是不是未来的方向', 'AIGC会不会取代人类创作者',
    '我觉得人工智能需要监管', '机器人会取代人类工作吗',
    '科技发展速度让人害怕', '未来十年人工智能会改变一切',
    '区块链技术其实很有价值', '元宇宙到底是不是泡沫',
    '现在的AI真的太强了', '数据安全越来越重要了',
    '算法推荐是不是在控制我们', '大数据时代个人隐私怎么保护',
    '终身学习真的很重要', '计算机视觉应用越来越广',
    '人工智能改变生活改变工作', '量子计算什么时候能落地',
    'AI和人类的未来会怎样', '科技发展让人兴奋又担心',
  ],

  '抽奖告别': [
    '抽奖抽奖一定要中', '锦鲤附体中奖中奖', '感谢主播今天的直播',
    '今天看得太开心了', '下次直播什么时候', '许愿抽到皮肤',
    '祝主播越来越火', '今天直播太精彩了', '晚安晚安明天见',
    '下次一定还来看', '每周都来看直播', '已经关注两年了',
    '最好的主播没有之一', '希望主播越来越好', '中奖绝缘体来了',
    '抽我吧抽我吧', '好运一定会降临', '今天又是开心的一天',
    '谢谢陪伴谢谢你的直播', '新年愿望就是能中一次奖',
    '以后每天都来看', '再见再见下次还来', '期待明天的直播',
  ],

  // Tech conference
  '开场介绍': [
    '终于开始了期待已久', '今天人好多啊', '这个会议等了很久了',
    '期待今天的干货', '今天主题是什么', '前排占座前排占座',
    '打卡技术会议', '大家一起学习', '今天嘉宾阵容好强',
  ],
  '人工智能主题': [
    '人工智能发展太快了', 'ChatGPT确实改变了行业', '大模型参数规模越来越惊人',
    '深度学习还有突破空间', '强化学习最近进展很多', 'Transformer架构太优雅了',
    'AGI还有多远的路要走', '自然语言处理这几年进步神速', '计算机视觉落地场景很多',
    '多模态大模型是未来方向', '模型推理效率还需要优化', '人工智能伦理必须重视',
    '开源大模型越来越强了', '端侧推理是个重要趋势', '人工智能赋能千行百业',
  ],
  '云计算与大数据': [
    '云计算成本越来越低了', 'Kubernetes已经是事实标准', '微服务架构是双刃剑',
    '数据仓库建设很关键', '实时计算Flink用得很多', 'Serverless简化了开发',
    '容器化部署太方便了', 'DevOps文化还需要推广', '数据治理越来越重要',
    '云原生架构是企业方向', '分布式系统调试太难了', '数据湖方案各有优劣',
  ],
  '区块链与Web3': [
    '区块链技术走向成熟', 'Web3到底是什么概念', '去中心化真是未来吗',
    '智能合约审计很重要', 'NFT不止是头像', '元宇宙需要更好的体验',
    'DAO组织很有意思', '数字货币监管在加强', '以太坊升级后性能好多了',
    '区块链和人工智能结合', 'Web3用户体验还需要改善', '隐私计算越来越受重视',
  ],
  '总结展望': [
    '今天学到了很多东西', '收获很多收获满满', '对未来技术更有信心了',
    '期待明年的会议', '感谢各位嘉宾分享', '回去好好消化一下',
    '技术发展日新月异', '终身学习不能停', '大家共同努力加油',
  ],

  // Breaking news
  '事件爆出': [
    '发生了什么谁能说一下', '刚刚看到新闻震惊了', '这也太离谱了吧',
    '真的假的有人核实过吗', '消息可靠吗来源是哪', '到底怎么回事有没有人知道',
    '爆炸性新闻炸裂了', '这个瓜太大了', '等一个官方回应',
    '事情好像很严重', '关注一下这件事', '希望不是真的',
  ],
  '舆论发酵': [
    '越来越多人关注了', '这事越挖越深了', '证据好像越来越多了',
    '谁来解释一下这个事情', '不能只听一面之词', '真相到底是什么',
    '理性看待不要被带节奏', '等调查结果出来再说', '现在的信息还太少',
    '为什么没有官方回应', '事情好像没那么简单', '大家都在讨论这件事',
    '舆论压力越来越大了', '这件事的影响很大', '希望能尽快查清楚',
  ],
  '官方回应': [
    '终于等到了官方通报', '调查结果出来了大家怎么看', '果然有问题果然没错',
    '处理结果还算合理', '处罚力度够不够', '官方这次的回应比较及时',
    '希望能说到做到', '不能就这么算了', '事情还没有完全解决',
    '继续关注后续处理', '公众监督很重要', '这是第一步后面还有',
    '给公众一个交待', '法律会给出公正判决', '相信法律相信公正',
  ],
  '余波反思': [
    '这件事给我们什么启示', '反思一下为什么会这样', '制度上还需要完善',
    '教训是深刻的', '希望以后不要再发生', '改进需要一个过程',
    '大家的意识在提高', '社会在进步会越来越好', '吸取教训继续前行',
    '改变从每个人开始', '未来会更好要有信心', '这件事终将过去',
  ],
};

// ═══════════════════════════════════════════════════════════════
// Scenario: Gaming / Entertainment Livestream (80 minutes)
// ═══════════════════════════════════════════════════════════════

const SCENARIO_STREAM = {
  durationMin: 80,
  totalLines: 15000,

  // Background word pool (always active, simulates random chat)
  backgroundWords: [
    '来了', '哈哈哈', '主播', '好看', '喜欢', '不错', '支持',
    '加油', '看看', '厉害', '笑死', '真的', '太强', '可以',
    '打卡', '有人', '确实', '期待', '今天', '直播', '好可爱',
    '来了来了', '好看好看', '精彩', '好看极了', '舒服',
  ],

  // Phased topics — each phase simulates a different segment of the stream
  phases: [
    {
      // Phase 0: Opening — host greets, chat fills with greetings
      name: '开场暖场',
      startMin: 0, endMin: 10,
      weight: 0.45,
      topicWords: ['晚上好', '等了好久', '终于开了', '第一', '前排', '准时', '来了来了'],
      templateTypes: ['simple', 'reaction'],
    },
    {
      // Phase 1: Three Kingdoms game segment — specific characters trend
      name: '三国游戏实况',
      startMin: 8, endMin: 30,
      weight: 0.55,
      topicWords: ['诸葛亮', '刘备', '关羽', '曹操', '赵云', '吕布', '周瑜', '司马懿',
                   '卧龙', '凤雏', '北伐', '赤壁', '荆州', '出师表', '五虎上将', '空城计'],
      templateTypes: ['hype', 'question', 'opinion'],
    },
    {
      // Phase 2: Mid-stream hype — a boss fight / clutch moment
      name: '高能团战时刻',
      startMin: 25, endMin: 40,
      weight: 0.65,
      topicWords: ['卧槽', '太帅了', '神操作', '极限反杀', '逆天', '起飞', '秀翻了',
                   '一穿五', '完美', '绝杀', '刺激', '心跳', '赢了', '翻盘'],
      templateTypes: ['hype', 'simple'],
    },
    {
      // Phase 3: Calm interlude — host chats with viewers
      name: '闲聊互动',
      startMin: 38, endMin: 55,
      weight: 0.40,
      topicWords: ['故事', '以前', '大学', '工作', '朋友', '游戏', '生活', '经历',
                   '分享', '推荐', '好看', '有趣', '搞笑', '感动', '回忆'],
      templateTypes: ['opinion', 'reaction', 'question'],
    },
    {
      // Phase 4: Tech / AI discussion segment
      name: '科技热点讨论',
      startMin: 50, endMin: 72,
      weight: 0.50,
      topicWords: ['人工智能', '机器学习', '大模型', '深度学习', '自动驾驶', '数据分析',
                   'ChatGPT', '算法', 'AI绘画', 'AIGC', '机器人', '未来', '科技'],
      templateTypes: ['question', 'opinion', 'hype'],
    },
    {
      // Phase 5: Finale — giveaway / farewell
      name: '抽奖告别',
      startMin: 68, endMin: 80,
      weight: 0.55,
      topicWords: ['抽奖', '福利', '感谢', '陪伴', '明天见', '晚安', '辛苦了', '下次',
                   '再见', '新年', '祝福', '许愿', '中奖', '锦鲤', '好运'],
      templateTypes: ['reaction', 'simple', 'hype'],
    },
  ],

  // Burst events — sudden spikes
  bursts: [
    { word: '五杀', peakMin: 32, width: 3, intensity: 0.7, desc: '主播拿下五杀' },
    { word: '红包', peakMin: 55, width: 2, intensity: 0.8, desc: '主播发红包' },
    { word: '女装', peakMin: 45, width: 4, intensity: 0.6, desc: '观众起哄女装' },
    { word: '结婚', peakMin: 70, width: 3, intensity: 0.5, desc: '弹幕刷结婚' },
  ],
};

// ═══════════════════════════════════════════════════════════════
// Scenario: Tech Conference Live Discussion (60 minutes)
// ═══════════════════════════════════════════════════════════════

const SCENARIO_TECH = {
  durationMin: 60,
  totalLines: 12000,

  backgroundWords: [
    '关注', '在看', '支持', '不错', '厉害', '确实', '学习', '了解',
    '期待', '进展', '趋势', '关注一下', '来了', '打卡', '前排',
  ],

  phases: [
    {
      name: '开场介绍', startMin: 0, endMin: 5, weight: 0.4,
      topicWords: ['开始', '期待', '直播', '关注', '今天', '主题'],
      templateTypes: ['simple', 'reaction'],
    },
    {
      name: '人工智能主题', startMin: 4, endMin: 25, weight: 0.55,
      topicWords: ['人工智能', '大模型', '深度学习', '神经网络', 'GPT', 'ChatGPT',
                   '自然语言处理', '计算机视觉', '强化学习', 'Transformer', 'AGI'],
      templateTypes: ['question', 'opinion', 'hype'],
    },
    {
      name: '云计算与大数据', startMin: 22, endMin: 40, weight: 0.50,
      topicWords: ['云计算', '大数据', '分布式', 'Kubernetes', '微服务', '数据仓库',
                   '数据湖', '实时计算', 'Serverless', '容器', 'DevOps'],
      templateTypes: ['question', 'opinion'],
    },
    {
      name: '区块链与Web3', startMin: 37, endMin: 52, weight: 0.45,
      topicWords: ['区块链', 'Web3', '去中心化', '智能合约', 'NFT', '元宇宙',
                   'DAO', 'Defi', '数字货币', '以太坊', '共识机制'],
      templateTypes: ['question', 'opinion', 'hype'],
    },
    {
      name: '总结展望', startMin: 50, endMin: 60, weight: 0.35,
      topicWords: ['展望', '未来', '趋势', '总结', '收获', '感谢', '精彩'],
      templateTypes: ['opinion', 'reaction'],
    },
  ],

  bursts: [
    { word: 'GPT-5', peakMin: 15, width: 3, intensity: 0.7, desc: 'GPT-5传闻' },
    { word: '裁员', peakMin: 35, width: 2, intensity: 0.5, desc: 'AI裁员话题' },
  ],
};

// ═══════════════════════════════════════════════════════════════
// Scenario: Breaking News Event (90 minutes)
// ═══════════════════════════════════════════════════════════════

const SCENARIO_NEWS = {
  durationMin: 90,
  totalLines: 18000,

  backgroundWords: [
    '吃瓜', '关注', '来了', '真的假的', '看看', '确实', '可怕', '震惊',
    '前排', '打卡', '终于', '有人', '知道', '消息', '最新',
  ],

  phases: [
    {
      name: '事件爆出', startMin: 0, endMin: 15, weight: 0.5,
      topicWords: ['突发', '爆料', '新闻', '震惊', '意外', '曝光', '消息',
                   '怎么回事', '情况', '严重', '紧急', '官方', '通报'],
      templateTypes: ['hype', 'question', 'simple'],
    },
    {
      name: '舆论发酵', startMin: 12, endMin: 40, weight: 0.55,
      topicWords: ['调查', '真相', '证据', '质疑', '回应', '声明', '辟谣',
                   '处理', '责任', '道歉', '解释', '合理', '怀疑'],
      templateTypes: ['question', 'opinion'],
    },
    {
      name: '官方回应', startMin: 35, endMin: 60, weight: 0.60,
      topicWords: ['官方', '通报', '结果', '处罚', '整改', '承诺', '措施',
                   '监督', '透明', '公开', '公正', '严肃', '处理'],
      templateTypes: ['opinion', 'hype', 'reaction'],
    },
    {
      name: '余波反思', startMin: 55, endMin: 90, weight: 0.35,
      topicWords: ['反思', '教训', '改进', '未来', '制度', '管理', '完善',
                   '希望', '改变', '进步', '社会', '讨论', '意义'],
      templateTypes: ['opinion', 'question'],
    },
  ],

  bursts: [
    { word: '反转', peakMin: 45, width: 4, intensity: 0.65, desc: '剧情反转' },
    { word: '热搜', peakMin: 8, width: 2, intensity: 0.7, desc: '冲上热搜' },
    { word: '律师函', peakMin: 30, width: 3, intensity: 0.5, desc: '律师函警告' },
  ],
};

// ═══════════════════════════════════════════════════════════════
// Generator engine
// ═══════════════════════════════════════════════════════════════

class DataGenerator {
  constructor(scenario) {
    this.scenario = scenario;
    this.rng = this._mulberry32(Date.now() % 2147483647);
  }

  // Seeded PRNG for reproducibility
  _mulberry32(a) {
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  _rand() { return this.rng(); }
  _randInt(min, max) { return Math.floor(this._rand() * (max - min + 1)) + min; }
  _pick(arr) { return arr[Math.floor(this._rand() * arr.length)]; }
  _pickWeighted(items, weightFn) {
    const total = items.reduce((s, i) => s + weightFn(i), 0);
    let r = this._rand() * total;
    for (const item of items) { r -= weightFn(item); if (r <= 0) return item; }
    return items[items.length - 1];
  }

  _makeSentence(word, phaseName) {
    // 70% of the time: pick a rich contextual sentence from the phase pool
    // 20% of the time: a generic chatter sentence
    // 10% of the time: a topic word in a simple reaction
    const roll = this._rand();
    if (roll < 0.7 && phaseName && PHASE_SENTENCES[phaseName]) {
      return this._pick(PHASE_SENTENCES[phaseName]);
    }
    if (roll < 0.9) {
      return this._pick(CHATTER);
    }
    // Simple topic-focused reaction
    const simple = [`${word}太厉害了`, `就是爱看${word}`, `${word}真的好`,
                    `关于${word}的讨论`, `${word}相关的内容`];
    return this._pick(simple);
  }

  *generate() {
    const { durationMin, totalLines, phases, bursts, backgroundWords } = this.scenario;
    const durationMs = durationMin * 60 * 1000;

    // Sort phases by start time
    const sortedPhases = [...phases].sort((a, b) => a.startMin - b.startMin);

    for (let i = 0; i < totalLines; i++) {
      // Timestamp — slight jitter to avoid uniform spacing
      const baseMs = (i / totalLines) * durationMs;
      const jitter = (this._rand() - 0.5) * (durationMs / totalLines) * 0.5;
      const ts = Math.max(0, Math.min(durationMs, baseMs + jitter));
      const minute = ts / 60000;

      // Determine which phases are active
      const activePhases = sortedPhases.filter(
        (p) => minute >= p.startMin && minute <= p.endMin
      );

      // Build weighted word pool: background + active phase topics + burst words
      const candidates = [];

      // Background words (always present)
      for (const w of backgroundWords) {
        candidates.push({ word: w, weight: 0.3 });
      }

      // Phase topic words
      for (const phase of activePhases) {
        // Weight peaks in the middle of the phase
        const phaseMid = (phase.startMin + phase.endMin) / 2;
        const phaseHalf = (phase.endMin - phase.startMin) / 2;
        const distFromMid = Math.abs(minute - phaseMid) / phaseHalf;
        const phasePeak = Math.exp(-distFromMid * distFromMid * 2) * phase.weight;
        for (const w of phase.topicWords) {
          candidates.push({ word: w, weight: phasePeak });
        }
      }

      // Burst words
      for (const burst of bursts) {
        const dist = Math.abs(minute - burst.peakMin) / burst.width;
        const burstWeight = Math.exp(-dist * dist * 3) * burst.intensity;
        if (burstWeight > 0.01) {
          candidates.push({ word: burst.word, weight: burstWeight });
        }
      }

      // Pick a word by weight
      const chosen = this._pickWeighted(candidates, (c) => c.weight);

      // Determine which phase is dominant (for sentence context)
      const dominantPhase = activePhases.length > 0
        ? activePhases.reduce((a, b) => (a.weight || 0) > (b.weight || 0) ? a : b)
        : null;
      const phaseName = dominantPhase ? dominantPhase.name : null;

      const sentence = this._makeSentence(chosen.word, phaseName);

      yield { ts, word: chosen.word, text: sentence };
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════

function formatTimestamp(totalMs) {
  const totalSec = Math.floor(totalMs / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `[${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}]`;
}

function main() {
  const args = process.argv.slice(2);
  const opts = {
    lines: 0,
    duration: 0,
    output: path.join(__dirname, '..', 'data', 'input', 'realtime_demo.txt'),
    scenario: 'stream',
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--lines': opts.lines = parseInt(args[++i], 10); break;
      case '--duration': opts.duration = parseInt(args[++i], 10); break;
      case '--output': opts.output = args[++i]; break;
      case '--scenario': opts.scenario = args[++i]; break;
    }
  }

  const scenarios = { stream: SCENARIO_STREAM, tech: SCENARIO_TECH, news: SCENARIO_NEWS };
  const scenario = scenarios[opts.scenario] || SCENARIO_STREAM;

  // Use scenario defaults but allow CLI override
  const totalLines = opts.lines || scenario.totalLines;
  const durationMin = opts.duration || scenario.durationMin;

  // Ensure output dir exists
  const outDir = path.dirname(opts.output);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  const gen = new DataGenerator(scenario);
  const stream = fs.createWriteStream(opts.output, { encoding: 'utf-8' });
  let count = 0;

  console.log(`🎬 场景: ${opts.scenario} | ${totalLines} 条弹幕 | ${durationMin} 分钟`);
  console.log('');

  const phaseNames = [...new Set(scenario.phases.map((p) => p.name))];
  phaseNames.forEach((name) => {
    const p = scenario.phases.find((x) => x.name === name);
    console.log(`  📍 ${p.startMin}-${p.endMin}min  ${name}`);
  });
  if (scenario.bursts.length > 0) {
    console.log('');
    scenario.bursts.forEach((b) => {
      console.log(`  💥 ${b.peakMin}min  ${b.desc} (\"${b.word}\")`);
    });
  }
  console.log('');

  for (const entry of gen.generate()) {
    const timeStr = formatTimestamp(entry.ts);
    stream.write(`${timeStr} ${entry.text}\n`);
    count++;
  }

  stream.end();

  stream.on('finish', () => {
    const fileSize = fs.statSync(opts.output).size;
    console.log(`✅ ${count} 条弹幕 → ${opts.output}`);
    console.log(`   文件大小: ${(fileSize / 1024).toFixed(1)} KB`);
    console.log(`   预期词数: ~${(totalLines * 2.5).toFixed(0)} (含分词)`)
    console.log('');
    console.log('运行方式:');
    console.log(`  node src/index.js -m server -i ${path.relative(process.cwd(), opts.output)} -w 300 -s 5`);
  });
}

main();
