/* ============================================================
   爱心领养 · 交互逻辑
   ============================================================ */

(function () {
  'use strict';

  /* ------------------------------------------------------------
     基础工具
     ------------------------------------------------------------ */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const icon = (name, cls = '') =>
    `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

  const escapeHTML = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));

  const formatNum = (n) => Number(n || 0).toLocaleString('en-US');

  // 右侧“组员手机”用 iframe 内嵌同一页面（index.html?embed=1）：
  // 用内存版存储与主页面隔离，避免两屏共用同一份 localStorage 状态。
  const IS_EMBED = (() => {
    try {
      return new URLSearchParams(window.location.search).has('embed');
    } catch (err) {
      return false;
    }
  })();

  const store = (() => {
    if (!IS_EMBED) {
      const ls = window.localStorage;
      return {
        getItem: (k) => {
          try { return ls.getItem(k); } catch (err) { return null; }
        },
        setItem: (k, v) => {
          try { ls.setItem(k, v); } catch (err) { /* noop */ }
        },
        removeItem: (k) => {
          try { ls.removeItem(k); } catch (err) { /* noop */ }
        },
        demoKeys: () => {
          try { return Object.keys(ls).filter((k) => k.indexOf('adoptDemo') === 0); } catch (err) { return []; }
        },
      };
    }
    const mem = new Map();
    return {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
      demoKeys: () => Array.from(mem.keys()).filter((k) => k.indexOf('adoptDemo') === 0),
    };
  })();

  if (IS_EMBED) {
    document.documentElement.classList.add('embed');
    try { document.body.classList.add('embed'); } catch (err) { /* noop */ }
  }

  const STORAGE_KEY = 'adoptDemoState_v2';
  const DRAFT_KEY = 'adoptDemoDraft_v2';
  const POSTS_KEY = 'adoptDemoPosts_v1';
  const ROOM_KEY = 'adoptDemoRoom_v2';
  const PING_KEY = 'adoptDemoPing_v1';
  const DEFAULT_ROOM = '5207';
  const MQTT_URL = 'wss://broker.emqx.io:8084/mqtt';
  const BASE_TS = new Date('2026-12-22T21:30:00+08:00').getTime();

  // 每个窗口一个独立身份：刷新后保留，新开窗口各自不同（用来区分“我”和“对方”）
  const APP_ID = (() => {
    try {
      if (window.name && window.name.indexOf('adoptTab:') === 0) return window.name.slice(9);
    } catch (err) {
      /* noop */
    }
    const id = 'u' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
    try {
      window.name = 'adoptTab:' + id;
    } catch (err) {
      /* noop */
    }
    return id;
  })();

  const defaultState = () => ({
    likes: {},
    favs: {},
    follows: {},
    applications: [],
    userComments: {},
    homeLiked: false,
    homeFollowed: false,
  });

  // 旧版消息用 'me' / 'other' 表示方向，统一改成语义角色：applicant（领养人）/ owner（送养方）
  function normalizeAppRecords(list) {
    if (!Array.isArray(list)) return [];
    list.forEach((app) => {
      if (!app || !Array.isArray(app.chat)) return;
      app.chat.forEach((msg) => {
        if (msg.from === 'me') msg.from = 'applicant';
        else if (msg.from === 'other') msg.from = 'owner';
      });
    });
    return list;
  }

  function loadState() {
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const merged = { ...defaultState(), ...parsed };
      merged.applications = normalizeAppRecords(merged.applications);
      return merged;
    } catch (err) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      /* 本地存储不可用时，演示仍在当前页面内有效 */
    }
    scheduleSync();
  }

  let state = loadState();

  /* ------------------------------------------------------------
     示例数据
     ------------------------------------------------------------ */

  const SEED_CARDS = [
    {
      id: 'xiaoju',
      name: '小橘',
      title: '暴雨夜捡到的小橘，想找一个不漏风的窗',
      species: 'cat',
      breed: '橘猫',
      sex: '公',
      ageLabel: '约8个月',
      ageGroup: 'young',
      neutered: true,
      health: '已驱虫、已绝育，抗体检测良好',
      district: '雁塔区',
      distance: 1.2,
      publisher: '西安领养日',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '领',
      avatarTone: 1,
      heat: 9842,
      likes: 1286,
      favs: 432,
      comments: 86,
      createdAt: BASE_TS - 120 * 60000,
      timeLabel: '2小时前',
      mediaType: 'video',
      duration: '00:18',
      media: [
        { type: 'sim-video', src: 'assets/card_xiaoju.jpg' },
        { type: 'image', src: 'assets/extra_cat_orange.jpg' },
        { type: 'image', src: 'assets/home_story.jpg' },
      ],
      traits: ['亲人粘人', '会用猫砂'],
      tags: ['#流浪猫领养', '#西安领养', '#给它一个家'],
      story:
        '10 月的一场暴雨里，小橘躲在小区的快递柜下面，浑身湿透，却一点也不凶。把它带回家后，它学会了用猫砂，也学会了在门口等人。\n\n现在它已经完成驱虫和绝育，只差一个不漏风的窗。',
      personality: '亲人、好奇，喜欢贴着人睡；见到陌生人会先观察几分钟，熟悉后主动蹭手。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '家中需封窗', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'niangao',
      name: '年糕',
      title: '会自己叼牵引绳的年糕，等一个每天遛它的人',
      species: 'dog',
      breed: '中华田园犬',
      sex: '母',
      ageLabel: '约1岁半',
      ageGroup: 'adult',
      neutered: true,
      health: '已驱虫、已绝育，体检健康',
      district: '长安区',
      distance: 3.6,
      publisher: '陈阿姨 · 个人救助',
      publisherType: 'personal',
      verifySub: '个人救助者 · 已完成实名确认',
      avatarChar: '陈',
      avatarTone: 0,
      heat: 8610,
      likes: 1102,
      favs: 388,
      comments: 74,
      createdAt: BASE_TS - 26 * 3600000,
      timeLabel: '昨天',
      mediaType: 'video',
      duration: '00:24',
      media: [
        { type: 'sim-video', src: 'assets/card_niangao.jpg' },
        { type: 'image', src: 'assets/extra_dog_sleep.jpg' },
      ],
      traits: ['温顺亲人', '会坐下'],
      tags: ['#流浪狗领养', '#西安领养', '#领养代替购买'],
      story:
        '年糕是去年冬天在工地门口被发现的，当时它一直跟着工人走，却没有人能带它回家。陈阿姨把它接回家，一养就是大半年。\n\n它最聪明的地方，是每天傍晚会自己把牵引绳叼到门口。现在陈阿姨年纪大了，希望给它找一个能每天陪它散步的家。',
      personality: '亲人、安静，喜欢跟着人走；和其他狗狗相处友好，出门不会乱冲。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '出门牵引、定期免疫', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'meiqiu',
      name: '煤球',
      title: '看起来高冷的煤球，其实是个贴贴怪',
      species: 'cat',
      breed: '蓝白英短串',
      sex: '公',
      ageLabel: '约2岁',
      ageGroup: 'adult',
      neutered: true,
      health: '已驱虫、已绝育，猫瘟抗体合格',
      district: '碑林区',
      distance: 2.4,
      publisher: '喵星救援',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '喵',
      avatarTone: 2,
      heat: 7925,
      likes: 986,
      favs: 512,
      comments: 63,
      createdAt: BASE_TS - 185 * 60000,
      timeLabel: '3小时前',
      mediaType: 'gallery',
      media: [
        { type: 'image', src: 'assets/card_meiqiu.jpg' },
        { type: 'image', src: 'assets/extra_cat_window.jpg' },
        { type: 'image', src: 'assets/extra_cat_sunglasses.jpg' },
      ],
      traits: ['外冷内热', '爱被摸头'],
      tags: ['#流浪猫领养', '#西安领养', '#猫咪找家'],
      story:
        '煤球刚被救助时总是一张严肃脸，缩在角落里不肯看人。志愿者每天陪它玩十分钟逗猫棒，第三周，它终于主动跳上了沙发。\n\n现在的煤球是个不折不扣的“贴贴怪”，喜欢晒太阳、钻纸箱，也喜欢在你敲键盘时趴在旁边。',
      personality: '慢热但亲人，熟悉后会主动蹭手、翻肚皮；喜欢安静的环境。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '家中需封窗', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'doubao',
      name: '豆包',
      title: '五个月大的豆包，等一个愿意教它长大的家',
      species: 'dog',
      breed: '柯基串串',
      sex: '母',
      ageLabel: '5个月',
      ageGroup: 'young',
      neutered: false,
      health: '已驱虫，疫苗待完成（领养后协助预约）',
      district: '未央区',
      distance: 6.8,
      publisher: '西安小动物保护协会',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '协',
      avatarTone: 1,
      heat: 7456,
      likes: 902,
      favs: 476,
      comments: 58,
      createdAt: BASE_TS - 300 * 60000,
      timeLabel: '5小时前',
      mediaType: 'gallery',
      media: [
        { type: 'image', src: 'assets/card_doubao.jpg' },
        { type: 'image', src: 'assets/extra_dog_puppy.jpg' },
      ],
      traits: ['活泼好奇', '正在学定点'],
      tags: ['#流浪狗领养', '#西安领养', '#给它一个家'],
      story:
        '豆包是被人装在纸箱里放在救助站门口的，箱子里只有半袋狗粮和一张写着“它很乖”的纸条。\n\n五个月大，正是需要人教规矩、也需要人陪它长大的时候。它已经学会在尿垫上定点，但偶尔还会犯错，希望你愿意耐心地教它。',
      personality: '活泼、好奇，喜欢咬玩具；独处时会哼唧，正在学习定点排泄。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '接受幼犬疫苗与行为训练', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'afu',
      name: '阿福',
      title: '七岁的阿福，想陪你慢慢走完后半程',
      species: 'dog',
      breed: '比格串串',
      sex: '公',
      ageLabel: '7岁',
      ageGroup: 'senior',
      neutered: true,
      health: '已驱虫、已绝育；老年犬，关节需日常留意',
      district: '莲湖区',
      distance: 4.1,
      publisher: '李师傅 · 个人救助',
      publisherType: 'personal',
      verifySub: '个人救助者 · 已完成实名确认',
      avatarChar: '李',
      avatarTone: 4,
      heat: 6890,
      likes: 845,
      favs: 398,
      comments: 67,
      createdAt: BASE_TS - 25 * 3600000,
      timeLabel: '昨天',
      mediaType: 'video',
      duration: '00:21',
      media: [
        { type: 'sim-video', src: 'assets/card_afu.jpg' },
        { type: 'image', src: 'assets/extra_dog_sleep.jpg' },
      ],
      traits: ['老友记', '性格稳定'],
      tags: ['#流浪狗领养', '#西安领养', '#给它一个家'],
      story:
        '阿福七岁了。它之前跟着一位独居老人生活，老人去世后，被邻居送到了李师傅这里。\n\n它走路不快，但每天最期待的还是出门散步的那二十分钟。老年犬需要更多耐心，也会给出很稳的陪伴。李师傅说：“它不年轻了，但它仍然值得一个不被放弃的家。”',
      personality: '沉稳、亲人，散步节奏慢；对小孩友好，不护食。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '愿意承担老年犬日常体检', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: true,
    },
    {
      id: 'tangyuan',
      name: '汤圆',
      title: '一见人就说话的汤圆，适合第一次养猫的你',
      species: 'cat',
      breed: '白色英短串',
      sex: '母',
      ageLabel: '约1岁',
      ageGroup: 'adult',
      neutered: false,
      health: '已驱虫，未绝育（领养后可协助预约）',
      district: '雁塔区',
      distance: 2.9,
      publisher: '西安领养日',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '领',
      avatarTone: 1,
      heat: 6234,
      likes: 768,
      favs: 356,
      comments: 49,
      createdAt: BASE_TS - 360 * 60000,
      timeLabel: '6小时前',
      mediaType: 'video',
      duration: '00:15',
      media: [
        { type: 'sim-video', src: 'assets/card_tangyuan.jpg' },
        { type: 'image', src: 'assets/extra_cat_tongue.jpg' },
      ],
      traits: ['爱聊天', '新手友好'],
      tags: ['#流浪猫领养', '#西安领养', '#猫咪找家'],
      story:
        '汤圆是在地下车库被发现的，应该是走丢或被遗弃的家猫。它特别爱说话，你叫它一声，它要回你三声。\n\n它对人几乎没有防备，第一次见面就会凑过来闻你的手。如果你一直想养一只猫，却担心自己没有经验，汤圆会是一个温柔的开始。',
      personality: '亲人、话多，喜欢被摸下巴；适应新环境较快，不挑食。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '家中需封窗', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'zhima',
      name: '芝麻',
      title: '安静陪读三年的芝麻，想继续做你的同桌',
      species: 'cat',
      breed: '狸花猫',
      sex: '公',
      ageLabel: '约3岁',
      ageGroup: 'adult',
      neutered: true,
      health: '已驱虫、已绝育，体检健康',
      district: '灞桥区',
      distance: 8.3,
      publisher: '王同学 · 个人救助',
      publisherType: 'personal',
      verifySub: '个人救助者 · 已完成实名确认',
      avatarChar: '王',
      avatarTone: 2,
      heat: 5410,
      likes: 612,
      favs: 291,
      comments: 38,
      createdAt: BASE_TS - 24 * 3600000,
      timeLabel: '昨天',
      mediaType: 'gallery',
      media: [
        { type: 'image', src: 'assets/card_zhima.jpg' },
        { type: 'image', src: 'assets/extra_cat_window.jpg' },
      ],
      traits: ['安静陪读', '不挑食'],
      tags: ['#流浪猫领养', '#西安领养', '#领养代替购买'],
      story:
        '芝麻是大学自习室楼下的常客，三年来陪很多学生度过了期末周。今年学校整治流浪猫，它被王同学暂时接回了家。\n\n芝麻很安静，不吵不闹，最喜欢趴在书桌边看人写字。因为王同学即将毕业离校，想趁这段时间帮它找到一个稳定的家。',
      personality: '安静、慢热，熟悉后会主动趴在腿边；不挑食，作息规律。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '接受室内养猫、封窗', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'kele',
      name: '可乐',
      title: '精力旺盛的可乐，需要一个爱运动的家',
      species: 'dog',
      breed: '边牧串串',
      sex: '公',
      ageLabel: '约2岁',
      ageGroup: 'adult',
      neutered: true,
      health: '已驱虫、已绝育，体检健康',
      district: '未央区',
      distance: 7.5,
      publisher: '西安小动物保护协会',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '协',
      avatarTone: 1,
      heat: 4720,
      likes: 534,
      favs: 267,
      comments: 41,
      createdAt: BASE_TS - 480 * 60000,
      timeLabel: '8小时前',
      mediaType: 'video',
      duration: '00:27',
      media: [
        { type: 'sim-video', src: 'assets/card_kele.jpg' },
        { type: 'image', src: 'assets/extra_dog_puppy.jpg' },
      ],
      traits: ['精力充沛', '爱玩飞盘'],
      tags: ['#流浪狗领养', '#西安领养', '#领养代替购买'],
      story:
        '可乐是只精力旺盛的边境牧羊犬串串，之前的主人因为工作调动无法继续照顾它。\n\n它很聪明，已经会坐下和握手，但每天需要足够的运动量。希望你不是一时心动，而是真的愿意陪它跑起来。',
      personality: '聪明、热情，喜欢追逐和接飞盘；独处时间过长会焦躁。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '每天保证 1 小时以上运动', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'xiaoman',
      name: '小满',
      title: '黑白小满，总爱把爪子搭在你的手上',
      species: 'cat',
      breed: '奶牛猫',
      sex: '母',
      ageLabel: '4个月',
      ageGroup: 'young',
      neutered: false,
      health: '已驱虫，疫苗待完成（领养后协助预约）',
      district: '新城区',
      distance: 5.2,
      publisher: '赵女士 · 个人救助',
      publisherType: 'personal',
      verifySub: '个人救助者 · 已完成实名确认',
      avatarChar: '赵',
      avatarTone: 3,
      heat: 3988,
      likes: 486,
      favs: 233,
      comments: 34,
      createdAt: BASE_TS - 600 * 60000,
      timeLabel: '10小时前',
      mediaType: 'gallery',
      media: [
        { type: 'image', src: 'assets/card_xiaoman.jpg' },
        { type: 'image', src: 'assets/extra_cat_tongue.jpg' },
      ],
      traits: ['爱搭爪子', '活泼黏人'],
      tags: ['#流浪猫领养', '#西安领养', '#给它一个家'],
      story:
        '小满是楼下便利店老板捡到的，当时只有手掌那么大。它最喜欢把两只前爪搭在人手上，像在认真和你握手。\n\n现在四个月大，正是最需要陪伴和教导的年纪。它会咬人的手玩，需要你用玩具耐心地引导。',
      personality: '活泼、黏人，喜欢跟着人走；正在学习不咬手，适合愿意陪玩的家庭。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '家中需封窗', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: false,
    },
    {
      id: 'naigai',
      name: '奶盖',
      title: '温柔的奶盖，会握手也会安静等你回家',
      species: 'dog',
      breed: '金毛',
      sex: '公',
      ageLabel: '4岁',
      ageGroup: 'adult',
      neutered: true,
      health: '已驱虫、已绝育，体检健康；有轻度分离焦虑',
      district: '雁塔区',
      distance: 5.0,
      publisher: '西安领养日',
      publisherType: 'agency',
      verifySub: '备案救助机构 · 已通过资质核验',
      avatarChar: '领',
      avatarTone: 1,
      heat: 3612,
      likes: 421,
      favs: 208,
      comments: 29,
      createdAt: BASE_TS - 23 * 3600000,
      timeLabel: '昨天',
      mediaType: 'gallery',
      media: [
        { type: 'image', src: 'assets/card_naigai.jpg' },
        { type: 'image', src: 'assets/extra_dog_sleep.jpg' },
      ],
      traits: ['温柔亲人', '需要陪伴'],
      tags: ['#流浪狗领养', '#西安领养', '#给它一个家'],
      story:
        '奶盖原来的家庭因为搬家无法带它一起走。它性格非常温和，会握手，也会安安静静地趴在脚边。\n\n因为有过一次被送走的经历，它单独在家时会有些焦虑。我们不希望它再经历一次“被留下”，所以会把“每天有人陪伴”写进领养条件里。',
      personality: '温柔、亲人，喜欢被梳毛；独处超过 6 小时会不安，需要耐心陪伴。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '每天有人陪伴、不接受长期笼养', '不遗弃、不转卖'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      special: true,
    },
  ];

  /* ------------------------------------------------------------
     健康证明（示例证件图由 SVG 生成，发布时也可上传真实图片）
     ------------------------------------------------------------ */

  const CERT_TITLE = {
    疫苗证明: '动物免疫证明',
    绝育证明: '绝育手术证明',
    体检报告: '健康体检报告',
    驱虫记录: '驱虫记录',
    未绝育说明: '未绝育情况说明',
  };

  function certSvgDataURL({ kind, petName, breed, line, no, date, issuer }) {
    const esc = escapeHTML;
    const title = CERT_TITLE[kind] || '健康证明';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="280" viewBox="0 0 400 280">
<defs><linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf7"/><stop offset="1" stop-color="#faf2e4"/></linearGradient></defs>
<rect width="400" height="280" fill="url(#p)"/>
<rect x="12" y="12" width="376" height="256" rx="10" fill="none" stroke="#c9b79f" stroke-width="2"/>
<rect x="18" y="18" width="364" height="244" rx="7" fill="none" stroke="#e3d6c3" stroke-width="1"/>
<text x="32" y="46" font-size="11" fill="#9a8a76" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">${esc(issuer)}</text>
<text x="200" y="90" text-anchor="middle" font-size="24" font-weight="700" fill="#3a2e24" letter-spacing="3" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">${esc(title)}</text>
<line x1="118" y1="102" x2="282" y2="102" stroke="#c0392b" stroke-width="2"/>
<text x="42" y="138" font-size="13" fill="#5b4c3e" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">宠物姓名：<tspan font-weight="700" fill="#2c231b">${esc(petName)}</tspan></text>
<text x="42" y="164" font-size="13" fill="#5b4c3e" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">品种：<tspan fill="#2c231b">${esc(breed)}</tspan></text>
<text x="42" y="190" font-size="12.5" fill="#5b4c3e" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">证明内容：<tspan fill="#2c231b">${esc(line)}</tspan></text>
<text x="42" y="216" font-size="11.5" fill="#6b5b4b" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">编号：${esc(no)}</text>
<text x="42" y="238" font-size="11.5" fill="#6b5b4b" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">日期：${esc(date)}</text>
<circle cx="324" cy="206" r="36" fill="none" stroke="#c0392b" stroke-width="3" opacity="0.85"/>
<circle cx="324" cy="206" r="28" fill="none" stroke="#c0392b" stroke-width="1.2" opacity="0.75"/>
<text x="324" y="202" text-anchor="middle" font-size="10.5" fill="#c0392b" font-weight="700" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">动物诊疗</text>
<text x="324" y="217" text-anchor="middle" font-size="9.5" fill="#c0392b" font-family="Noto Sans SC, Microsoft YaHei, sans-serif">专用章</text>
</svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function certSampleLine(kind) {
    return {
      疫苗证明: '已按免疫程序接种核心疫苗',
      绝育证明: '已完成绝育手术，恢复良好',
      体检报告: '基础体检未见明显异常',
      驱虫记录: '体内外驱虫已完成',
      未绝育说明: '目前未绝育，计划领养后安排',
    }[kind] || '情况属实';
  }

  function makeSeedCerts(card) {
    const seed = card.id.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const baseNo = 260100 + (seed % 8000);
    const certDate = `2026-11-${String(8 + (seed % 16)).padStart(2, '0')}`;
    const reviewDate = `2026-11-${String(22 + (seed % 6)).padStart(2, '0')}`;
    const issuer = '西安市雁塔区安宠动物医院';
    const build = (kind, line, index, note) => {
      const no = `XA-${baseNo + index}`;
      return {
        kind,
        src: certSvgDataURL({ kind, petName: card.name, breed: card.breed, line, no: `NO.${no}`, date: certDate, issuer }),
        status: 'verified',
        reviewNo: `PT-2026-${baseNo + index}`,
        reviewDate,
        issuer,
        date: certDate,
        note: note || '',
      };
    };
    const list = [
      build(
        '疫苗证明',
        card.species === 'cat' ? '猫三联 + 狂犬疫苗，抗体检测合格' : '犬四联 + 狂犬疫苗，抗体检测合格',
        1,
        '免疫在有效期内'
      ),
    ];
    if (card.neutered === true) {
      list.push(build('绝育证明', '已完成绝育手术，切口愈合良好', 2, '手术恢复良好'));
    } else {
      list.push(build('体检报告', '基础体检未见明显异常，暂未绝育', 2, card.neutered === false ? '领养后可协助预约绝育' : ''));
    }
    return list;
  }

  const RELEVANT_TAGS = [
    '#流浪猫领养',
    '#流浪狗领养',
    '#西安领养',
    '#领养代替购买',
    '#给它一个家',
    '#猫咪找家',
    '#狗狗找家',
  ];

  /* ---- 领养人资料字段（申请表单 & AI 初筛共用） ---- */
  const PROFILE_FIELDS = {
    housing: { label: '当前居住情况', options: ['整租', '自有住房', '与家人同住', '合租（已获室友同意）', '单位宿舍'] },
    job: { label: '工作 / 生活状态', options: ['在职（作息规律）', '在职（常加班/出差）', '自由职业/居家办公', '在校学生', '暂未工作'] },
    exp: { label: '养宠经验', options: ['没有养过', '养过猫', '养过狗', '猫狗都养过'] },
    elder: { label: '家中老人', options: ['没有老人', '有老人·同住', '有老人·不同住'] },
    child: { label: '家中孩童', options: ['没有孩童', '有 12 岁以下孩童·同住', '有 12 岁以上孩子·同住', '有孩童·不同住'] },
    family: { label: '同住家人意见', options: ['独居·自己做主', '同住家人全部同意', '只有部分家人同意', '家人不太支持'] },
    window: { label: '家中封窗', options: ['已封窗（有防护网）', '未封窗·接回家前会封好', '不打算封窗'] },
    resident: { label: '现有原住民', options: ['没有', '有猫', '有狗', '猫狗都有'] },
    time: { label: '每天陪伴时间', options: ['1 小时以内', '1–3 小时', '3 小时以上'] },
    followup: { label: '是否接受回访', options: ['接受 7/30/90 天回访', '不太方便回访'] },
  };

  const DEFAULT_PROFILE = {
    housing: '整租',
    job: '在职（作息规律）',
    exp: '没有养过',
    elder: '没有老人',
    child: '没有孩童',
    family: '独居·自己做主',
    window: '未封窗·接回家前会封好',
    resident: '没有',
    time: '1–3 小时',
    followup: '接受 7/30/90 天回访',
  };

  /* ---- 送养方可选硬性条件（AI 初筛依据） ---- */
  const HARD_CONDITIONS = [
    { id: 'no_share', label: '不接受合租或宿舍', field: 'housing', pass: ['整租', '自有住房', '与家人同住'] },
    { id: 'stable_job', label: '需有稳定工作或收入', field: 'job', pass: ['在职（作息规律）', '在职（常加班/出差）', '自由职业/居家办公'] },
    { id: 'need_exp', label: '需有养宠经验', field: 'exp', pass: ['养过猫', '养过狗', '猫狗都养过'] },
    { id: 'must_window', label: '必须已封窗', field: 'window', pass: ['已封窗（有防护网）'] },
    { id: 'no_kid', label: '家中无 12 岁以下幼童', field: 'child', pass: ['没有孩童', '有 12 岁以上孩子·同住', '有孩童·不同住'] },
    { id: 'no_elder', label: '家中无老人同住', field: 'elder', pass: ['没有老人', '有老人·不同住'] },
    { id: 'family_agree', label: '同住家人必须全部同意', field: 'family', pass: ['独居·自己做主', '同住家人全部同意'] },
    { id: 'only_pet', label: '需独宠（家中无其他猫狗）', field: 'resident', pass: ['没有'] },
    { id: 'time_3h', label: '每天陪伴 3 小时以上', field: 'time', pass: ['3 小时以上'] },
    { id: 'followup', label: '接受 7/30/90 天回访', field: 'followup', pass: ['接受 7/30/90 天回访'] },
  ];

  const HARD_MAP = Object.fromEntries(HARD_CONDITIONS.map((item) => [item.id, item]));

  const SEED_HARD_CONDITIONS = {
    xiaoju: ['must_window', 'family_agree', 'followup'],
    niangao: ['need_exp', 'no_share', 'followup'],
    meiqiu: ['must_window', 'only_pet', 'followup'],
    doubao: ['family_agree', 'no_share', 'followup'],
    afu: ['family_agree', 'stable_job', 'followup'],
    tangyuan: ['must_window', 'family_agree'],
    zhima: ['must_window', 'stable_job'],
    kele: ['time_3h', 'family_agree', 'followup'],
    xiaoman: ['must_window', 'no_kid', 'followup'],
    naigai: ['time_3h', 'must_window', 'family_agree', 'followup'],
  };

  SEED_CARDS.forEach((card) => {
    card.hardConditions = SEED_HARD_CONDITIONS[card.id] || [];
    card.certs = makeSeedCerts(card);
  });

  const FILTER_DEFS = [
    {
      key: 'district',
      label: '所在区域',
      options: [
        ['all', '不限'],
        ['雁塔区', '雁塔区'],
        ['长安区', '长安区'],
        ['未央区', '未央区'],
        ['碑林区', '碑林区'],
        ['莲湖区', '莲湖区'],
        ['新城区', '新城区'],
        ['灞桥区', '灞桥区'],
      ],
    },
    {
      key: 'age',
      label: '年龄阶段',
      options: [
        ['all', '不限'],
        ['young', '1 岁内'],
        ['adult', '1–6 岁'],
        ['senior', '7 岁+'],
      ],
    },
    {
      key: 'sex',
      label: '性别',
      options: [
        ['all', '不限'],
        ['公', '弟弟'],
        ['母', '妹妹'],
      ],
    },
    {
      key: 'neutered',
      label: '绝育情况',
      options: [
        ['all', '不限'],
        ['yes', '已绝育'],
        ['no', '未绝育'],
      ],
    },
    {
      key: 'media',
      label: '内容形式',
      options: [
        ['all', '不限'],
        ['video', '视频'],
        ['gallery', '图文'],
      ],
    },
  ];

  const SAMPLE_MEDIA = {
    orange: {
      type: 'image',
      src: 'assets/extra_cat_orange.jpg',
      sampleKey: 'orange',
      label: '示例素材 · 栗子',
    },
    puppy: {
      type: 'image',
      src: 'assets/extra_dog_puppy.jpg',
      sampleKey: 'puppy',
      label: '示例素材 · 小狗',
    },
    video: {
      type: 'sim-video',
      src: 'assets/card_kele.jpg',
      sampleKey: 'video',
      label: '示例素材 · 视频',
    },
  };

  // 选图弹层里用来展示的素材名（比 SAMPLE_MEDIA.label 更短）
  const SAMPLE_PICK_LABELS = {
    orange: '橘猫 · 图文',
    puppy: '小狗 · 图文',
    video: '边牧 · 视频',
  };

  // 家里环境示例照片：私聊发照片 / 申请住家环境照片时直接列出来供勾选
  const HOME_PHOTOS = [
    { src: 'assets/home_window.jpg', label: '封窗防护' },
    { src: 'assets/home_balcony.jpg', label: '封闭阳台' },
    { src: 'assets/home_living.jpg', label: '客厅活动区' },
    { src: 'assets/home_dog.jpg', label: '狗狗活动区' },
  ];

  const AI_SUGGESTIONS = {
    orange: {
      title: '爱晒太阳的栗子，等一个安稳的家',
      desc:
        '栗子是一只约一岁半的橘猫，已驱虫、已绝育，体检健康。它性格温顺，喜欢晒太阳，也会自己在猫抓板上磨爪。希望新主人同城稳定居住、全家同意、家中封窗，做到不遗弃、不转卖。',
      petName: '栗子',
      species: 'cat',
      sex: '母',
      age: 'adult',
      neutered: '已绝育',
      district: '雁塔区',
      health: '已驱虫、已绝育，体检健康',
      tags: ['#流浪猫领养', '#西安领养', '#给它一个家'],
      hard: ['must_window', 'family_agree', 'followup'],
    },
    puppy: {
      title: '五个月的小狗，等一个愿意教它长大的家',
      desc:
        '它是一只约五个月大的小狗，已驱虫，疫苗待完成。性格活泼好奇，正在学习定点排泄，偶尔还会犯错。希望遇到有耐心、愿意陪它长大的领养人，同城稳定居住、全家同意，不遗弃、不转卖。',
      petName: '小豆包',
      species: 'dog',
      sex: '母',
      age: 'young',
      neutered: '未绝育',
      district: '未央区',
      health: '已驱虫，疫苗待完成',
      tags: ['#流浪狗领养', '#西安领养', '#给它一个家'],
      hard: ['family_agree', 'no_share', 'followup'],
    },
    video: {
      title: '精力旺盛的可乐，需要一个爱运动的家',
      desc:
        '可乐是一只约两岁的边牧串串，已驱虫、已绝育，体检健康。它聪明热情，已经会坐下和握手，每天需要至少一小时的户外运动。希望新主人同城稳定居住、全家同意领养，不遗弃、不转卖。',
      petName: '可乐',
      species: 'dog',
      sex: '公',
      age: 'adult',
      neutered: '已绝育',
      district: '未央区',
      health: '已驱虫、已绝育，体检健康',
      tags: ['#流浪狗领养', '#西安领养', '#领养代替购买'],
      hard: ['time_3h', 'family_agree', 'followup'],
    },
    generic: {
      title: '等待回家的小家伙，希望遇见有耐心的你',
      desc:
        '它已完成基础驱虫，健康状况良好，性格亲人。希望新主人同城稳定居住、全家同意领养，给它稳定的生活，并做到不遗弃、不转卖。',
      tags: ['#西安领养', '#领养代替购买', '#给它一个家'],
      hard: ['family_agree', 'followup'],
    },
  };

  /* ------------------------------------------------------------
     运行时状态
     ------------------------------------------------------------ */

  function loadPosts() {
    try {
      const raw = store.getItem(POSTS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (err) {
      return [];
    }
  }

  let userPosts = loadPosts();
  let moduleOpen = false;
  let detailOpen = false;
  let publishOpen = false;
  let currentCardId = null;
  let publishOrigin = 'module';

  let sortMode = 'hot';
  let category = 'all';
  let filters = { district: 'all', age: 'all', sex: 'all', neutered: 'all', media: 'all' };
  let draftFilters = { ...filters };

  let sheetType = null;
  let sheetMeta = {};
  let currentApply = null;
  let pickKind = null;
  let pickSelected = new Set();
  let pickItems = [];
  let pickReturnScroll = 0;

  let chatOpen = false;
  let currentChatAppId = null;
  const typingApps = new Set();

  let publishMedia = [];
  let publishTags = new Set();
  let publishHard = new Set();
  let publishCerts = {};
  let pendingCertKind = null;
  let publishSeg = { species: 'cat', sex: '公', age: 'young', neutered: '已绝育' };
  let draftLoaded = false;

  let toastTimer = null;

  /* ------------------------------------------------------------
     DOM 引用
     ------------------------------------------------------------ */

  const phone = $('#phone');
  const homeView = $('#homeView');
  const moduleView = $('#moduleView');
  const detailView = $('#detailView');
  const publishView = $('#publishView');
  const chatView = $('#chatView');
  const moduleScroll = $('#moduleScroll');
  const adoptList = $('#adoptList');
  const listSummary = $('#listSummary');
  const heroPetCount = $('#heroPetCount');
  const sortTabs = $('#sortTabs');
  const catScroll = $('#catScroll');
  const filterBtn = $('#filterBtn');
  const filterCount = $('#filterCount');
  const dockMineBadge = $('#dockMineBadge');

  const detailScroll = $('#detailScroll');
  const mediaTrack = $('#mediaTrack');
  const detailMedia = $('#detailMedia');
  const mediaBadge = $('#mediaBadge');
  const mediaCount = $('#mediaCount');
  const videoPlayBig = $('#videoPlayBig');
  const videoProgress = $('#videoProgress');
  const detailBody = $('#detailBody');
  const detailBar = $('#detailBar');

  const publishScroll = $('#publishScroll');
  const publishMediaGrid = $('#publishMediaGrid');
  const fileInput = $('#fileInput');
  const samplePickBtn = $('#samplePickBtn');
  const mediaError = $('#mediaError');
  const tagError = $('#tagError');
  const tagPicker = $('#tagPicker');
  const pubTitle = $('#pubTitle');
  const pubDesc = $('#pubDesc');
  const pubPetName = $('#pubPetName');
  const pubDistrict = $('#pubDistrict');
  const pubHealth = $('#pubHealth');
  const pubMediaCounter = $('#pubMediaCounter');
  const pubTagCounter = $('#pubTagCounter');
  const checkMedia = $('#checkMedia');
  const checkTags = $('#checkTags');
  const checkHard = $('#checkHard');
  const checkCerts = $('#checkCerts');
  const secMedia = $('#secMedia');
  const secTags = $('#secTags');
  const secHard = $('#secHard');
  const secCerts = $('#secCerts');
  const hardPicker = $('#hardPicker');
  const hardError = $('#hardError');
  const pubHardCounter = $('#pubHardCounter');
  const pubCertCounter = $('#pubCertCounter');
  const certGrid = $('#certGrid');
  const certFileInput = $('#certFileInput');
  const certError = $('#certError');

  const chatScroll = $('#chatScroll');
  const chatQuick = $('#chatQuick');
  const chatInput = $('#chatInput');
  const chatForm = $('#chatForm');
  const pickFileInput = $('#pickFileInput');
  const chatPeerAva = $('#chatPeerAva');
  const chatPeerName = $('#chatPeerName');
  const chatPeerSub = $('#chatPeerSub');

  const sheetLayer = $('#sheetLayer');
  const sheet = $('#sheet');
  const sheetBackdrop = $('#sheetBackdrop');
  const toast = $('#toast');

  /* ------------------------------------------------------------
     数据访问
     ------------------------------------------------------------ */

  function allCards() {
    return [...SEED_CARDS, ...userPosts];
  }

  function getCard(id) {
    return allCards().find((card) => card.id === id);
  }

  // 是不是“我”发布的卡片（对端同步过来的发布卡不算我的）
  function isMineCard(card) {
    return !!card && card.publisherType === 'mine' && (!card.ownerId || card.ownerId === APP_ID);
  }

  // 我提交的申请（旧数据没有 applicantId 时默认算我的）
  function myApplications() {
    return state.applications.filter((app) => !app.applicantId || app.applicantId === APP_ID);
  }

  // 我收到的申请：只包含通过 AI 初筛、真正被转交给送养方的
  function receivedApplications(cardId) {
    return state.applications.filter(
      (app) =>
        app.ownerId === APP_ID &&
        app.applicantId &&
        app.applicantId !== APP_ID &&
        app.screening &&
        app.screening.passed &&
        (!cardId || app.cardId === cardId)
    );
  }

  function isLiked(id) {
    return !!state.likes[id];
  }

  function isFaved(id) {
    return !!state.favs[id];
  }

  function likeCount(card) {
    return (card.likes || 0) + (isLiked(card.id) ? 1 : 0);
  }

  function favCount(card) {
    return (card.favs || 0) + (isFaved(card.id) ? 1 : 0);
  }

  function commentCount(card) {
    return (card.comments || 0) + ((state.userComments[card.id] || []).length);
  }

  function heatScore(card) {
    return (card.heat || 0) + (isLiked(card.id) ? 3 : 0) + (isFaved(card.id) ? 5 : 0);
  }

  function hotRankMap() {
    const sorted = [...allCards()].sort((a, b) => heatScore(b) - heatScore(a));
    const map = {};
    sorted.forEach((card, index) => {
      map[card.id] = index + 1;
    });
    return map;
  }

  function hasApplication(cardId) {
    return myApplications().some((app) => app.cardId === cardId);
  }

  function applicationFor(cardId) {
    return myApplications().find((app) => app.cardId === cardId) || null;
  }

  function matchesCategory(card, cat) {
    if (cat === 'cat') return card.species === 'cat';
    if (cat === 'dog') return card.species === 'dog';
    if (cat === 'senior') return card.ageGroup === 'senior';
    if (cat === 'special') return !!card.special;
    return true;
  }

  function matchesFilters(card, f) {
    if (f.district !== 'all' && card.district !== f.district) return false;
    if (f.age !== 'all' && card.ageGroup !== f.age) return false;
    if (f.sex !== 'all' && card.sex !== f.sex) return false;
    if (f.neutered === 'yes' && card.neutered !== true) return false;
    if (f.neutered === 'no' && card.neutered !== false) return false;
    if (f.media !== 'all' && card.mediaType !== f.media) return false;
    return true;
  }

  function getFilteredCards(cat = category, f = filters, mode = sortMode) {
    const list = allCards().filter((card) => matchesCategory(card, cat) && matchesFilters(card, f));
    if (mode === 'hot') {
      list.sort((a, b) => heatScore(b) - heatScore(a) || a.distance - b.distance);
    } else if (mode === 'new') {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } else if (mode === 'near') {
      list.sort((a, b) => a.distance - b.distance || heatScore(b) - heatScore(a));
    }
    return list;
  }

  function selectedFilterCount() {
    return Object.values(filters).filter((value) => value !== 'all').length;
  }

  function draftFilterCount() {
    return Object.values(draftFilters).filter((value) => value !== 'all').length;
  }

  /* ------------------------------------------------------------
     Toast
     ------------------------------------------------------------ */

  function showToast(message, duration = 2200) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
  }

  /* ------------------------------------------------------------
     视图切换
     ------------------------------------------------------------ */

  function syncViews() {
    moduleView.classList.toggle('active', moduleOpen);
    detailView.classList.toggle('active', detailOpen);
    publishView.classList.toggle('active', publishOpen);
    chatView.classList.toggle('active', chatOpen);
    phone.classList.toggle('in-chat', chatOpen);
    phone.dataset.mode = detailOpen || publishOpen || chatOpen ? 'light' : 'dark';
  }

  function stopDetailVideo() {
    const item = mediaTrack.querySelector('.sim-video');
    if (item) item.classList.remove('playing');
    videoProgress.classList.remove('show', 'paused');
    mediaTrack.querySelectorAll('video').forEach((video) => {
      try {
        video.pause();
      } catch (err) {
        /* noop */
      }
    });
  }

  function openModule() {
    moduleOpen = true;
    detailOpen = false;
    publishOpen = false;
    chatOpen = false;
    currentChatAppId = null;
    stopDetailVideo();
    syncViews();
  }

  function closeModule() {
    closeSheet();
    detailOpen = false;
    publishOpen = false;
    chatOpen = false;
    currentChatAppId = null;
    moduleOpen = false;
    stopDetailVideo();
    syncViews();
  }

  function openDetail(id) {
    const card = getCard(id);
    if (!card) return;
    currentCardId = id;
    moduleOpen = true;
    detailOpen = true;
    publishOpen = false;
    chatOpen = false;
    currentChatAppId = null;
    renderDetail(card);
    syncViews();
    requestAnimationFrame(() => {
      detailScroll.scrollTop = 0;
      mediaTrack.scrollLeft = 0;
    });
  }

  function closeDetail() {
    closeSheet();
    detailOpen = false;
    chatOpen = false;
    currentChatAppId = null;
    stopDetailVideo();
    syncViews();
  }

  /* ------------------------------------------------------------
     列表渲染
     ------------------------------------------------------------ */

  function categoryLabel(cat = category) {
    return {
      all: '全部领养',
      cat: '猫咪',
      dog: '狗狗',
      senior: '老友记',
      special: '特殊需要',
    }[cat] || '全部领养';
  }

  function sortLabel(mode = sortMode) {
    return { hot: '热度', new: '最新发布', near: '距离' }[mode] || '热度';
  }

  function rankBadgeHTML(card) {
    if (sortMode === 'hot') {
      const rank = hotRankMap()[card.id] || 99;
      const cls = rank <= 3 ? `r${rank}` : 'rn';
      const flameCls = rank <= 3 ? 'fill' : '';
      return `<span class="rank-badge ${cls}">${icon('flame', flameCls)}Top ${rank}</span>`;
    }
    if (sortMode === 'new') {
      return `<span class="rank-badge rnew">${icon('clock')}${escapeHTML(card.timeLabel || '刚刚')}</span>`;
    }
    return `<span class="rank-badge rnear">${icon('pin')}距你 ${Number(card.distance || 0).toFixed(1)}km</span>`;
  }

  function mediaTypeLabel(card) {
    if (card.mediaType === 'video') {
      return `${icon('video')} 视频 ${escapeHTML(card.duration || '00:18')}`;
    }
    return `${icon('image')} 图文 ${card.media.length}图`;
  }

  function cardMediaHTML(card) {
    const first = card.media[0];
    if (first.type === 'video') {
      return `<video src="${escapeHTML(first.src)}#t=0.1" muted playsinline preload="metadata"></video><span class="media-play-dot">${icon('play', 'fill')}</span>`;
    }
    if (card.mediaType === 'video') {
      return `<img src="${escapeHTML(first.src)}" alt="${escapeHTML(card.name)}" loading="lazy"><span class="media-play-dot">${icon('play', 'fill')}</span>`;
    }
    return `<img src="${escapeHTML(first.src)}" alt="${escapeHTML(card.name)}" loading="lazy">`;
  }

  function verifyChipHTML(card) {
    if (card.publisherType === 'agency') {
      return `<span class="verify-chip agency">${icon('shield')}机构已核验</span>`;
    }
    if (isMineCard(card)) {
      return `<span class="verify-chip mine">我的发布</span>`;
    }
    return `<span class="verify-chip personal">个人救助</span>`;
  }

  function petCardHTML(card, index) {
    const liked = isLiked(card.id);
    const faved = isFaved(card.id);
    const tone = card.avatarTone ?? 0;
    return `
      <article class="pet-card" data-id="${escapeHTML(card.id)}" tabindex="0" aria-label="${escapeHTML(card.title)}" style="animation-delay:${Math.min(index, 5) * 34}ms">
        <div class="card-main">
          <div class="card-info">
            <div class="rank-row">${rankBadgeHTML(card)}</div>
            <h3 class="pet-title">${escapeHTML(card.title)}</h3>
            <div class="pet-sub">${escapeHTML(card.breed)} · ${escapeHTML(card.sex)} · ${escapeHTML(card.ageLabel)}</div>
            <div class="trait-row">
              ${card.traits.slice(0, 2).map((trait) => `<span class="trait-chip">${escapeHTML(trait)}</span>`).join('')}
            </div>
            <div class="heat-row">
              ${icon('flame', 'fill')}<span class="heat-label">热度</span><span class="heat-num">${formatNum(heatScore(card))}</span>
            </div>
            <div class="loc-row">${icon('pin')} ${escapeHTML(card.district)} · ${Number(card.distance || 0).toFixed(1)}km</div>
          </div>
          <div class="card-media">
            ${cardMediaHTML(card)}
            <span class="media-type">${mediaTypeLabel(card)}</span>
          </div>
        </div>
        <div class="card-foot">
          <div class="publisher">
            <span class="pub-avatar av-tone-${tone}">${escapeHTML(card.avatarChar || '它')}</span>
            <span class="pub-name">${escapeHTML(card.publisher)}</span>
            ${verifyChipHTML(card)}
          </div>
          <div class="card-actions">
            <button class="act-btn act-like ${liked ? 'liked' : ''}" type="button" data-action="like" data-id="${escapeHTML(card.id)}" aria-label="点赞" aria-pressed="${liked}">
              ${icon('heart', liked ? 'fill' : '')}<span>${likeCount(card)}</span>
            </button>
            <button class="act-btn act-fav ${faved ? 'faved' : ''}" type="button" data-action="fav" data-id="${escapeHTML(card.id)}" aria-label="收藏" aria-pressed="${faved}">
              ${icon('star', faved ? 'fill' : '')}<span>${favCount(card)}</span>
            </button>
            <button class="act-btn" type="button" data-action="comment" data-id="${escapeHTML(card.id)}" aria-label="评论">
              ${icon('comment')}<span>${commentCount(card)}</span>
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function emptyStateHTML() {
    const hasNarrow = category !== 'all' || selectedFilterCount() > 0;
    return `
      <div class="empty-state">
        ${icon('paw', 'fill')}
        <b>${hasNarrow ? '这个筛选条件下暂时没有待领养的毛孩子' : '还没有领养信息'}</b>
        <span>${hasNarrow ? '换个区域或年龄看看，也许它就在不远处。' : '成为第一个发布领养信息的人吧。'}</span>
        ${hasNarrow ? '<button type="button" data-reset-filters>清空筛选，看看全部</button>' : ''}
      </div>
    `;
  }

  function syncControlsUI() {
    $$('.sort-tab', sortTabs).forEach((btn) => btn.classList.toggle('active', btn.dataset.sort === sortMode));
    $$('.cat-chip', catScroll).forEach((btn) => btn.classList.toggle('active', btn.dataset.cat === category));
    const count = selectedFilterCount();
    filterCount.hidden = count === 0;
    filterCount.textContent = String(count);
    filterBtn.classList.toggle('has-filter', count > 0);
  }

  function syncDockBadge() {
    const favs = Object.values(state.favs).filter(Boolean).length;
    const total = favs + myApplications().length + userPosts.filter((card) => isMineCard(card)).length;
    dockMineBadge.hidden = total === 0;
    dockMineBadge.textContent = String(total);
    updateSyncBanner();
  }

  function renderFeed() {
    const list = getFilteredCards();
    const rankMap = hotRankMap();
    adoptList.innerHTML = list.length
      ? list.map((card, index) => petCardHTML(card, index)).join('')
      : emptyStateHTML();

    const hasExtraFilter = selectedFilterCount() > 0;
    listSummary.textContent = `${categoryLabel()} · ${list.length} 条${hasExtraFilter ? '（已筛选）' : ''} · 按${sortLabel()}排序`;
    heroPetCount.textContent = String(118 + allCards().length);
    syncControlsUI();
    syncDockBadge();
    // 让热榜卡片记住自己的全局名次，便于详情页复用
    adoptList.dataset.ranks = JSON.stringify(rankMap);
  }

  function refreshCardUI(id, animatedAction) {
    const card = getCard(id);
    if (!card) return;
    const liked = isLiked(id);
    const faved = isFaved(id);

    $$(`.pet-card[data-id="${CSS.escape(id)}"]`).forEach((el) => {
      const likeBtn = $('[data-action="like"]', el);
      const favBtn = $('[data-action="fav"]', el);
      const commentBtn = $('[data-action="comment"]', el);

      if (likeBtn) {
        likeBtn.classList.toggle('liked', liked);
        likeBtn.setAttribute('aria-pressed', String(liked));
        likeBtn.innerHTML = `${icon('heart', liked ? 'fill' : '')}<span>${likeCount(card)}</span>`;
      }
      if (favBtn) {
        favBtn.classList.toggle('faved', faved);
        favBtn.setAttribute('aria-pressed', String(faved));
        favBtn.innerHTML = `${icon('star', faved ? 'fill' : '')}<span>${favCount(card)}</span>`;
      }
      if (commentBtn) {
        commentBtn.innerHTML = `${icon('comment')}<span>${commentCount(card)}</span>`;
      }

      if (animatedAction === 'like' && likeBtn) {
        likeBtn.classList.remove('pop');
        void likeBtn.offsetWidth;
        likeBtn.classList.add('pop');
        setTimeout(() => likeBtn.classList.remove('pop'), 360);
      }
      if (animatedAction === 'fav' && favBtn) {
        favBtn.classList.remove('pop');
        void favBtn.offsetWidth;
        favBtn.classList.add('pop');
        setTimeout(() => favBtn.classList.remove('pop'), 360);
      }
    });

    // 热度数字在卡片内也要同步
    $$(`.pet-card[data-id="${CSS.escape(id)}"] .heat-num`).forEach((el) => {
      el.textContent = formatNum(heatScore(card));
    });

    if (detailOpen && currentCardId === id) {
      const heatEl = $('.detail-heat', detailBody);
      if (heatEl) {
        heatEl.innerHTML = `${icon('flame', 'fill')} 近7天热度 ${formatNum(heatScore(card))}`;
      }
      refreshDetailBar();
    }
    syncDockBadge();
  }

  function toggleLike(id, sourceBtn) {
    const active = !isLiked(id);
    if (active) state.likes[id] = true;
    else delete state.likes[id];
    saveState();
    refreshCardUI(id, 'like');
    showToast(active ? '已点赞 · 热度 +3' : '已取消点赞');
    if (sourceBtn) {
      // 保留点击态的小反馈
      sourceBtn.blur();
    }
  }

  function toggleFav(id) {
    const active = !isFaved(id);
    if (active) state.favs[id] = true;
    else delete state.favs[id];
    saveState();
    refreshCardUI(id, 'fav');
    showToast(active ? '已收藏，可在「我的」查看' : '已取消收藏');
  }

  function scrollToListStart() {
    const anchor = $('.list-head');
    if (!anchor) return;
    const sr = moduleScroll.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    const delta = ar.top - sr.top;
    if (delta > 70) {
      moduleScroll.scrollTo({ top: moduleScroll.scrollTop + delta - 92, behavior: 'smooth' });
    }
  }

  /* ------------------------------------------------------------
     首页交互
     ------------------------------------------------------------ */

  function syncHomeUI() {
    const likeBtn = $('#homeLikeBtn');
    const likeCountEl = $('#homeLikeCount');
    const followBtn = $('#homeFollowBtn');
    likeBtn.classList.toggle('liked', !!state.homeLiked);
    likeCountEl.textContent = state.homeLiked ? '2.4w' : '2.3w';
    followBtn.classList.toggle('followed', !!state.homeFollowed);
  }

  function openPlusSheet() {
    openSheet(
      'plus',
      '',
      sheetTop('发布作品') +
        `<div class="sheet-inner">
          <div class="plus-options">
            <button class="plus-opt" type="button" data-plus="adopt">
              <span class="po-ico">${icon('heart', 'fill')}</span>
              <span class="po-main"><b>发布领养信息</b><span>带图片 / 视频和领养话题，进入「爱心领养」</span></span>
              <span class="prow-arrow">${icon('chev-right')}</span>
            </button>
            <button class="plus-opt dim" type="button" data-plus="normal">
              <span class="po-ico">${icon('video')}</span>
              <span class="po-main"><b>普通日常作品</b><span>不进入「爱心领养」，仅作为普通内容</span></span>
              <span class="prow-arrow">${icon('chev-right')}</span>
            </button>
          </div>
        </div>`
    );
  }

  /* ------------------------------------------------------------
     详情页
     ------------------------------------------------------------ */

  function detailFactGridHTML(card) {
    const factLabel = isMineCard(card) ? '类型' : '品种';
    const neuterLabel = card.neutered === true ? '已绝育' : card.neutered === false ? '未绝育' : '不详';
    const sexLabel = card.sex === '公' ? '弟弟' : card.sex === '母' ? '妹妹' : card.sex;
    const facts = [
      { value: card.breed, label: factLabel },
      { value: sexLabel, label: '性别' },
      { value: card.ageLabel, label: '年龄' },
      { value: neuterLabel, label: '绝育' },
    ];
    return facts
      .map(
        (fact) =>
          `<div class="fact-item"><div class="fact-val">${escapeHTML(fact.value)}</div><div class="fact-label">${fact.label}</div></div>`
      )
      .join('');
  }

  function hardBoxHTML(card) {
    const ids = Array.isArray(card.hardConditions) ? card.hardConditions : [];
    const defs = ids.map((id) => HARD_MAP[id]).filter(Boolean);
    if (!defs.length) return '';
    return `
      <div class="hard-box">
        <div class="hard-head">
          <span class="hard-title">${icon('sparkle')} 送养方的硬性条件</span>
          <span class="hard-badge">AI 初筛依据</span>
        </div>
        <div class="hard-tags">
          ${defs.map((d) => `<span class="hard-tag">${icon('shield')} ${escapeHTML(d.label)}</span>`).join('')}
        </div>
        <p class="hard-note">提交申请后，AI 会先按以上条件比对资料：任意一项不符会被直接拦截、不转交送养方；全部符合才会转交并进入人工私聊。</p>
      </div>`;
  }

  function certCardHTML(cert, index) {
    const ok = cert.status === 'verified';
    return `
      <button class="cert-card" type="button" data-detail-action="cert" data-cert-index="${index}">
        <span class="cert-thumb"><img src="${escapeHTML(cert.src)}" alt="${escapeHTML(cert.kind)}"></span>
        <span class="cert-info">
          <b>${escapeHTML(cert.kind)}</b>
          <span class="cert-status ${ok ? 'ok' : 'pending'}">${ok ? icon('shield') + '平台已核验' : icon('clock') + '平台审核中'}</span>
        </span>
        <span class="cert-zoom">${icon('search')}</span>
      </button>`;
  }

  function certSectionHTML(card) {
    const certs = Array.isArray(card.certs) ? card.certs : [];
    if (!certs.length) return '';
    const verified = certs.filter((c) => c.status === 'verified').length;
    return `
      <div class="cert-section">
        <div class="cert-head">
          <h3>健康证明</h3>
          <span class="cert-head-badge">${verified === certs.length ? icon('shield') + '平台已核验 ' + verified + ' 项' : '平台审核中'}</span>
        </div>
        <div class="cert-list">${certs.map((cert, index) => certCardHTML(cert, index)).join('')}</div>
        <p class="cert-tip">${icon('info')} 证明由送养方上传，平台审核其合法性与有效期后展示；点击可查看证明详情与审核信息。</p>
      </div>`;
  }

  function renderDetail(card) {
    const rank = hotRankMap()[card.id] || 99;
    const isVideo = card.mediaType === 'video';
    const hasRealVideo = card.media.some((m) => m.type === 'video');
    const isSimVideo = isVideo && !hasRealVideo;

    // 媒体区
    mediaTrack.innerHTML = card.media
      .map((m, index) => {
        if (m.type === 'video') {
          return `<div class="media-item video-item"><video src="${escapeHTML(m.src)}#t=0.1" controls playsinline preload="metadata"></video></div>`;
        }
        if (index === 0 && isVideo) {
          return `<div class="media-item sim-video" data-index="0"><img src="${escapeHTML(m.src)}" alt="${escapeHTML(card.name)}"></div>`;
        }
        return `<div class="media-item"><img src="${escapeHTML(m.src)}" alt="${escapeHTML(card.name)} 照片 ${index + 1}"></div>`;
      })
      .join('');

    detailMedia.dataset.mode = isVideo ? (isSimVideo ? 'sim-video' : 'video') : 'gallery';
    mediaBadge.hidden = false;
    mediaBadge.innerHTML = isVideo
      ? `${icon('video')} 视频 · ${escapeHTML(card.duration || '00:18')}`
      : `${icon('image')} 图文 · ${card.media.length} 图`;

    if (isSimVideo) {
      mediaCount.textContent = '';
      videoPlayBig.hidden = false;
      videoProgress.classList.remove('show', 'paused');
      videoProgress.style.setProperty('--dur', simDurationSeconds(card.duration) + 's');
      const bar = videoProgress.querySelector('span');
      if (bar) bar.style.animation = 'none';
    } else if (hasRealVideo) {
      mediaCount.textContent = card.media.length > 1 ? `1/${card.media.length}` : '';
      videoPlayBig.hidden = true;
      videoProgress.classList.remove('show', 'paused');
    } else {
      mediaCount.textContent = card.media.length > 1 ? `1/${card.media.length}` : '';
      videoPlayBig.hidden = true;
      videoProgress.classList.remove('show', 'paused');
    }
    mediaTrack.scrollLeft = 0;

    // 内容区
    let topBadge = '';
    if (sortMode === 'hot') {
      const cls = rank <= 3 ? `r${rank}` : 'rn';
      topBadge = `<span class="rank-badge ${cls}">${icon('flame', rank <= 3 ? 'fill' : '')}热度 Top ${rank}</span>`;
    } else if (isMineCard(card)) {
      topBadge = `<span class="rank-badge rnew">${icon('clock')}${escapeHTML(card.timeLabel || '刚刚')}</span>`;
    } else {
      topBadge = `<span class="rank-badge rn">${icon('flame')}近7天热度榜</span>`;
    }

    const acStatus =
      card.publisherType === 'agency'
        ? '<span class="ac-status verified">机构已核验</span>'
        : isMineCard(card)
        ? '<span class="ac-status">我发布的 · 待热度累积</span>'
        : '<span class="ac-status">发布者已确认</span>';

    const followBtn =
      isMineCard(card)
        ? ''
        : `<button class="follow-btn ${state.follows[card.id] ? 'following' : ''}" type="button" data-detail-action="follow">${
            state.follows[card.id] ? '已关注' : '+ 关注'
          }</button>`;

    const verifyInline =
      card.publisherType === 'agency'
        ? `<span class="verify-chip agency">${icon('shield')}机构已核验</span>`
        : card.publisherType === 'personal'
        ? '<span class="verify-chip personal">个人救助</span>'
        : '<span class="verify-chip mine">我的发布</span>';

    detailBody.innerHTML = `
      <div class="detail-rankline">
        ${topBadge}
        <span class="detail-heat">${icon('flame', 'fill')} 近7天热度 ${formatNum(heatScore(card))}</span>
      </div>
      <h2 class="detail-title">${escapeHTML(card.title)}</h2>
      <div class="detail-publisher">
        <span class="detail-avatar av-tone-${card.avatarTone ?? 0}">${escapeHTML(card.avatarChar || '它')}</span>
        <div class="detail-pub-info">
          <div class="detail-pub-name">${escapeHTML(card.publisher)} ${verifyInline}</div>
          <div class="detail-pub-sub">${escapeHTML(card.verifySub || '')}</div>
        </div>
        ${followBtn}
      </div>
      <div class="fact-grid">${detailFactGridHTML(card)}</div>
      <div class="detail-loc-row">
        ${icon('pin')} 西安 · ${escapeHTML(card.district)} · 距你 ${Number(card.distance || 0).toFixed(1)}km
        <span>·</span> ${isMineCard(card) ? '刚刚发布' : `${escapeHTML(card.timeLabel || '')}发布`}
      </div>
      <div class="detail-section">
        <h3>它的故事</h3>
        <p class="detail-story">${escapeHTML(card.story)}</p>
      </div>
      <div class="detail-section">
        <h3>领养前请知悉</h3>
        <div class="condition-grid">
          ${card.conditions
            .map((item) => `<div class="condition-item">${icon('check')}<span>${escapeHTML(item)}</span></div>`)
            .join('')}
        </div>
      </div>
      ${hardBoxHTML(card)}
      <div class="adopt-card-box">
        <div class="ac-head">
          <h3>安心领养卡</h3>
          ${acStatus}
        </div>
        <div class="ac-row"><span class="ac-key">健康情况</span><span class="ac-val">${escapeHTML(card.health)}</span></div>
        <div class="ac-row"><span class="ac-key">性格观察</span><span class="ac-val">${escapeHTML(card.personality)}</span></div>
        <div class="ac-row"><span class="ac-key">领养条件</span><span class="ac-val">${escapeHTML(card.conditions.join('；'))}</span></div>
        <div class="ac-row"><span class="ac-key">回访约定</span><span class="ac-val">${escapeHTML(card.followup)}</span></div>
      </div>
      ${certSectionHTML(card)}
      <div class="safety-note">
        ${icon('shield')}
        <div><b>爱心领养不收取任何费用。</b>如有人以运费、押金、疫苗费等名义要求转账，请立即停止沟通并举报。<button class="safety-link" type="button" data-detail-action="rules">查看领养规则</button></div>
      </div>
      <div class="hashtags">
        ${card.tags.map((tag) => `<span>${escapeHTML(tag)}</span>`).join('')}
      </div>
    `;

    refreshDetailBar();
  }

  function simDurationSeconds(label) {
    const parts = String(label || '00:18').split(':').map(Number);
    if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      return Math.max(4, parts[0] * 60 + parts[1]);
    }
    return 18;
  }

  function refreshDetailBar() {
    if (!currentCardId) return;
    const card = getCard(currentCardId);
    if (!card) return;
    if (isMineCard(card)) {
      const recCount = receivedApplications(card.id).length;
      detailBar.innerHTML = `
        <button class="detail-action ${isLiked(card.id) ? 'liked' : ''}" type="button" data-detail-action="like">
          ${icon('heart', isLiked(card.id) ? 'fill' : '')}<span>${likeCount(card)}</span>
        </button>
        <button class="detail-action ${isFaved(card.id) ? 'faved' : ''}" type="button" data-detail-action="fav">
          ${icon('star', isFaved(card.id) ? 'fill' : '')}<span>${favCount(card)}</span>
        </button>
        <button class="detail-action" type="button" data-detail-action="comment">${icon('comment')}<span>${commentCount(card)}</span></button>
        ${
          recCount
            ? `<button class="detail-cta" type="button" data-detail-action="inbox">${icon('users')}<span>收到的申请 ${recCount}</span></button>`
            : `<button class="detail-cta applied" type="button" data-detail-action="mine">${icon('edit')}<span>我的发布</span></button>`
        }
      `;
      return;
    }

    const app = applicationFor(card.id);
    let ctaCls = '';
    let ctaIcon = icon('heart');
    let ctaLabel = '申请领养';
    if (app) {
      const passed = !!(app.screening && app.screening.passed);
      if (!passed) {
        ctaCls = 'applied blocked';
        ctaIcon = icon('edit');
        ctaLabel = '初筛未通过 · 改资料';
      } else {
        ctaCls = 'applied';
        const met =
          app.meetupAccepted ||
          (Array.isArray(app.chat) && app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted'));
        ctaIcon = icon('comment');
        ctaLabel = met ? '已约见面 · 私聊' : '私聊送养方';
      }
    }
    detailBar.innerHTML = `
      <button class="detail-action ${isLiked(card.id) ? 'liked' : ''}" type="button" data-detail-action="like" aria-label="点赞">
        ${icon('heart', isLiked(card.id) ? 'fill' : '')}<span>${likeCount(card)}</span>
      </button>
      <button class="detail-action ${isFaved(card.id) ? 'faved' : ''}" type="button" data-detail-action="fav" aria-label="收藏">
        ${icon('star', isFaved(card.id) ? 'fill' : '')}<span>${favCount(card)}</span>
      </button>
      <button class="detail-action" type="button" data-detail-action="comment" aria-label="评论">
        ${icon('comment')}<span>${commentCount(card)}</span>
      </button>
      <button class="detail-cta ${ctaCls}" type="button" data-detail-action="apply">
        ${ctaIcon}<span>${ctaLabel}</span>
      </button>
    `;
  }

  function setupSimVideo() {
    const progressSpan = videoProgress.querySelector('span');
    if (progressSpan) {
      progressSpan.addEventListener('animationend', () => {
        const item = mediaTrack.querySelector('.sim-video');
        if (!item || detailMedia.dataset.mode !== 'sim-video') return;
        item.classList.remove('playing');
        videoProgress.classList.remove('show', 'paused');
        videoPlayBig.hidden = false;
      });
    }
  }

  function toggleSimVideo() {
    if (detailMedia.dataset.mode !== 'sim-video') return;
    const item = mediaTrack.querySelector('.sim-video');
    if (!item) return;
    const isPlaying = item.classList.contains('playing');

    if (isPlaying) {
      item.classList.remove('playing');
      videoProgress.classList.add('paused');
      videoPlayBig.hidden = false;
      return;
    }

    // 开始或继续播放
    const hasStarted = videoProgress.classList.contains('show');
    item.classList.add('playing');
    videoPlayBig.hidden = true;
    if (!hasStarted) {
      const bar = videoProgress.querySelector('span');
      if (bar) {
        bar.style.animation = 'none';
        void bar.offsetWidth;
        bar.style.animation = '';
      }
      videoProgress.classList.add('show');
      videoProgress.classList.remove('paused');
    } else {
      videoProgress.classList.remove('paused');
    }
  }

  function toggleFollow(cardId) {
    const card = getCard(cardId);
    if (!card) return;
    const active = !state.follows[cardId];
    if (active) state.follows[cardId] = true;
    else delete state.follows[cardId];
    saveState();
    const btn = $('.follow-btn', detailBody);
    if (btn) {
      btn.classList.toggle('following', active);
      btn.textContent = active ? '已关注' : '+ 关注';
    }
    showToast(active ? `已关注「${card.publisher}」` : '已取消关注');
  }

  /* ------------------------------------------------------------
     底部弹层基础
     ------------------------------------------------------------ */

  function sheetTop(titleHTML) {
    return `
      <div class="sheet-top">
        <div class="sheet-grabber"></div>
        <div class="sheet-header">
          <div class="sheet-title">${titleHTML}</div>
          <button class="sheet-close" type="button" data-sheet-close aria-label="关闭">${icon('close')}</button>
        </div>
      </div>
    `;
  }

  function openSheet(type, classes, html, meta = {}) {
    sheetType = type;
    sheetMeta = meta;
    sheet.className = `sheet ${classes || ''}`.trim();
    sheet.innerHTML = html;
    sheetLayer.classList.add('open');
    sheetLayer.setAttribute('aria-hidden', 'false');
  }

  function setSheetHtml(html) {
    sheet.innerHTML = html;
  }

  function closeSheet() {
    if (!sheetLayer.classList.contains('open')) return;
    // 从“添加住家环境照片”的选图弹层返回时，恢复申请表单（保留已填内容）
    if (sheetType === 'pick' && pickKind === 'applyHome' && currentApply) {
      const restore = pickReturnScroll;
      sheetType = null;
      pickKind = null;
      pickSelected = new Set();
      pickItems = [];
      openSheet('apply', applySheetClass(), applySheetHTML());
      requestAnimationFrame(() => {
        const inner = $('.sheet-inner', sheet);
        if (inner) inner.scrollTop = restore || 0;
      });
      return;
    }
    sheetLayer.classList.remove('open');
    sheetLayer.setAttribute('aria-hidden', 'true');
    sheetType = null;
    sheetMeta = {};
    currentApply = null;
    pickKind = null;
    pickSelected = new Set();
    pickItems = [];
  }

  /* ------------------------------------------------------------
     选图弹层：点按钮 → 直接列出待发送的照片 → 右上角打勾 → 确认发送
     ------------------------------------------------------------ */

  function pickDateLabel() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function getPickConfig(kind) {
    if (kind === 'chat') {
      return {
        title: '发送照片',
        sub: '仅双方可见',
        tip: '点右上角打勾选照片，可多选；确认后直接发到聊天里，照片只有你和对方能看到。',
        confirm: '确认发送',
        unit: '张',
        uploadable: true,
        uploadLabel: '从手机相册上传',
        items: HOME_PHOTOS.map((p) => ({ src: p.src, label: p.label })),
      };
    }

    if (kind === 'applyHome') {
      const existing = currentApply && currentApply.data ? currentApply.data.homePhotos || [] : [];
      const room = Math.max(0, 3 - existing.length);
      return {
        title: '添加住家环境照片',
        sub: '选填 · 最多 3 张',
        tip: `点右上角打勾选照片，可多选（还能再选 ${room} 张）；仅送养方可看，也可从手机相册上传。`,
        confirm: '确认添加',
        unit: '张',
        uploadable: true,
        uploadLabel: '从手机相册上传',
        items: HOME_PHOTOS.map((p) => {
          const done = existing.includes(p.src);
          return { src: p.src, label: p.label, done, doneLabel: done ? '已添加' : '' };
        }),
      };
    }

    if (kind === 'pubMedia') {
      return {
        title: '选择示例素材',
        sub: '图片 / 视频',
        tip: '点右上角打勾选素材，可多选；确认后添加到发布页，也可从手机相册上传图片。',
        confirm: '确认添加',
        unit: '项',
        uploadable: true,
        uploadLabel: '从手机相册上传图片',
        items: Object.keys(SAMPLE_MEDIA).map((key) => {
          const sample = SAMPLE_MEDIA[key];
          const done = publishMedia.some((m) => m.sampleKey === key);
          return {
            src: sample.src,
            label: SAMPLE_PICK_LABELS[key] || sample.label,
            media: { ...sample },
            done,
            doneLabel: done ? '已添加' : '',
          };
        }),
      };
    }

    if (kind === 'pubCert') {
      const petName = pubPetName.value.trim() || '待领养宠物';
      const breed = { cat: '猫咪', dog: '狗狗', other: '其他' }[publishSeg.species] || '猫咪';
      const dateLabel = pickDateLabel();
      const no = `NO.DEMO-${Date.now().toString().slice(-6)}`;
      return {
        title: '选择示例证明',
        sub: '平台审核',
        tip: '点右上角打勾选证明，可多选；确认后添加到发布页，提交后由平台审核合法性与有效期。',
        confirm: '确认添加',
        unit: '张',
        uploadable: true,
        uploadLabel: '从手机相册上传证明照片',
        items: visibleCertSlots().map((slot) => {
          const src = certSvgDataURL({
            kind: slot.kind,
            petName,
            breed,
            line: certSampleLine(slot.kind),
            no,
            date: dateLabel,
            issuer: '示例证明 · 发布后由平台审核',
          });
          const cert = publishCerts[slot.kind];
          return {
            src,
            label: `${slot.kind} · ${slot.required ? '必填' : '选填'}`,
            certKind: slot.kind,
            done: !!cert,
            doneLabel: cert ? '已上传' : '',
          };
        }),
      };
    }

    return null;
  }

  function pickGridHTML() {
    return pickItems
      .map((item, index) => {
        const on = pickSelected.has(index);
        return `<button class="pick-tile ${on ? 'on' : ''} ${item.done ? 'locked' : ''} ${item.certKind ? 'cert' : ''}" type="button" data-pick-index="${index}" aria-pressed="${on}" ${item.done ? 'disabled' : ''}>
          <img src="${escapeHTML(item.src)}" alt="${escapeHTML(item.label)}">
          <span class="pick-check">${icon('check')}</span>
          ${item.done ? `<span class="pick-done">${escapeHTML(item.doneLabel || '已添加')}</span>` : ''}
          <span class="pick-label">${escapeHTML(item.label)}</span>
        </button>`;
      })
      .join('');
  }

  function refreshPickUI() {
    const grid = $('#pickGrid', sheet);
    if (grid) grid.innerHTML = pickGridHTML();
    const cfg = getPickConfig(pickKind);
    const count = pickSelected.size;
    const unit = cfg ? cfg.unit : '张';
    const countEl = $('#pickCount', sheet);
    const confirmBtn = $('#pickConfirmBtn', sheet);
    if (countEl) countEl.innerHTML = `已选 <b>${count}</b> ${unit}`;
    if (confirmBtn) {
      confirmBtn.disabled = count === 0;
      confirmBtn.textContent = `${cfg ? cfg.confirm : '确认'}${count > 0 ? ` (${count})` : ''}`;
    }
  }

  function openPickSheet(kind) {
    if (kind === 'applyHome' && sheetType === 'apply') {
      const inner = $('.sheet-inner', sheet);
      pickReturnScroll = inner ? inner.scrollTop : 0;
      // 先把已填写的资料存回状态，选完照片返回表单时不会丢
      if (currentApply && currentApply.step === 'form') {
        const nameEl = $('#applyName');
        const noteEl = $('#applyNote');
        if (nameEl) currentApply.data.name = nameEl.value;
        if (noteEl) currentApply.data.note = noteEl.value;
        currentApply.data.profile = { ...currentApply.data.profile, ...collectProfileFromForm() };
      }
    }
    const cfg = getPickConfig(kind);
    if (!cfg) return;
    pickKind = kind;
    pickItems = cfg.items;
    pickSelected = new Set();
    openSheet(
      'pick',
      'pick-sheet',
      sheetTop(`${escapeHTML(cfg.title)} <small>${escapeHTML(cfg.sub || '')}</small>`) +
        `<div class="sheet-inner">
          <div class="pick-tip">${icon('shield')}<span>${escapeHTML(cfg.tip)}</span></div>
          <div class="pick-grid" id="pickGrid">${pickGridHTML()}</div>
          ${
            cfg.uploadable
              ? `<button class="pick-upload" id="pickUploadBtn" type="button">${icon('image')} ${escapeHTML(cfg.uploadLabel || '从手机相册上传')}</button>`
              : ''
          }
        </div>
        <div class="pick-foot">
          <span class="pick-count" id="pickCount">已选 <b>0</b> ${escapeHTML(cfg.unit || '张')}</span>
          <button class="primary-btn pick-confirm" id="pickConfirmBtn" type="button" disabled>${escapeHTML(cfg.confirm)}</button>
        </div>`
    );
  }

  function confirmPick() {
    const chosen = pickItems.filter((_, index) => pickSelected.has(index));
    if (!chosen.length) return;
    const kind = pickKind;

    if (kind === 'chat') {
      const srcs = chosen.map((item) => item.src);
      closeSheet();
      sendChatImages(srcs, true);
      return;
    }

    if (kind === 'applyHome') {
      if (!currentApply) return;
      const photos = currentApply.data.homePhotos;
      let added = 0;
      chosen.forEach((item) => {
        if (photos.length >= 3 || photos.includes(item.src)) return;
        photos.push(item.src);
        added += 1;
      });
      closeSheet(); // 关闭后会自动回到申请表单
      if (added > 0) showToast(`已添加 ${added} 张照片，仅送养方可见`);
      else showToast('最多添加 3 张住家环境照片');
      return;
    }

    if (kind === 'pubMedia') {
      closeSheet();
      let added = 0;
      chosen.forEach((item) => {
        if (!item.media) return;
        if (publishMedia.some((m) => m.sampleKey === item.media.sampleKey)) return;
        if (addPublishMedia({ ...item.media })) added += 1;
      });
      if (added > 0) showToast(`已添加 ${added} 个示例素材`);
      else showToast('这些素材已经添加过了');
      return;
    }

    if (kind === 'pubCert') {
      closeSheet();
      let added = 0;
      chosen.forEach((item) => {
        if (!item.certKind || publishCerts[item.certKind]) return;
        publishCerts[item.certKind] = { kind: item.certKind, sample: true, src: item.src };
        added += 1;
      });
      renderCertGrid();
      if (added > 0) clearSectionError('certs');
      updatePublishChecks();
      showToast(added > 0 ? `已添加 ${added} 张证明，发布后由平台审核` : '这些证明已经添加过了');
      return;
    }
  }

  /* ------------------------------------------------------------
     规则 / 分享
     ------------------------------------------------------------ */

  function openRulesSheet(focus = 'all') {
    const items = [
      {
        title: '只做无偿领养，不碰交易',
        text: '禁止出售、购买、押金、运费、分期、宠物贷以及任何站外交易导流。检测到交易类表述的内容无法发布，已发布内容经举报核实后会下架。',
      },
      {
        title: '媒体 + 话题 + 硬性条件 + 健康证明，是入场券',
        text: '每条领养信息必须关联至少 1 张图片或 1 段视频、带至少 1 个领养相关话题、至少 1 项硬性条件，并上传疫苗 / 绝育等健康证明，才有资格进入「爱心领养」；缺任意一项都无法发布。',
      },
      {
        title: 'AI 先初筛：不符合硬性条件直接拦截',
        text: '送养方发布时勾选的硬性条件（如必须已封窗、不接受合租、需有养宠经验）就是 AI 初筛依据。领养人提交资料后，AI 逐项比对：任意一项不符会被直接拦截、不转交；全部符合才会转交送养方。AI 只做条件匹配，不评价人。',
      },
      {
        title: '通过后人工私聊，约见与照片都在站内',
        text: '通过初筛后，双方在站内私聊约定见面时间与地点；送养方可以请领养人补充住家环境照片，照片只有双方可见，不会公开展示。聊天会拦截手机号、微信号、二维码与转账类信息。',
      },
      {
        title: '健康证明由平台审核',
        text: '疫苗证明、绝育证明等由送养方上传，平台审核出具机构、编号与有效期，通过后才会展示「平台已核验」；审核完成前只显示「审核中」。',
      },
      {
        title: '默认按近 7 天热度排序',
        text: '热度由浏览量、点赞、收藏、评论与领养咨询综合计算，每 2 小时更新一次。热度只决定展示顺序，不代表动物的价值，也不设置任何付费推广位。',
      },
      {
        title: '安心领养卡 & 领养后回访',
        text: '健康、性格、领养条件与回访约定由发布者确认；AI 只辅助整理文案，不代替事实。不公开手机号、门牌号等隐私；领养后第 7、30、90 天会有低打扰回访，如遇困难请先联系送养方，不遗弃、不转卖。',
      },
    ];
    const focusNote =
      focus === 'heat'
        ? `<div class="rule-focus">${icon('info')} 热度每天 0:00 与 12:00 重新计算，排序会随之变化。</div>`
        : '';

    openSheet(
      'rules',
      '',
      sheetTop('爱心领养规则') +
        `<div class="sheet-inner">
          ${focusNote}
          <div class="rules-list">
            ${items
              .map(
                (item, index) =>
                  `<div class="rule-card"><span class="rule-no">${index + 1}</span><div><b>${item.title}</b><p>${item.text}</p></div></div>`
              )
              .join('')}
          </div>
        </div>`
    );
  }

  function openShareSheet(cardId) {
    const card = cardId ? getCard(cardId) : null;
    const title = card ? `分享「${card.name}」的领养卡` : '分享「爱心领养」';
    const copyText = card
      ? `我在抖音「爱心领养」看到 ${card.name}：${card.title}。免费领养，不买卖。来「爱心领养」看看它吧～`
      : '我在抖音「同城」发现一个只做无偿领养的板块「爱心领养」，每条都有安心领养卡。一起让领养代替购买～';
    const preview = card
      ? `<div class="share-preview">
          <img src="${escapeHTML(card.media[0].src)}" alt="${escapeHTML(card.name)}">
          <div><b>${escapeHTML(card.title)}</b><span>${escapeHTML(card.breed)} · ${escapeHTML(card.district)} · 免费领养</span></div>
        </div>`
      : `<div class="share-preview no-img">
          <span class="share-preview-logo">${icon('paw', 'fill')}</span>
          <div><b>爱心领养 · 让领养代替购买</b><span>图文 / 视频 + 领养话题，按热度看见它们</span></div>
        </div>`;

    openSheet(
      'share',
      '',
      sheetTop(title) +
        `<div class="sheet-inner">
          ${preview}
          <div class="share-grid">
            <button class="share-opt" type="button" data-share="wechat"><span class="share-ico">${icon('comment')}</span><span>微信好友</span></button>
            <button class="share-opt" type="button" data-share="moments"><span class="share-ico">${icon('users')}</span><span>朋友圈</span></button>
            <button class="share-opt" type="button" data-share="copy"><span class="share-ico">${icon('edit')}</span><span>复制文案</span></button>
            <button class="share-opt" type="button" data-share="poster"><span class="share-ico">${icon('image')}</span><span>生成海报</span></button>
          </div>
          <div class="share-copy">${icon('info')}<span>${escapeHTML(copyText)}</span></div>
        </div>`,
      { cardId: cardId || null, copyText }
    );
  }

  function copyText(text) {
    let ok = false;
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ok = document.execCommand('copy');
      ta.remove();
    } catch (err) {
      ok = false;
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    return ok;
  }

  /* ------------------------------------------------------------
     评论
     ------------------------------------------------------------ */

  function getSeedComments(card) {
    const speciesWord = card.species === 'dog' ? '狗狗' : '猫咪';
    return [
      {
        name: '橘子汽水',
        char: '橘',
        tone: 0,
        text: `${card.name}好可爱，希望早日遇到对的人。`,
        time: '2小时前',
        likes: 24,
      },
      {
        name: '西安领养小助手',
        char: '领',
        tone: 1,
        text: '转发给正在考虑领养的朋友，记得先读领养卡，再申请见面哦。',
        time: '1小时前',
        likes: 11,
      },
      {
        name: card.special ? '有经验的铲屎官' : card.species === 'dog' ? '每天遛弯的人' : '猫毛过敏也要吸',
        char: card.special ? '经' : card.species === 'dog' ? '遛' : '吸',
        tone: 2,
        text: card.special
          ? `想了解一下${card.name}日常照护要特别注意什么？我家有耐心，也有${speciesWord}的照顾经验。`
          : `想了解一下${card.name}和其他小动物相处得怎么样？`,
        time: '3小时前',
        likes: 8,
      },
    ];
  }

  function allComments(card) {
    return [...getSeedComments(card), ...(state.userComments[card.id] || [])];
  }

  function commentsListHTML(card) {
    const list = allComments(card);
    return list
      .map(
        (comment) => `
        <div class="comment-item">
          <span class="comment-ava av-tone-${comment.tone ?? 0}">${escapeHTML(comment.char || '友')}</span>
          <div class="comment-main">
            <div class="comment-name">${escapeHTML(comment.name)}</div>
            <div class="comment-text">${escapeHTML(comment.text)}</div>
            <div class="comment-meta">
              <span>${escapeHTML(comment.time || '刚刚')}</span>
              <span class="comment-like">${icon('heart')} ${Number(comment.likes || 0)}</span>
            </div>
          </div>
        </div>`
      )
      .join('');
  }

  function openCommentsSheet(cardId) {
    const card = getCard(cardId);
    if (!card) return;
    openSheet(
      'comments',
      'tall fixed-foot',
      sheetTop(`评论 <small>${commentCount(card)} 条</small>`) +
        `<div class="comments-inner" id="commentsInner">${commentsListHTML(card)}</div>
         <div class="comment-input-bar">
           <input id="commentInput" type="text" maxlength="80" placeholder="说点友善的话，或问问它的近况…" autocomplete="off">
           <button class="comment-send" id="commentSendBtn" type="button" aria-label="发送评论">${icon('send')}</button>
         </div>`,
      { cardId }
    );
    const inner = $('#commentsInner');
    if (inner) inner.scrollTop = inner.scrollHeight;
  }

  function submitComment() {
    if (sheetType !== 'comments') return;
    const input = $('#commentInput');
    if (!input) return;
    const text = input.value.trim();
    if (!text) {
      showToast('写点什么再发送吧');
      return;
    }
    const cardId = sheetMeta.cardId;
    const card = getCard(cardId);
    if (!card) return;
    if (!state.userComments[cardId]) state.userComments[cardId] = [];
    state.userComments[cardId].push({
      name: '我',
      char: '我',
      tone: 3,
      text,
      time: '刚刚',
      likes: 0,
    });
    saveState();
    input.value = '';

    const inner = $('#commentsInner');
    if (inner) {
      inner.innerHTML = commentsListHTML(card);
      inner.scrollTop = inner.scrollHeight;
    }
    const small = $('.sheet-title small', sheet);
    if (small) small.textContent = `${commentCount(card)} 条`;

    refreshCardUI(cardId);
    showToast('评论已发布');
  }

  /* ------------------------------------------------------------
     筛选
     ------------------------------------------------------------ */

  function filterSheetHTML() {
    const count = getFilteredCards(category, draftFilters).length;
    return (
      sheetTop('筛选') +
      `<div class="sheet-inner">
        ${FILTER_DEFS.map(
          (def) => `
          <div class="filter-section">
            <h4>${def.label}</h4>
            <div class="filter-options">
              ${def.options
                .map(
                  ([value, label]) =>
                    `<button class="f-opt ${draftFilters[def.key] === value ? 'on' : ''}" type="button" data-fkey="${def.key}" data-fval="${escapeHTML(value)}">${escapeHTML(label)}</button>`
                )
                .join('')}
            </div>
          </div>`
        ).join('')}
        <div class="filter-foot">
          <button class="btn-ghost" id="filterResetBtn" type="button">重置</button>
          <button class="primary-btn" id="filterApplyBtn" type="button">查看 ${count} 条结果</button>
        </div>
      </div>`
    );
  }

  function openFilterSheet() {
    draftFilters = { ...filters };
    openSheet('filter', '', filterSheetHTML());
  }

  function applyFilters() {
    filters = { ...draftFilters };
    closeSheet();
    renderFeed();
    scrollToListStart();
    const n = getFilteredCards().length;
    showToast(n ? `已筛选出 ${n} 条领养信息` : '这个条件下暂时没有结果，换个条件看看吧');
  }

  function resetAllFilters() {
    filters = { district: 'all', age: 'all', sex: 'all', neutered: 'all', media: 'all' };
    category = 'all';
    renderFeed();
    scrollToListStart();
    showToast('已清空筛选');
  }

  /* ------------------------------------------------------------
     我的（收藏 / 申请 / 发布）
     ------------------------------------------------------------ */

  function openProfile(tab = 'favs') {
    if (tab === 'received') {
      unreadReceived.clear();
      updateSyncBanner();
    }
    openSheet('profile', 'tall fixed-foot', sheetTop('我的领养') + `<div class="sheet-inner" id="profileInner"></div>`, { tab });
    renderProfileInner();
  }

  function profileThumbHTML(media, alt) {
    if (media && media.type === 'video') {
      return `<video src="${escapeHTML(media.src)}#t=0.1" muted playsinline preload="metadata"></video>`;
    }
    return `<img src="${escapeHTML(media ? media.src : 'assets/hero.jpg')}" alt="${escapeHTML(alt)}">`;
  }

  function renderProfileInner() {
    const inner = $('#profileInner');
    if (!inner) return;
    const tab = sheetMeta.tab || 'favs';
    const favCards = allCards().filter((card) => isFaved(card.id));
    const apps = [...myApplications()].reverse();
    const received = [...receivedApplications()].sort(
      (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
    );
    const mine = [...userPosts].filter((card) => isMineCard(card)).reverse();

    let content = '';

    if (tab === 'favs') {
      content = favCards.length
        ? favCards
            .map(
              (card) => `
              <div class="profile-row" data-open-card="${escapeHTML(card.id)}" role="button" tabindex="0">
                ${profileThumbHTML(card.media[0], card.name)}
                <div class="prow-main">
                  <div class="prow-title">${escapeHTML(card.title)}</div>
                  <div class="prow-sub">${escapeHTML(card.breed)} · ${escapeHTML(card.district)} · 热度 ${formatNum(heatScore(card))}</div>
                </div>
                <span class="prow-arrow">${icon('chev-right')}</span>
              </div>`
            )
            .join('')
        : `<div class="profile-empty">${icon('star')}还没有收藏的毛孩子。<br>遇到心动的，点一下卡片上的星星，就能在这里找到它。</div>`;
    } else if (tab === 'applications') {
      content = apps.length
        ? apps
            .map((app) => {
              const card = getCard(app.cardId);
              const passed = !!(app.screening && app.screening.passed);
              const met =
                passed &&
                (app.meetupAccepted ||
                  (Array.isArray(app.chat) &&
                    app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted')));
              const statusText = !passed
                ? 'AI 初筛未通过 · 点击修改资料'
                : met
                ? '已约定见面 · 点击进入私聊'
                : '已通过初筛 · 点击进入私聊';
              const subBits = app.profile
                ? [app.profile.housing, app.profile.exp]
                : [app.housing, app.exp];
              const subText = subBits.filter(Boolean).join(' · ');
              return `
                <div class="profile-row" data-open-apply="${escapeHTML(app.id)}" role="button" tabindex="0">
                  ${profileThumbHTML(card ? card.media[0] : null, app.petName)}
                  <div class="prow-main">
                    <div class="prow-title">${escapeHTML(app.petName)} · 申请人 ${escapeHTML(app.name || '我')}</div>
                    <div class="prow-sub">${escapeHTML(app.timeLabel || '刚刚')}提交${subText ? ` · ${escapeHTML(subText)}` : ''}</div>
                    <span class="apply-status ${passed ? 'ok' : 'fail'}">${icon(passed ? (met ? 'check' : 'comment') : 'info')} ${statusText}</span>
                  </div>
                  <span class="prow-arrow">${icon('chev-right')}</span>
                </div>`;
            })
            .join('')
        : `<div class="profile-empty">${icon('send')}还没有提交过领养申请。<br>先读懂一只毛孩子，再决定要不要带它回家。</div>`;
    } else if (tab === 'received') {
      content = received.length
        ? received
            .map((app) => {
              const card = getCard(app.cardId);
              const subBits = app.profile ? [app.profile.housing, app.profile.window] : [];
              return `
                <div class="profile-row" data-open-received="${escapeHTML(app.id)}" role="button" tabindex="0">
                  ${profileThumbHTML(card ? card.media[0] : null, app.petName)}
                  <div class="prow-main">
                    <div class="prow-title">${escapeHTML(app.name || '申请人')} · 申请领养 ${escapeHTML(app.petName || (card ? card.name : ''))}</div>
                    <div class="prow-sub">${escapeHTML(app.timeLabel || '刚刚')}提交${subBits.filter(Boolean).length ? ` · ${escapeHTML(subBits.filter(Boolean).join(' · '))}` : ''}</div>
                    <span class="apply-status ok">${icon('check')} AI 初筛已通过 · 点击查看资料</span>
                  </div>
                  <span class="prow-arrow">${icon('chev-right')}</span>
                </div>`;
            })
            .join('')
        : `<div class="profile-empty">${icon('users')}还没有收到领养申请。<br>不符合硬性条件的申请会被 AI 直接拦截，不会转交给你；符合的会出现在这里。</div>`;
    } else {
      content = mine.length
        ? mine
            .map(
              (card) => `
              <div class="profile-row" data-open-card="${escapeHTML(card.id)}" role="button" tabindex="0">
                ${profileThumbHTML(card.media[0], card.name)}
                <div class="prow-main">
                  <div class="prow-title">${escapeHTML(card.title)}</div>
                  <div class="prow-sub">${escapeHTML(card.timeLabel || '刚刚')} · 热度 ${formatNum(heatScore(card))} · 已进入爱心领养</div>
                </div>
                <span class="prow-arrow">${icon('chev-right')}</span>
              </div>`
            )
            .join('')
        : `<div class="profile-empty">${icon('edit')}还没有发布过领养信息。<br>点右下角「发布领养信息」，带图文或视频和领养话题，让它被看见。</div>`;
    }

    inner.innerHTML = `
      <div class="profile-tabs">
        <button class="profile-tab ${tab === 'favs' ? 'active' : ''}" type="button" data-profile-tab="favs">收藏 ${favCards.length}</button>
        <button class="profile-tab ${tab === 'applications' ? 'active' : ''}" type="button" data-profile-tab="applications">申请 ${apps.length}</button>
        <button class="profile-tab ${tab === 'received' ? 'active' : ''}" type="button" data-profile-tab="received">收到 ${received.length}</button>
        <button class="profile-tab ${tab === 'mine' ? 'active' : ''}" type="button" data-profile-tab="mine">发布 ${mine.length}</button>
      </div>
      <div class="profile-list">${content}</div>
    `;
  }

  /* ------------------------------------------------------------
     送养方：查看收到的领养申请（仅展示通过 AI 初筛的）
     ------------------------------------------------------------ */

  function receivedProfileRowsHTML(app) {
    const profile = app.profile || {};
    return Object.keys(PROFILE_FIELDS)
      .map((key) => {
        const def = PROFILE_FIELDS[key];
        const value = profile[key] || DEFAULT_PROFILE[key] || '—';
        return `<div class="rp-row"><span>${escapeHTML(def.label)}</span><b>${escapeHTML(value)}</b></div>`;
      })
      .join('');
  }

  function buildReceivedSheetHTML(app) {
    const card = getCard(app.cardId);
    if (!card) return '';
    unreadReceived.delete(app.id);
    const screening = app.screening || { results: [], failed: [] };
    const photos = Array.isArray(app.homePhotos) ? app.homePhotos : [];
    const met =
      app.meetupAccepted ||
      (Array.isArray(app.chat) && app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted'));
    return (
      sheetTop(`收到的领养申请`) +
      `<div class="sheet-inner">
        <div class="recv-head">
          <span class="recv-ava av-tone-1">${escapeHTML((app.name || '申').slice(0, 1))}</span>
          <div class="recv-who">
            <b>${escapeHTML(app.name || '申请人')}</b>
            <span>申请领养「${escapeHTML(card.name)}」 · ${escapeHTML(app.timeLabel || '刚刚')}提交</span>
          </div>
          <span class="recv-badge">${icon('check')} 已通过 AI 初筛</span>
        </div>
        <div class="screen-block recv-block">
          <div class="screen-block-title">
            <span>AI 初筛 · 硬性条件比对</span>
            <span class="sb-count ok">全部 ${screening.results.length} 项符合</span>
          </div>
          <div class="screen-list">${screeningListHTML(screening)}</div>
        </div>
        <div class="recv-block">
          <h4>申请人资料</h4>
          <div class="rp-list">${receivedProfileRowsHTML(app)}</div>
        </div>
        ${
          photos.length
            ? `<div class="recv-block">
                <h4>住家环境照片 <small>仅你和申请人可见</small></h4>
                <div class="recv-photos">${photos
                  .map((p, i) => `<img src="${escapeHTML(p)}" alt="住家环境照片 ${i + 1}">`)
                  .join('')}</div>
              </div>`
            : ''
        }
        ${app.note ? `<div class="recv-block"><h4>想对你说</h4><p class="recv-note">${escapeHTML(app.note)}</p></div>` : ''}
        <div class="success-actions">
          <button class="primary-btn apply-submit-btn" id="receivedEnterChat" type="button">${icon('comment')} ${
        met ? '进入私聊（已约定见面）' : '进入私聊，沟通约见'
      }</button>
        </div>
        <p class="ready-note" style="margin:10px 0 0;text-align:center;">${icon('lock')} 这份申请已通过 AI 初筛并转交给你；未通过硬性条件的申请会被直接拦截，不会转交。资料与照片仅你可见。</p>
      </div>`
    );
  }

  function renderReceivedSheet(app) {
    if (!app) return;
    sheet.className = 'sheet apply-sheet';
    sheet.innerHTML = buildReceivedSheetHTML(app);
  }

  function openReceivedSheet(appId) {
    const app = findApplication(appId);
    if (!app) return;
    unreadReceived.delete(appId);
    updateSyncBanner();
    openSheet('received', 'apply-sheet', buildReceivedSheetHTML(app), { appId });
  }

  /* ------------------------------------------------------------
     领养资料 · AI 初筛 · 私聊
     ------------------------------------------------------------ */

  function findApplication(appId) {
    return state.applications.find((app) => app.id === appId) || null;
  }

  function screenApplication(card, profile) {
    const ids = Array.isArray(card.hardConditions) ? card.hardConditions : [];
    const results = ids
      .map((id) => {
        const def = HARD_MAP[id];
        if (!def) return null;
        const value = profile[def.field] || '';
        return {
          id,
          label: def.label,
          field: def.field,
          value,
          pass: def.pass.includes(value),
        };
      })
      .filter(Boolean);
    const failed = results.filter((item) => !item.pass);
    return { passed: failed.length === 0, results, failed };
  }

  function applySheetClass() {
    if (!currentApply) return '';
    if (currentApply.step === 'form') return 'apply-sheet';
    if (currentApply.step === 'blocked') return 'tall';
    return '';
  }

  function openApplySheet(cardId) {
    const card = getCard(cardId);
    if (!card) return;
    const existing = applicationFor(cardId);
    let step = 'form';
    if (existing) step = existing.screening && existing.screening.passed ? 'progress' : 'blocked';
    currentApply = {
      cardId,
      step,
      existing,
      data: {
        name: existing ? existing.name || '' : '',
        profile: { ...DEFAULT_PROFILE, ...(existing && existing.profile ? existing.profile : {}) },
        note: existing ? existing.note || '' : '',
        homePhotos: existing && Array.isArray(existing.homePhotos) ? [...existing.homePhotos] : [],
      },
    };
    openSheet('apply', applySheetClass(), applySheetHTML());
    if (step === 'form') {
      requestAnimationFrame(() => {
        const inner = $('.sheet-inner', sheet);
        if (inner) inner.scrollTop = 0;
      });
    }
  }

  function renderApplyStep() {
    sheet.className = `sheet ${applySheetClass()}`.trim();
    setSheetHtml(applySheetHTML());
  }

  function selectFieldHTML(key, profile) {
    const def = PROFILE_FIELDS[key];
    if (!def) return '';
    return `<div class="pf-row">
      <label for="pf-${key}">${escapeHTML(def.label)}</label>
      <select id="pf-${key}" data-pf="${key}">
        ${def.options
          .map(
            (opt) =>
              `<option value="${escapeHTML(opt)}" ${profile[key] === opt ? 'selected' : ''}>${escapeHTML(opt)}</option>`
          )
          .join('')}
      </select>
    </div>`;
  }

  function applyPhotoGridHTML(photos) {
    const tiles = photos
      .map(
        (src, index) => `<div class="apf-tile filled">
          <img src="${escapeHTML(src)}" alt="住家环境照片 ${index + 1}">
          <button type="button" data-apply-photo-remove="${index}" aria-label="移除照片">${icon('close')}</button>
        </div>`
      )
      .join('');
    const add =
      photos.length < 3
        ? `<button class="apf-tile add" type="button" id="applyPhotoAdd">${icon('image')}<span>选择照片</span></button>`
        : '';
    return tiles + add;
  }

  function screeningListHTML(screening) {
    return screening.results
      .map(
        (r) => `<div class="screen-item ${r.pass ? 'pass' : 'fail'}">
          <span class="si-ico">${r.pass ? icon('check') : icon('close')}</span>
          <div class="si-main">
            <b>${escapeHTML(r.label)}</b>
            <span>填写：${escapeHTML(r.value)}</span>
          </div>
          <span class="si-tag">${r.pass ? '符合' : '不符'}</span>
        </div>`
      )
      .join('');
  }

  function applySheetHTML() {
    if (!currentApply) return '';
    const card = getCard(currentApply.cardId);
    if (!card) return '';

    if (currentApply.step === 'form') {
      const d = currentApply.data;
      const hard = (Array.isArray(card.hardConditions) ? card.hardConditions : [])
        .map((id) => HARD_MAP[id])
        .filter(Boolean);
      const aiNote = hard.length
        ? `<div class="apply-ai-note">
            <div class="aan-head">${icon('sparkle')}<b>AI 初筛说明</b><span>符合才会转交送养方</span></div>
            <p>送养方设置了 ${hard.length} 项硬性条件。提交后 AI 会先按你的资料比对：任意一项不符会被直接拦截、不转交；全部符合才会转交送养方，进入人工私聊。</p>
            <div class="aan-hard">${hard.map((x) => `<span class="ah-chip">${icon('shield')}${escapeHTML(x.label)}</span>`).join('')}</div>
          </div>`
        : `<div class="apply-ai-note">
            <div class="aan-head">${icon('sparkle')}<b>AI 初筛说明</b></div>
            <p>送养方暂未设置硬性条件，提交后资料会直接转交送养方，进入人工私聊。</p>
          </div>`;

      return (
        sheetTop('填写领养资料') +
        `<div class="sheet-inner">
          <div class="apply-pet">
            <img src="${escapeHTML(card.media[0].src)}" alt="${escapeHTML(card.name)}">
            <div><b>申请领养 ${escapeHTML(card.name)}</b><span>送给 ${escapeHTML(card.publisher)} · 资料只对送养方可见</span></div>
          </div>
          ${aiNote}
          <div class="pf-group">
            <div class="pf-group-title">基础信息</div>
            <div class="pf-row">
              <label for="applyName">怎么称呼你</label>
              <input id="applyName" type="text" maxlength="12" placeholder="例如：小陈" value="${escapeHTML(d.name || '')}" autocomplete="off">
            </div>
          </div>
          <div class="pf-group">
            <div class="pf-group-title">你现在的生活状态</div>
            ${selectFieldHTML('housing', d.profile)}
            ${selectFieldHTML('job', d.profile)}
            ${selectFieldHTML('family', d.profile)}
          </div>
          <div class="pf-group">
            <div class="pf-group-title">养宠条件</div>
            ${selectFieldHTML('exp', d.profile)}
            ${selectFieldHTML('resident', d.profile)}
            ${selectFieldHTML('window', d.profile)}
            ${selectFieldHTML('time', d.profile)}
          </div>
          <div class="pf-group">
            <div class="pf-group-title">家庭成员与回访</div>
            ${selectFieldHTML('elder', d.profile)}
            ${selectFieldHTML('child', d.profile)}
            ${selectFieldHTML('followup', d.profile)}
          </div>
          <div class="pf-group">
            <div class="pf-group-title">住家环境照片 <small>选填 · 最多 3 张</small></div>
            <p class="pf-hint">如果送养方需要了解你的居住环境，可以提前上传封窗、阳台或客厅照片。照片仅送养方可见，不会公开展示。</p>
            <div class="apply-photo-grid" id="applyPhotoGrid">${applyPhotoGridHTML(d.homePhotos)}</div>
            <input type="file" id="applyPhotoInput" accept="image/*" multiple hidden>
          </div>
          <div class="pf-group">
            <div class="pf-group-title">想对送养方说的话 <small>选填</small></div>
            <textarea class="pf-textarea" id="applyNote" maxlength="200" placeholder="简单说说你的照护计划，或你为什么适合它">${escapeHTML(d.note || '')}</textarea>
          </div>
          <div class="af-error" id="applyError"></div>
          <button class="primary-btn apply-submit-btn" id="applySubmitBtn" type="button" style="width:100%;">${icon('sparkle')} 提交 AI 初筛</button>
          <p class="ready-note" style="margin:9px 0 0;text-align:center;">${icon('lock')} 资料加密保存，仅送养方可见；不符合硬性条件会被 AI 直接拦截，不会转交。</p>
        </div>`
      );
    }

    if (currentApply.step === 'blocked') {
      const app = currentApply.existing;
      const screening = app && app.screening ? app.screening : { results: [], failed: [] };
      const failedCount = screening.failed.length;
      return (
        sheetTop('AI 初筛结果') +
        `<div class="sheet-inner">
          <div class="screen-wrap">
            <div class="screen-icon fail">${icon('shield')}</div>
            <h3>很遗憾，AI 初筛未通过</h3>
            <p>送养方设置了硬性条件，你的资料有 <b>${failedCount}</b> 项不符合，申请<strong>没有转交</strong>给送养方。修改后可以重新提交，不会重复打扰对方。</p>
          </div>
          <div class="screen-block">
            <div class="screen-block-title">
              <span>${escapeHTML(card.publisher)} 的硬性条件</span>
              <span class="sb-count fail">${screening.results.length - failedCount}/${screening.results.length} 项符合</span>
            </div>
            <div class="screen-list">${screeningListHTML(screening)}</div>
          </div>
          <div class="success-actions" style="padding-top:12px;">
            <button class="primary-btn" id="applyModifyBtn" type="button">返回修改资料</button>
            <button class="btn-secondary" id="applyKeepBrowsingBtn" type="button">继续看看其他毛孩子</button>
          </div>
          <p class="ready-note" style="margin:10px 0 0;text-align:center;">${icon('lock')} 你的资料与照片只用于本次领养沟通，不会公开展示，也不会转给第三方。</p>
        </div>`
      );
    }

    // progress：已通过 AI 初筛
    const app = currentApply.existing || {};
    const screening = app.screening || { results: [], failed: [] };
    const met =
      app.meetupAccepted ||
      (Array.isArray(app.chat) && app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted'));
    return (
      sheetTop('申请进度') +
      `<div class="sheet-inner">
        <div class="screen-wrap">
          <div class="screen-icon pass">${icon('check')}</div>
          <h3>已通过 AI 初筛</h3>
          <p>你的资料已转交给「${escapeHTML(card.publisher)}」。现在可以开始人工私聊，约定见面时间与地点；送养方也可以请你补充住家环境照片。</p>
        </div>
        ${
          screening.results.length
            ? `<div class="screen-block">
                <div class="screen-block-title">
                  <span>硬性条件比对</span>
                  <span class="sb-count ok">全部 ${screening.results.length} 项符合</span>
                </div>
                <div class="screen-list">${screeningListHTML(screening)}</div>
              </div>`
            : ''
        }
        <div class="success-meta" style="margin-top:10px;">
          <div><span>申请对象</span><b>${escapeHTML(card.name)} · ${escapeHTML(card.breed)}</b></div>
          <div><span>申请人</span><b>${escapeHTML(app.name || '我')}</b></div>
          <div><span>当前状态</span><b>${met ? '已约定见面' : '已通过初筛 · 待沟通'}</b></div>
          <div><span>提交时间</span><b>${escapeHTML(app.timeLabel || '刚刚')}</b></div>
        </div>
        <div class="success-actions">
          <button class="primary-btn" id="applyEnterChatBtn" type="button">${icon('comment')} 进入私聊</button>
          <button class="btn-secondary" id="applyViewAppsBtn" type="button">查看我的申请</button>
        </div>
        <p class="ready-note" style="margin:11px 0 0;text-align:center;">${icon('lock')} 聊天与照片受平台加密保护，仅你和送养方可见。领养不收费，如遇索要押金、运费请立即举报。</p>
      </div>`
    );
  }

  function collectProfileFromForm() {
    const profile = {};
    Object.keys(PROFILE_FIELDS).forEach((key) => {
      const el = $(`#pf-${key}`, sheet);
      profile[key] = el ? el.value : (currentApply && currentApply.data.profile[key]) || DEFAULT_PROFILE[key];
    });
    return profile;
  }

  function refreshApplyPhotoGrid() {
    const grid = $('#applyPhotoGrid', sheet);
    if (grid && currentApply) grid.innerHTML = applyPhotoGridHTML(currentApply.data.homePhotos);
  }

  function submitApplication() {
    if (!currentApply || currentApply.step !== 'form') return;
    const card = getCard(currentApply.cardId);
    if (!card) return;
    const errorEl = $('#applyError');
    const fail = (message, el) => {
      if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.add('show');
      }
      showToast(message);
      if (el) el.focus();
    };
    const nameInput = $('#applyName');
    const name = nameInput ? nameInput.value.trim() : '';
    if (!name) {
      fail('先告诉送养方怎么称呼你吧', nameInput);
      return;
    }
    const profile = collectProfileFromForm();
    const noteEl = $('#applyNote');
    const note = noteEl ? noteEl.value.trim() : '';
    const homePhotos = [...currentApply.data.homePhotos];
    const screening = screenApplication(card, profile);

    let app = currentApply.existing;
    if (!app) {
      app = {
        id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        cardId: card.id,
        petName: card.name,
        createdAt: Date.now(),
        timeLabel: '刚刚',
        chat: [],
        applicantId: APP_ID,
        ownerId: card.ownerId && card.ownerId !== APP_ID ? card.ownerId : null,
      };
      state.applications.push(app);
      currentApply.existing = app;
    }
    Object.assign(app, {
      name,
      profile,
      note,
      homePhotos,
      screening,
      status: screening.passed ? '已通过初筛 · 待沟通' : '初筛未通过',
      updatedAt: Date.now(),
    });
    if (!screening.passed) app.meetupAccepted = false;
    saveState();
    currentApply.data = { name, profile, note, homePhotos };
    refreshCardUI(card.id);
    syncDockBadge();

    if (screening.passed) {
      ensureChatStarted(app, card);
      currentApply.step = 'progress';
      renderApplyStep();
      showToast('AI 初筛通过，资料已转交送养方');
    } else {
      currentApply.step = 'blocked';
      renderApplyStep();
      showToast(`AI 初筛未通过：${screening.failed.length} 项不符合硬性条件`);
    }
  }

  /* ------------------------------------------------------------
     与送养方私聊（人工沟通 + 平台隐私保护）
     ------------------------------------------------------------ */

  const CHAT_RISK_RE = /(加微信|加v|加V|微信|vx|VX|手机号|电话|转账|红包|银行卡|验证码|押金|运费|二维码)/;

  function ensureChatStarted(app, card) {
    if (Array.isArray(app.chat) && app.chat.length) return;
    const cat = card.species === 'cat';
    app.chat = [
      { from: 'system', tone: 'ok', text: '已通过 AI 初筛，资料已转交送养方' },
      { from: 'owner', type: 'text', text: `你好，我是${card.name}的送养人。看到你的资料了，谢谢你愿意了解它。` },
      {
        from: 'owner',
        type: 'text',
        text: cat
          ? '如果方便的话，可以先发一张家里封窗和它将来活动区域的照片吗？我们也可以约个时间在附近见一面。'
          : '如果方便的话，可以先发一张家里的环境照片吗（比如阳台或它将来活动的区域）？我们也可以约个时间在附近见一面。',
      },
    ];
    app.status = '已通过初筛 · 待沟通';
    app.updatedAt = Date.now();
    saveState();
  }

  function openChat(appId) {
    const app = findApplication(appId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    closeSheet();
    moduleOpen = true;
    currentChatAppId = appId;
    chatOpen = true;
    toast.classList.remove('show');
    ensureChatStarted(app, card);
    syncViews();
    renderChat();
    requestAnimationFrame(scrollChatBottom);
  }

  function closeChat() {
    chatOpen = false;
    currentChatAppId = null;
    syncViews();
    if (detailOpen && currentCardId) refreshDetailBar();
    if (moduleOpen) renderFeed();
  }

  function scrollChatBottom() {
    chatScroll.scrollTop = chatScroll.scrollHeight + 400;
  }

  function chatTimeNow() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }

  // 当前窗口在这段会话里的角色：applicant（领养人）/ owner（送养方）
  function chatRoleFor(app) {
    if (!app) return 'applicant';
    if (app.ownerId === APP_ID && app.applicantId !== APP_ID) return 'owner';
    return 'applicant';
  }

  // 跨越两个窗口 / 两台设备的真人会话（而不是单机模拟）
  function isLiveApp(app) {
    return !!(app && app.ownerId && app.applicantId && app.ownerId !== app.applicantId);
  }

  /* ------------------------------------------------------------
     领养回访：平台见证的回访约定卡片（客服卡片）
     领养人填写近况 → 送养方填写回访结果 → 好则系统确认「爱宠很适应」，不好则顺延 14 天二次回访
     ------------------------------------------------------------ */

  const FU_ADAPT_OPTIONS = ['很适应，已经黏人了', '基本适应，还有点谨慎', '还在适应，有点应激'];
  const FU_EAT_OPTIONS = ['正常', '一般', '需要留意'];
  const FU_HEALTH_OPTIONS = ['健康，没有异常', '有点小状况，已咨询医生'];

  let followupDraft = null;

  function fuThumbSrc(card) {
    const media = card && Array.isArray(card.media) ? card.media[0] : null;
    return media && media.src ? media.src : 'assets/card_xiaoju.jpg';
  }

  function followupDueLabel(round) {
    return round <= 1 ? '领养后第 7 天' : `第 ${7 + (round - 1) * 14} 天（顺延 14 天）`;
  }

  function followupRoundName(round) {
    return round <= 1 ? '第 1 次回访' : `第 ${round} 次回访`;
  }

  function makeFollowup(round) {
    return { round, dueLabel: followupDueLabel(round), status: 'proposed', adopter: null, result: null };
  }

  function latestFollowup(app) {
    const chat = Array.isArray(app && app.chat) ? app.chat : [];
    for (let i = chat.length - 1; i >= 0; i -= 1) {
      const m = chat[i];
      if (m && m.type === 'followup' && m.followup) return { msg: m, index: i };
    }
    return null;
  }

  function followupCardHTML(app, card, msg, index, isOwner) {
    const f = msg.followup || {};
    const round = f.round || 1;
    const status = f.status || 'proposed';
    const a = f.adopter || null;
    const r = f.result || null;
    const pillMap = { proposed: '待填写', filled: '待确认结果', done: '已确认回访', retry: '需二次回访' };
    const title = round <= 1 ? '领养回访约定' : '二次回访约定';
    const answers = a
      ? `<div class="fu-answers">
          <div class="fu-answers-head">领养人填写的近况</div>
          <div class="fu-answer"><span>状态</span><b>${escapeHTML(a.adapt)}</b></div>
          <div class="fu-answer"><span>饮食</span><b>${escapeHTML(a.eat)}</b></div>
          <div class="fu-answer"><span>健康</span><b>${escapeHTML(a.health)}</b></div>
          ${a.note ? `<div class="fu-answer"><span>留言</span><b>${escapeHTML(a.note)}</b></div>` : ''}
        </div>`
      : '';
    let result = '';
    if (r && r.level) {
      const good = r.level === 'good';
      result = `<div class="fu-result ${good ? 'good' : 'follow'}">
          <div class="fu-result-head">${icon(good ? 'check' : 'clock')}${good ? '回访结果：适应良好，回访通过' : '回访结果：需要继续跟进'}</div>
          ${r.note ? `<div class="fu-result-note">送养方备注：${escapeHTML(r.note)}</div>` : ''}
          <div class="fu-result-stamp">${good ? '已确认回访 · 爱宠很适应' : '已顺延 14 天 · 约定二次回访'}</div>
        </div>`;
    }
    let footExtra = '';
    let cta = '';
    if (status === 'proposed') {
      if (!isOwner) {
        cta = `<button class="fu-cta" type="button" data-chat-fu="fill" data-msg-index="${index}">填写回访信息</button>`;
      } else {
        footExtra = `<span class="fu-wait">已发出 · 等待领养人填写</span>`;
      }
    } else if (status === 'filled') {
      if (isOwner) {
        cta = `<button class="fu-cta" type="button" data-chat-fu="result" data-msg-index="${index}">填写回访结果</button>`;
      } else {
        footExtra = `<span class="fu-wait">已提交 · 等待送养方确认</span>`;
      }
    } else if (status === 'retry' && isOwner) {
      cta = `<button class="fu-cta retry" type="button" data-chat-fu="next" data-msg-index="${index}">${
        round <= 1 ? '发起二次回访' : '再发起一次回访'
      }</button>`;
    }
    return `<div class="chat-fu-row">
      <div class="fu-card fu-${status}">
        <div class="fu-brand">
          <span class="fu-mark">${icon('paw', 'fill')}</span>
          <span class="fu-brand-name">领养回访</span>
          <span class="fu-brand-sub">平台见证 · ${followupRoundName(round)}</span>
          <span class="fu-pill">${pillMap[status] || ''}</span>
        </div>
        <div class="fu-title">${title}</div>
        <div class="fu-prod">
          <img class="fu-thumb" src="${escapeHTML(fuThumbSrc(card))}" alt="${escapeHTML(card.name)}">
          <div class="fu-prod-main">
            <div class="fu-prod-name">${escapeHTML(card.name)} · ${escapeHTML(card.breed)} · 已到新家</div>
            <div class="fu-prod-due">回访日：${escapeHTML(f.dueLabel || followupDueLabel(round))}</div>
          </div>
        </div>
        <ul class="fu-points">
          <li><mark>低打扰回访</mark>：只了解它的近况，不影响你的正常生活。</li>
          <li><mark>双向约定</mark>：送养方按约回访，领养人如实填写，平台留档。</li>
          <li><mark>温暖兜底</mark>：遇到困难随时联系送养方，不遗弃、不转卖。</li>
        </ul>
        ${answers}${result}
        <div class="fu-foot">
          <span class="fu-lock">${icon('lock')} 平台记录 · 双方确认后生效</span>
          ${footExtra}${cta}
        </div>
      </div>
    </div>`;
  }

  function fuPetRowHTML(card, sub) {
    return `<div class="fu-pet">
      <img src="${escapeHTML(fuThumbSrc(card))}" alt="${escapeHTML(card.name)}">
      <div><b>${escapeHTML(card.name)}</b><span>${escapeHTML(sub)}</span></div>
    </div>`;
  }

  function fuChipGroupHTML(field, label, options, current) {
    return `<div class="fu-field">
      <div class="fu-label">${label}</div>
      <div class="fu-chips">
        ${options
          .map(
            (v) =>
              `<button class="fu-chip ${current === v ? 'on' : ''}" type="button" data-fu-pick="${field}" data-fu-val="${escapeHTML(
                v
              )}">${escapeHTML(v)}</button>`
          )
          .join('')}
      </div>
    </div>`;
  }

  function openFollowupInfoSheet(app, card, index) {
    const f = app.chat[index] && app.chat[index].followup;
    if (!f) return;
    const round = f.round || 1;
    followupDraft = { appId: app.id, index, adapt: '', eat: '', health: '', note: '' };
    openSheet(
      'followupInfo',
      '',
      sheetTop(`填写回访信息<small>${followupRoundName(round)} · ${escapeHTML(followupDueLabel(round))}</small>`) +
        `<div class="sheet-inner fu-form">
          ${fuPetRowHTML(card, `${card.breed} · 已到新家 · 内容只对送养方可见`)}
          <p class="fu-intro">${icon('info')} 如实填写它最近的近况，送养方确认后会生成回访记录；遇到困难也可以在这里说明。</p>
          ${fuChipGroupHTML('adapt', '它现在适应得怎么样？', FU_ADAPT_OPTIONS, '')}
          ${fuChipGroupHTML('eat', '饮食和排便正常吗？', FU_EAT_OPTIONS, '')}
          ${fuChipGroupHTML('health', '最近健康状况', FU_HEALTH_OPTIONS, '')}
          <div class="fu-field">
            <div class="fu-label">想对送养方说 <span>选填</span></div>
            <textarea id="fuNote" class="fu-note" maxlength="120" placeholder="比如：它已经会自己上床睡觉了…"></textarea>
          </div>
          <button class="primary-btn" id="fuInfoSubmit" type="button">提交回访信息</button>
          <p class="fu-foot-note">${icon('lock')} 填写内容仅送养方可见；提交后由送养方确认，记录留存平台</p>
        </div>`
    );
  }

  function openFollowupResultSheet(app, card, index) {
    const f = app.chat[index] && app.chat[index].followup;
    if (!f) return;
    const a = f.adopter || {};
    const round = f.round || 1;
    followupDraft = { appId: app.id, index, level: '', note: '' };
    openSheet(
      'followupResult',
      '',
      sheetTop(`填写回访结果<small>${followupRoundName(round)} · 由送养方确认</small>`) +
        `<div class="sheet-inner fu-form">
          ${fuPetRowHTML(card, `${card.breed} · 领养人已填写近况`)}
          <div class="fu-recap">
            <div class="fu-recap-head">领养人填写的近况</div>
            <div class="fu-answer"><span>状态</span><b>${escapeHTML(a.adapt || '—')}</b></div>
            <div class="fu-answer"><span>饮食</span><b>${escapeHTML(a.eat || '—')}</b></div>
            <div class="fu-answer"><span>健康</span><b>${escapeHTML(a.health || '—')}</b></div>
            ${a.note ? `<div class="fu-answer"><span>留言</span><b>${escapeHTML(a.note)}</b></div>` : ''}
          </div>
          <div class="fu-field">
            <div class="fu-label">回访结果 <span>必选</span></div>
            <div class="fu-chips fu-level-chips">
              <button class="fu-chip" type="button" data-fu-pick="level" data-fu-val="good">适应良好，回访通过</button>
              <button class="fu-chip" type="button" data-fu-pick="level" data-fu-val="follow">需要跟进，安排二次回访</button>
            </div>
          </div>
          <p class="fu-intro" id="fuResultHint">${icon('info')} 选择「需要跟进」后，本次回访顺延 14 天，平台会记录并约定二次回访。</p>
          <div class="fu-field">
            <div class="fu-label">回访备注 <span>选填 · 仅双方可见</span></div>
            <textarea id="fuResultNote" class="fu-note" maxlength="120" placeholder="比如：已经能主动吃饭，状态不错…"></textarea>
          </div>
          <button class="primary-btn" id="fuResultSubmit" type="button">提交回访结果</button>
        </div>`
    );
  }

  function pushOwnerFollowupCard(app, round) {
    const lead =
      round <= 1
        ? '到领养后的第 7 天回访日啦～我发一张回访约定卡片，你填一下它最近的近况，我确认后这次回访就完成。'
        : '按上次的约定，今天再做一次回访～还是填一下这张卡片，看看它最近适应得怎么样。';
    app.chat.push({ from: 'owner', type: 'text', time: chatTimeNow(), text: lead });
    app.chat.push({
      from: 'system',
      type: 'system',
      time: chatTimeNow(),
      text: '平台已生成领养回访约定：送养方按约回访，领养人如实填写，回访结果由平台留存。',
    });
    app.chat.push({ from: 'owner', type: 'followup', time: chatTimeNow(), followup: makeFollowup(round) });
    app.updatedAt = Date.now();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
  }

  function sendFollowupCard(app) {
    const last = latestFollowup(app);
    let round = 1;
    if (last) {
      if (last.msg.followup.status !== 'retry') {
        showToast('上一张回访卡还没处理完');
        return;
      }
      round = (last.msg.followup.round || 1) + 1;
    }
    pushOwnerFollowupCard(app, round);
    showToast(round <= 1 ? '回访约定卡片已发出，领养人填写后会同步给你' : '下一次回访约定卡片已发出');
  }

  function applyFollowupResult(app, msg, result) {
    const f = msg.followup;
    if (!f) return;
    const good = result.level === 'good';
    const round = f.round || 1;
    f.status = good ? 'done' : 'retry';
    f.result = { level: good ? 'good' : 'follow', note: result.note || '', at: Date.now() };
    app.chat.push(
      good
        ? {
            from: 'system',
            type: 'system',
            tone: 'ok',
            notify: true,
            time: chatTimeNow(),
            text: `已确认回访：爱宠很适应 ✓ ${followupRoundName(round)}完成，平台已留存回访记录。`,
          }
        : {
            from: 'system',
            type: 'system',
            tone: 'warn',
            notify: true,
            time: chatTimeNow(),
            text: '回访结果：需要继续跟进。本次回访顺延 14 天，平台已记录并约定二次回访。',
          }
    );
    app.updatedAt = Date.now();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
  }

  // 单机演示：送养方为模拟角色，按领养人填写的近况自动给出回访结果
  function simulateOwnerFollowupReview(app, msg) {
    const f = msg.followup;
    if (!f || !f.adopter) return;
    const a = f.adopter;
    const good =
      a.adapt.indexOf('很适应') === 0 ||
      (a.adapt.indexOf('基本适应') === 0 && a.eat === '正常' && a.health.indexOf('健康') === 0);
    const round = f.round || 1;
    typingApps.add(app.id);
    if (chatOpen && currentChatAppId === app.id) renderChat();
    setTimeout(() => {
      typingApps.delete(app.id);
      const liveMsg =
        app.chat.find((m) => m === msg) ||
        app.chat.find((m) => m.type === 'followup' && m.followup && (m.followup.round || 1) === round);
      if (!liveMsg || liveMsg.followup.status !== 'filled' || isLiveApp(app)) {
        if (chatOpen && currentChatAppId === app.id) renderChat();
        return;
      }
      applyFollowupResult(app, liveMsg, {
        level: good ? 'good' : 'follow',
        note: good
          ? '状态不错，继续按之前说的方法照顾就好，有变化随时在站内告诉我。'
          : '刚换环境还需要一点时间，我们保持联系，14 天后再回访一次看看。',
      });
      if (!good && round < 2) {
        typingApps.add(app.id);
        if (chatOpen && currentChatAppId === app.id) renderChat();
        setTimeout(() => {
          typingApps.delete(app.id);
          const last = latestFollowup(app);
          if (!last || last.msg !== liveMsg || last.msg.followup.status !== 'retry' || isLiveApp(app)) {
            if (chatOpen && currentChatAppId === app.id) renderChat();
            return;
          }
          pushOwnerFollowupCard(app, round + 1);
        }, 2600);
      }
    }, 1600);
  }

  function submitFollowupInfo() {
    if (!followupDraft) return;
    const app = findApplication(followupDraft.appId);
    const msg = app && app.chat ? app.chat[followupDraft.index] : null;
    if (!app || !msg || !msg.followup) return;
    const d = followupDraft;
    if (!d.adapt || !d.eat || !d.health) {
      showToast('请先选完三项近况再提交');
      return;
    }
    if (msg.followup.status !== 'proposed') return;
    const noteEl = $('#fuNote');
    const note = (noteEl ? noteEl.value : '').trim();
    msg.followup.status = 'filled';
    msg.followup.adopter = { adapt: d.adapt, eat: d.eat, health: d.health, note, at: Date.now() };
    app.chat.push({
      from: 'system',
      type: 'system',
      time: chatTimeNow(),
      text: `领养人已填写第 ${msg.followup.round || 1} 次回访信息，等待送养方确认回访结果。`,
    });
    app.updatedAt = Date.now();
    followupDraft = null;
    closeSheet();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
    showToast('回访信息已提交，等待送养方确认回访结果');
    if (!isLiveApp(app)) simulateOwnerFollowupReview(app, msg);
  }

  function submitFollowupResult() {
    if (!followupDraft) return;
    const app = findApplication(followupDraft.appId);
    const msg = app && app.chat ? app.chat[followupDraft.index] : null;
    if (!app || !msg || !msg.followup) return;
    const d = followupDraft;
    if (!d.level) {
      showToast('请先选择回访结果');
      return;
    }
    if (msg.followup.status !== 'filled') return;
    const noteEl = $('#fuResultNote');
    const note = (noteEl ? noteEl.value : '').trim();
    followupDraft = null;
    closeSheet();
    applyFollowupResult(app, msg, { level: d.level, note });
    showToast(d.level === 'good' ? '已确认回访：爱宠很适应' : '已记录：顺延 14 天二次回访');
  }

  function handleFollowupAction(action, index) {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    const msg = app.chat[index];
    if (!msg || msg.type !== 'followup' || !msg.followup) return;
    const f = msg.followup;
    const role = chatRoleFor(app);
    if (action === 'fill') {
      if (role === 'owner' || f.status !== 'proposed') return;
      openFollowupInfoSheet(app, card, index);
      return;
    }
    if (action === 'result') {
      if (role !== 'owner' || f.status !== 'filled') return;
      openFollowupResultSheet(app, card, index);
      return;
    }
    if (action === 'next') {
      if (role !== 'owner' || f.status !== 'retry') return;
      sendFollowupCard(app);
    }
  }

  function handleFollowupQuick(app) {
    const role = chatRoleFor(app);
    if (role === 'owner') {
      sendFollowupCard(app);
      return;
    }
    if (isLiveApp(app)) {
      showToast('回访约定卡片由送养方在回访日发送');
      return;
    }
    const last = latestFollowup(app);
    let round = 1;
    if (last) {
      if (last.msg.followup.status !== 'retry') {
        showToast('这张回访卡还没处理完');
        return;
      }
      round = (last.msg.followup.round || 1) + 1;
    }
    pushChat(app, {
      from: 'applicant',
      type: 'text',
      text: round <= 1 ? '它最近适应得挺好的，到回访日了吗？' : '到了约定的回访时间，它最近又有进步啦～',
    });
    queuePeerMessages(app, [
      {
        from: 'owner',
        type: 'text',
        text:
          round <= 1
            ? '对呀，正好到第 7 天回访日。我发你一张回访约定卡片，填一下它最近的近况～'
            : '时间到了，我们按约定再做一次回访。你填一下这张卡片，我看看它最近怎么样。',
      },
      {
        from: 'system',
        type: 'system',
        text: '平台已生成领养回访约定：送养方按约回访，领养人如实填写，回访结果由平台留存。',
      },
      { from: 'owner', type: 'followup', followup: makeFollowup(round) },
    ]);
  }

  function meetupCardHTML(msg, index, canAct) {
    const m = msg.meetup || {};
    const accepted = m.status === 'accepted';
    let foot = '';
    if (accepted) {
      foot = `<div class="cmc-accepted">${icon('check')} 已接受约见 · 平台已记录</div>`;
    } else if (canAct) {
      foot = `<div class="cmc-actions">
                <button class="cmc-accept" type="button" data-chat-meet="accept" data-msg-index="${index}">接受约见</button>
                <button class="cmc-alt" type="button" data-chat-meet="reschedule" data-msg-index="${index}">想换个时间</button>
              </div>`;
    } else {
      foot = `<div class="cmc-wait">${icon('clock')} 已发出，等待对方确认</div>`;
    }
    return `<div class="chat-meet ${accepted ? 'done' : ''}">
      <div class="chat-meet-head">${icon('clock')} 见面邀请 <span>${accepted ? '已接受' : '待确认'}</span></div>
      <div class="chat-meet-body">
        <div class="cmc-time">${icon('clock')} ${escapeHTML(m.time || '')}</div>
        <div class="cmc-place">${icon('pin')} ${escapeHTML(m.place || '')}</div>
        <div class="cmc-note">${escapeHTML(m.note || '')}</div>
        ${foot}
      </div>
    </div>`;
  }

  function chatMessagesHTML(app, card) {
    const myRole = chatRoleFor(app);
    const peerAva =
      myRole === 'owner'
        ? `<span class="chat-ava av-tone-1">${escapeHTML((app.name || '申').slice(0, 1))}</span>`
        : `<span class="chat-ava av-tone-${card.avatarTone ?? 0}">${escapeHTML(card.avatarChar || '它')}</span>`;
    const html = app.chat
      .map((msg, index) => {
        if (msg.from === 'system' || msg.type === 'system') {
          return `<div class="chat-sys ${msg.tone === 'ok' ? 'ok' : msg.tone === 'warn' ? 'warn' : ''}">${escapeHTML(
            msg.text
          )}</div>`;
        }
        const mine = msg.from === myRole;
        if (msg.type === 'followup' && msg.followup) {
          return followupCardHTML(app, card, msg, index, myRole === 'owner');
        }
        if (msg.type === 'meetup') {
          const canAct = !mine && msg.meetup && msg.meetup.status !== 'accepted';
          return `<div class="chat-row ${mine ? 'me' : 'other'}">${mine ? '' : peerAva}<div class="chat-bubble meet-bubble">${meetupCardHTML(msg, index, canAct)}</div></div>`;
        }
        if (msg.type === 'image') {
          return `<div class="chat-row ${mine ? 'me' : 'other'}">${mine ? '' : peerAva}<div class="chat-bubble chat-img-bubble">
            <img src="${escapeHTML(msg.src)}" alt="住家环境照片">
            <div class="chat-img-cap">${icon('lock')} 仅双方可见</div>
          </div></div>`;
        }
        return `<div class="chat-row ${mine ? 'me' : 'other'}">
          ${mine ? '' : peerAva}
          <div class="chat-bubble">${escapeHTML(msg.text).replace(/\n/g, '<br>')}</div>
        </div>`;
      })
      .join('');
    const typing = typingApps.has(app.id)
      ? `<div class="chat-row other">${peerAva}<div class="chat-bubble typing-bubble"><i></i><i></i><i></i></div></div>`
      : '';
    return html + typing;
  }

  function chatQuickItems(app, card) {
    const myRole = chatRoleFor(app);
    const items = [];
    if (myRole === 'owner') {
      const gotPhoto = app.chat.some((m) => m.type === 'image' && m.from === 'applicant');
      const hasMeet = app.chat.some((m) => m.type === 'meetup' && m.meetup);
      const accepted = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted');
      if (!gotPhoto) items.push({ key: 'askphoto', label: card.species === 'cat' ? '请发家里封窗照片' : '请发住家环境照片' });
      if (!hasMeet) items.push({ key: 'meet', label: '发见面邀请' });
      if (accepted) items.push({ key: 'confirm', label: '好的，到时见' });
      if (accepted && !latestFollowup(app)) items.push({ key: 'followup', label: '发起领养回访' });
      items.push({ key: 'chealth', label: '说明健康状况' });
      items.push({ key: 'agree', label: '合适的话约时间接它' });
      return items;
    }
    const hasPhoto = app.chat.some((m) => m.from === 'applicant' && m.type === 'image');
    const hasMeet = app.chat.some((m) => m.type === 'meetup' && m.meetup);
    const accepted = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted');
    if (!hasPhoto) items.push({ key: 'photo', label: card.species === 'cat' ? '发送家里封窗照片' : '发送家里环境照片' });
    if (!hasMeet) items.push({ key: 'meet', label: '约时间见面' });
    if (accepted) items.push({ key: 'thanks', label: '好的，我会准时到' });
    if (accepted && !latestFollowup(app) && !isLiveApp(app)) items.push({ key: 'followup', label: '领养回访' });
    items.push({ key: 'health', label: '它最近健康吗？' });
    if (!hasMeet) items.push({ key: 'home', label: '什么时候能接它回家？' });
    return items;
  }

  function renderChat() {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    const myRole = chatRoleFor(app);
    if (myRole === 'owner') {
      chatPeerAva.textContent = (app.name || '申').slice(0, 1);
      chatPeerAva.className = 'chat-peer-ava chat-ava av-tone-1';
      chatPeerName.textContent = `${app.name || '申请人'} · 申请人`;
      chatPeerSub.textContent = `申请领养「${card.name}」· AI 初筛已通过`;
    } else {
      chatPeerAva.textContent = card.avatarChar || '它';
      chatPeerAva.className = `chat-peer-ava chat-ava av-tone-${card.avatarTone ?? 0}`;
      chatPeerName.textContent = card.publisher;
      chatPeerSub.textContent = `关于「${card.name}」的领养沟通`;
    }
    chatScroll.innerHTML = chatMessagesHTML(app, card);
    chatQuick.innerHTML = chatQuickItems(app, card)
      .map((item) => `<button class="q-chip" type="button" data-chat-quick="${item.key}">${escapeHTML(item.label)}</button>`)
      .join('');
    requestAnimationFrame(scrollChatBottom);
  }

  function pushChat(app, msg) {
    app.chat.push({ time: chatTimeNow(), ...msg });
    app.updatedAt = Date.now();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
  }

  function queuePeerMessages(app, items) {
    if (!items.length || isLiveApp(app)) return; // 联机时由真人回复，不做自动模拟
    typingApps.add(app.id);
    if (chatOpen && currentChatAppId === app.id) renderChat();
    items.forEach((item, index) => {
      const delay = 700 + index * 700;
      setTimeout(() => {
        const msg = typeof item === 'string' ? { from: 'owner', type: 'text', text: item } : item;
        if (!app.chat) app.chat = [];
        app.chat.push({ time: chatTimeNow(), ...msg });
        app.updatedAt = Date.now();
        if (index === items.length - 1) typingApps.delete(app.id);
        saveState();
        if (chatOpen && currentChatAppId === app.id) renderChat();
      }, delay);
    });
  }

  function scheduleMeetup(app, card) {
    const accepted = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted');
    if (accepted) {
      queuePeerMessages(app, ['那就按我们约好的时间见，出发前我会在这里再和你确认一次。']);
      return;
    }
    const proposed = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'proposed');
    if (proposed) {
      queuePeerMessages(app, ['见面邀请已经发给你啦，看看时间和地点合不合适，不合适我们可以再换。']);
      return;
    }
    queuePeerMessages(app, [
      { from: 'owner', type: 'text', text: '没问题，这周六下午我有空。我把见面时间和地点发给你，你看方便吗？' },
      {
        from: 'owner',
        type: 'meetup',
        meetup: {
          time: '周六（12月26日）15:00',
          place: `${card.district} · 小寨赛格国际 一楼南门`,
          note: '在公共场合见面，约 20 分钟；我会带上它的疫苗本。',
          status: 'proposed',
        },
      },
    ]);
  }

  // 送养方（或任意一方）在联机会话里发出见面邀请卡
  function sendMeetupInvite(app, card) {
    const pending = app.chat.find((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'proposed');
    if (pending) {
      showToast('见面邀请已经发出，等对方确认');
      return;
    }
    app.chat.push({
      from: chatRoleFor(app),
      type: 'meetup',
      time: chatTimeNow(),
      meetup: {
        time: '周六（12月26日）15:00',
        place: `${card.district} · 小寨赛格国际 一楼南门`,
        note: '在公共场合见面，约 20 分钟；我会带上它的疫苗本。',
        status: 'proposed',
      },
    });
    app.updatedAt = Date.now();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
    showToast('见面邀请已发出，对方会在聊天里看到');
  }

  function respondToUserText(app, card, text) {
    if (/见面|约个|约时间|要约|周末|有空见|方便见/.test(text)) {
      scheduleMeetup(app, card);
      return;
    }
    if (/照片|封窗|阳台|环境|客厅/.test(text)) {
      const cat = card.species === 'cat';
      queuePeerMessages(app, [
        cat
          ? '好呀，发一张家里封窗和它将来活动区域的照片就行，只给我看，不会公开。'
          : '好呀，发一张家里的环境照片就行，比如阳台或它将来活动的区域，只给我看。',
      ]);
      return;
    }
    if (/健康|疫苗|身体|生病|驱虫|绝育|打针/.test(text)) {
      queuePeerMessages(app, [
        `它目前${card.health}。疫苗和绝育的证明都在详情页的「健康证明」里，平台已经审核核验过了，你可以点开查看。`,
      ]);
      return;
    }
    if (/接回|带回家|什么时候能|领养后|接它/.test(text)) {
      const accepted = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted');
      queuePeerMessages(app, [
        accepted
          ? '见面之后如果我们双方都觉得合适，就可以约时间接它回家了。领养不收费，我也会按约定做 7/30/90 天的回访。'
          : '我们先见一面聊聊，双方都合适的话再约时间接它回家。领养不收费，之后我也会按约定做 7/30/90 天的回访。',
      ]);
      return;
    }
    if (/谢谢|好的|好呀|好的呀|嗯|收到|明白/.test(text)) {
      queuePeerMessages(app, ['不客气，我们见面的时候再慢慢聊，你也可以随时在这里问我。']);
      return;
    }
    queuePeerMessages(app, ['嗯嗯，我看到了。有什么想了解它的，都可以直接在这里问我。']);
  }

  function sendChatText(raw) {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    const text = String(raw || '').trim();
    if (!text) return;
    if (CHAT_RISK_RE.test(text)) {
      showToast('为保护隐私与资金安全，站内聊天不能发送联系方式、二维码或转账信息');
      return;
    }
    pushChat(app, { from: chatRoleFor(app), type: 'text', text });
    if (!isLiveApp(app)) respondToUserText(app, card, text);
  }

  function sendChatImages(srcList, withCaption) {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    const list = (srcList || []).filter(Boolean);
    if (!list.length) return;
    const role = chatRoleFor(app);
    list.forEach((src) => {
      app.chat.push({ time: chatTimeNow(), from: role, type: 'image', src, caption: '仅双方可见' });
    });
    app.updatedAt = Date.now();
    saveState();
    if (chatOpen && currentChatAppId === app.id) renderChat();
    if (isLiveApp(app)) return;
    const cat = card.species === 'cat';
    const lines = [
      cat
        ? '收到，封窗做得很规范，谢谢你这么用心。家里看起来也很干净，它应该会喜欢这里。'
        : '照片收到了，活动区域看起来很干净，谢谢你这么用心。',
    ];
    if (withCaption && !app.chat.some((m) => m.type === 'meetup')) {
      lines.push('如果方便的话，我们约个时间见一面吧？');
    }
    queuePeerMessages(app, lines);
  }

  function sendChatImage(src, withCaption) {
    sendChatImages([src], withCaption);
  }

  function handleChatQuick(key) {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const card = getCard(app.cardId);
    if (!card) return;
    const role = chatRoleFor(app);
    const live = isLiveApp(app);

    if (key === 'followup') {
      handleFollowupQuick(app);
      return;
    }
    if (key === 'photo') {
      openPickSheet('chat');
      return;
    }
    if (key === 'askphoto') {
      pushChat(app, {
        from: role,
        type: 'text',
        text:
          card.species === 'cat'
            ? '方便发一张家里封窗和它活动区域的照片吗？只给我看就好，不会公开。'
            : '方便发一张家里的环境照片吗？只给我看就好，不会公开。',
      });
      return;
    }
    if (key === 'meet') {
      if (role === 'owner') {
        sendMeetupInvite(app, card);
        return;
      }
      const accepted = app.chat.some((m) => m.type === 'meetup' && m.meetup && m.meetup.status === 'accepted');
      if (accepted) {
        if (!live) scheduleMeetup(app, card);
        return;
      }
      pushChat(app, { from: role, type: 'text', text: '我想约个时间见面，可以吗？' });
      if (!live) scheduleMeetup(app, card);
      return;
    }
    if (key === 'confirm') {
      pushChat(app, { from: role, type: 'text', text: '好的，那就按约定时间见，出发前我在这里和你确认。' });
      return;
    }
    if (key === 'chealth') {
      pushChat(app, {
        from: role,
        type: 'text',
        text: `它目前${card.health}。疫苗和绝育证明都在详情页的「健康证明」里，平台已经核验，可以点开查看。`,
      });
      return;
    }
    if (key === 'agree') {
      pushChat(app, {
        from: role,
        type: 'text',
        text: '如果见面后双方都觉得合适，就可以约时间接它回家了。领养不收费，之后我会按约定做回访。',
      });
      return;
    }
    if (key === 'health') {
      pushChat(app, { from: role, type: 'text', text: '它最近身体怎么样？' });
      if (!live) respondToUserText(app, card, '健康');
      return;
    }
    if (key === 'home') {
      pushChat(app, { from: role, type: 'text', text: '如果合适的话，什么时候能接它回家？' });
      if (!live) respondToUserText(app, card, '什么时候能接它回家');
      return;
    }
    if (key === 'thanks') {
      pushChat(app, { from: role, type: 'text', text: '好的，我会准时到，谢谢你。' });
      if (!live) respondToUserText(app, card, '好的');
      return;
    }
  }

  function handleMeetupAction(action, index) {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const msg = app.chat[index];
    if (!msg || msg.type !== 'meetup' || !msg.meetup) return;
    if (msg.from === chatRoleFor(app)) {
      showToast('见面邀请是你发出的，等对方确认就好');
      return;
    }
    if (action === 'accept') {
      if (msg.meetup.status === 'accepted') return;
      msg.meetup.status = 'accepted';
      app.meetupAccepted = true;
      app.status = '已约定见面';
      app.chat.push({
        from: 'system',
        type: 'system',
        tone: 'ok',
        time: chatTimeNow(),
        text: `已约定见面：${msg.meetup.time} · ${msg.meetup.place}。平台已记录本次约见，请选择公共场所、结伴前往。`,
      });
      app.updatedAt = Date.now();
      saveState();
      renderChat();
      if (detailOpen && currentCardId === app.cardId) refreshDetailBar();
      showToast('已接受约见，时间和地点已记录');
      if (!isLiveApp(app)) queuePeerMessages(app, ['好的，那就约定时间见～出发前我会再在这里给你发消息确认。']);
    } else if (action === 'reschedule') {
      if (msg.meetup.status === 'accepted') return;
      msg.meetup = {
        time: '周日（12月27日）10:30',
        place: `${getCard(app.cardId).district} · 小寨赛格国际 一楼南门`,
        note: '周日上午也可以，人会少一些；我会带上它的疫苗本。',
        status: 'proposed',
      };
      app.updatedAt = Date.now();
      saveState();
      renderChat();
      if (!isLiveApp(app)) queuePeerMessages(app, ['没关系，那周日（12月27日）上午 10:30 也可以，地点一样，你看合适吗？']);
    }
  }

  /* ------------------------------------------------------------
     证件查看 & 隐私说明弹层
     ------------------------------------------------------------ */

  function openCertSheet(cardId, index) {
    const card = getCard(cardId);
    if (!card || !Array.isArray(card.certs)) return;
    const cert = card.certs[index];
    if (!cert) return;
    const ok = cert.status === 'verified';
    openSheet(
      'cert',
      '',
      sheetTop(`${escapeHTML(cert.kind)} · 平台审核`) +
        `<div class="sheet-inner">
          <div class="cert-viewer">
            <img src="${escapeHTML(cert.src)}" alt="${escapeHTML(cert.kind)}">
          </div>
          <div class="cert-review-box ${ok ? 'ok' : 'pending'}">
            <div class="crb-head">${ok ? icon('shield') + '平台已核验' : icon('clock') + '平台审核中'}</div>
            <p>${
              ok
                ? '平台已核对证明的编号、出具机构与上传信息，证件在有效期内。'
                : '平台正在审核证明的合法性与有效期，审核通过后会展示「平台已核验」。'
            }</p>
          </div>
          <div class="success-meta">
            <div><span>证明类型</span><b>${escapeHTML(cert.kind)}</b></div>
            <div><span>出具机构</span><b>${escapeHTML(cert.issuer || '送养方上传')}</b></div>
            <div><span>出具日期</span><b>${escapeHTML(cert.date || '—')}</b></div>
            <div><span>审核编号</span><b>${escapeHTML(cert.reviewNo || '审核中')}</b></div>
            <div><span>审核状态</span><b>${ok ? `已通过（${escapeHTML(cert.reviewDate || '刚刚')}）` : '审核中'}</b></div>
            ${cert.note ? `<div><span>备注</span><b>${escapeHTML(cert.note)}</b></div>` : ''}
          </div>
          <p class="ready-note" style="text-align:center;margin-top:8px;">${icon('lock')} 证明文件仅用于领养核验，不会用于其他用途。</p>
        </div>`
    );
  }

  function openPrivacySheet() {
    const items = [
      ['平台加密保存', '你的申请资料、聊天记录与住家照片在平台加密存储，只用于本次领养沟通，不会公开展示或转给第三方。'],
      ['只有双方可见', '资料通过 AI 初筛后才会转交送养方；住家环境照片只有送养方能看到，聊天里发送的照片也只对双方可见。'],
      ['聊天不加联系方式', '站内聊天会拦截手机号、微信号、二维码与转账类信息，避免隐私泄露与站外交易风险。'],
      ['见面请选公共场所', '约见请选择商场、公园等公共场合，可结伴前往；领养全程不收费，如遇索要押金、运费请立即举报。'],
    ];
    openSheet(
      'privacy',
      '',
      sheetTop('隐私保护说明') +
        `<div class="sheet-inner">
          <div class="rules-list">
            ${items
              .map(
                (item, index) =>
                  `<div class="rule-card"><span class="rule-no">${index + 1}</span><div><b>${item[0]}</b><p>${item[1]}</p></div></div>`
              )
              .join('')}
          </div>
        </div>`
    );
  }

  /* ------------------------------------------------------------
     发布领养信息
     ------------------------------------------------------------ */

  function openPublish(origin = 'module') {
    publishOrigin = origin;
    publishOpen = true;
    closeSheet();
    syncViews();
    if (!draftLoaded) {
      draftLoaded = true;
      loadDraft();
    }
    syncSegUI();
    renderPublishMedia();
    renderTagPicker();
    renderHardPicker();
    renderCertGrid();
    updatePublishChecks();
    publishScroll.scrollTop = 0;
  }

  function closePublish() {
    publishOpen = false;
    syncViews();
  }

  function requiredCertKinds() {
    const kinds = ['疫苗证明'];
    if (publishSeg.neutered === '已绝育') kinds.push('绝育证明');
    return kinds;
  }

  function visibleCertSlots() {
    const slots = [{ kind: '疫苗证明', required: true, hint: '免疫记录 / 疫苗本' }];
    if (publishSeg.neutered === '已绝育') {
      slots.push({ kind: '绝育证明', required: true, hint: '手术证明 / 术后照片' });
    } else {
      slots.push({ kind: '体检报告', required: false, hint: '未绝育时选填' });
    }
    slots.push({ kind: '驱虫记录', required: false, hint: '选填' });
    return slots;
  }

  function certDoneCount() {
    return visibleCertSlots().filter((slot) => publishCerts[slot.kind]).length;
  }

  function updatePublishChecks(showMissing = false) {
    const hasMedia = publishMedia.length > 0;
    const hasTag = publishTags.size > 0;
    const hasHard = publishHard.size > 0;
    const required = requiredCertKinds();
    const certOk = required.every((kind) => publishCerts[kind]);
    pubMediaCounter.textContent = `${publishMedia.length} / 9`;
    pubTagCounter.textContent = `已选 ${publishTags.size} 个`;
    if (pubHardCounter) pubHardCounter.textContent = `已选 ${publishHard.size} 个`;
    if (pubCertCounter) pubCertCounter.textContent = `${certDoneCount()} / ${visibleCertSlots().length}`;
    checkMedia.innerHTML = `<i></i>媒体 ${hasMedia ? 1 : 0}/1`;
    checkTags.innerHTML = `<i></i>话题 ${hasTag ? 1 : 0}/1`;
    checkHard.innerHTML = `<i></i>条件 ${hasHard ? 1 : 0}/1`;
    checkCerts.innerHTML = `<i></i>证明 ${certOk ? 1 : 0}/1`;
    checkMedia.className = hasMedia ? 'ok' : showMissing ? 'bad' : '';
    checkTags.className = hasTag ? 'ok' : showMissing ? 'bad' : '';
    checkHard.className = hasHard ? 'ok' : showMissing ? 'bad' : '';
    checkCerts.className = certOk ? 'ok' : showMissing ? 'bad' : '';
  }

  const PUB_SECTIONS = {
    media: { section: () => secMedia, error: () => mediaError },
    tags: { section: () => secTags, error: () => tagError },
    hard: { section: () => secHard, error: () => hardError },
    certs: { section: () => secCerts, error: () => certError },
  };

  function setSectionError(kind, show) {
    const map = PUB_SECTIONS[kind];
    if (!map) return;
    const section = map.section();
    const error = map.error();
    if (section) section.classList.remove('invalid');
    if (error) error.classList.toggle('show', show);
    if (show && section) {
      void section.offsetWidth;
      section.classList.add('invalid');
    }
  }

  function clearSectionError(kind) {
    const map = PUB_SECTIONS[kind];
    if (!map) return;
    const section = map.section();
    const error = map.error();
    if (section) section.classList.remove('invalid');
    if (error) error.classList.remove('show');
  }

  function renderPublishMedia() {
    const thumbs = publishMedia
      .map((item, index) => {
        const isVideoLike = item.type === 'video' || item.type === 'sim-video';
        const preview =
          item.type === 'video'
            ? `<video src="${escapeHTML(item.src)}#t=0.1" muted playsinline preload="metadata"></video>`
            : `<img src="${escapeHTML(item.src)}" alt="已添加的素材">`;
        return `
          <div class="media-thumb" data-media-index="${index}">
            ${preview}
            <span class="mt-tag">${icon(isVideoLike ? 'video' : 'image')}${isVideoLike ? (item.type === 'sim-video' ? '视频示例' : '视频') : '图片'}</span>
            <button class="mt-remove" type="button" data-remove-media="${index}" aria-label="移除素材">${icon('close')}</button>
          </div>`;
      })
      .join('');

    const addTile =
      publishMedia.length < 9
        ? `<button class="media-add" id="mediaAddBtn" type="button">${icon('plus')}<span>添加素材</span></button>`
        : '';

    publishMediaGrid.innerHTML = thumbs + addTile;
  }

  function addPublishMedia(item) {
    if (publishMedia.length >= 9) {
      showToast('最多添加 9 个图片或视频素材');
      return false;
    }
    publishMedia.push({ id: `pm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ...item });
    renderPublishMedia();
    clearSectionError('media');
    updatePublishChecks();
    return true;
  }

  function removePublishMedia(index) {
    const item = publishMedia[index];
    if (!item) return;
    if (String(item.src).startsWith('blob:')) {
      try {
        URL.revokeObjectURL(item.src);
      } catch (err) {
        /* noop */
      }
    }
    publishMedia.splice(index, 1);
    renderPublishMedia();
    updatePublishChecks();
  }

  function renderTagPicker() {
    tagPicker.innerHTML = RELEVANT_TAGS.map((tag) => {
      const selected = publishTags.has(tag);
      return `<button class="tag-chip ${selected ? 'selected' : ''}" type="button" data-tag="${escapeHTML(tag)}" aria-pressed="${selected}"><span class="hash">#</span>${escapeHTML(tag.slice(1))}${selected ? icon('check') : ''}</button>`;
    }).join('');
  }

  function togglePublishTag(tag) {
    if (publishTags.has(tag)) publishTags.delete(tag);
    else publishTags.add(tag);
    renderTagPicker();
    if (publishTags.size > 0) clearSectionError('tags');
    updatePublishChecks();
  }

  function renderHardPicker() {
    if (!hardPicker) return;
    hardPicker.innerHTML = HARD_CONDITIONS.map((cond) => {
      const selected = publishHard.has(cond.id);
      return `<button class="tag-chip ${selected ? 'selected' : ''}" type="button" data-hard="${cond.id}" aria-pressed="${selected}">${icon('shield')}${escapeHTML(cond.label)}${selected ? icon('check') : ''}</button>`;
    }).join('');
  }

  function togglePublishHard(id) {
    if (!HARD_MAP[id]) return;
    if (publishHard.has(id)) publishHard.delete(id);
    else publishHard.add(id);
    renderHardPicker();
    if (publishHard.size > 0) clearSectionError('hard');
    updatePublishChecks();
  }

  function renderCertGrid() {
    if (!certGrid) return;
    const slots = visibleCertSlots();
    certGrid.innerHTML = slots
      .map((slot) => {
        const cert = publishCerts[slot.kind];
        if (cert) {
          return `<div class="cert-slot filled">
            <img src="${escapeHTML(cert.src)}" alt="${escapeHTML(slot.kind)}">
            <span class="cs-kind">${escapeHTML(slot.kind)}${slot.required ? '<em>*</em>' : ''}</span>
            <button class="cs-remove" type="button" data-cert-remove="${escapeHTML(slot.kind)}" aria-label="移除证明">${icon('close')}</button>
            <span class="cs-state">待平台审核</span>
          </div>`;
        }
        return `<button class="cert-slot empty" type="button" data-cert-add="${escapeHTML(slot.kind)}">
          ${icon('shield')}
          <span class="cs-kind">${escapeHTML(slot.kind)}${slot.required ? '<em>*</em>' : ''}</span>
          <span class="cs-hint">${escapeHTML(slot.hint)}</span>
        </button>`;
      })
      .join('');
  }

  function removeCert(kind) {
    if (!publishCerts[kind]) return;
    delete publishCerts[kind];
    renderCertGrid();
    updatePublishChecks();
  }

  function compressImageFile(file, maxSize = 900) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read error'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          try {
            const scale = Math.min(1, maxSize / Math.max(img.width || maxSize, img.height || maxSize));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round((img.width || maxSize) * scale));
            canvas.height = Math.max(1, Math.round((img.height || maxSize) * scale));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.76));
          } catch (err) {
            resolve(reader.result);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function syncSegUI() {
    const map = {
      segSpecies: 'species',
      segSex: 'sex',
      segAge: 'age',
      segNeutered: 'neutered',
    };
    Object.entries(map).forEach(([id, key]) => {
      const wrap = document.getElementById(id);
      if (!wrap) return;
      $$('button', wrap).forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.v === publishSeg[key]);
      });
    });
    renderCertGrid();
    updatePublishChecks();
  }

  function getDraftData() {
    return {
      title: pubTitle.value,
      desc: pubDesc.value,
      petName: pubPetName.value,
      district: pubDistrict.value,
      health: pubHealth.value,
      tags: [...publishTags],
      hard: [...publishHard],
      ...publishSeg,
    };
  }

  function saveDraft() {
    try {
      store.setItem(DRAFT_KEY, JSON.stringify(getDraftData()));
    } catch (err) {
      /* noop */
    }
    showToast('草稿已保存（文案、条件与领养卡信息，不含媒体和证明）');
  }

  function loadDraft() {
    let draft = null;
    try {
      const raw = store.getItem(DRAFT_KEY);
      if (raw) draft = JSON.parse(raw);
    } catch (err) {
      draft = null;
    }
    if (!draft) return;
    // 只在表单仍为空时恢复，避免覆盖本次会话里已经写的内容
    const isEmpty = !pubTitle.value && !pubDesc.value && !pubPetName.value && publishTags.size === 0 && publishMedia.length === 0;
    if (!isEmpty) return;
    pubTitle.value = draft.title || '';
    pubDesc.value = draft.desc || '';
    pubPetName.value = draft.petName || '';
    pubDistrict.value = draft.district || '雁塔区';
    pubHealth.value = draft.health || '已驱虫，待接种疫苗';
    publishTags = new Set(Array.isArray(draft.tags) ? draft.tags.filter((t) => RELEVANT_TAGS.includes(t)) : []);
    publishHard = new Set(
      Array.isArray(draft.hard) ? draft.hard.filter((id) => HARD_MAP[id]) : []
    );
    publishSeg = {
      species: ['cat', 'dog', 'other'].includes(draft.species) ? draft.species : 'cat',
      sex: ['公', '母'].includes(draft.sex) ? draft.sex : '公',
      age: ['young', 'adult', 'senior'].includes(draft.age) ? draft.age : 'young',
      neutered: ['已绝育', '未绝育', '不详'].includes(draft.neutered) ? draft.neutered : '已绝育',
    };
    renderTagPicker();
    renderHardPicker();
    renderCertGrid();
    updatePublishChecks();
    showToast('已恢复上次保存的草稿');
  }

  function clearPublishErrors() {
    clearSectionError('media');
    clearSectionError('tags');
    clearSectionError('hard');
    clearSectionError('certs');
  }

  function validatePublish() {
    let firstMissing = null;
    const missingParts = [];
    const mark = (kind, section) => {
      setSectionError(kind, true);
      if (!firstMissing) firstMissing = section;
    };

    if (publishMedia.length === 0) {
      mark('media', secMedia);
      missingParts.push('图片或视频');
    }
    if (publishTags.size === 0) {
      mark('tags', secTags);
      missingParts.push('领养话题');
    }
    if (publishHard.size === 0) {
      mark('hard', secHard);
      missingParts.push('硬性条件');
    }
    const missingCerts = requiredCertKinds().filter((kind) => !publishCerts[kind]);
    if (missingCerts.length > 0) {
      mark('certs', secCerts);
      missingParts.push('健康证明');
    }

    updatePublishChecks(true);

    if (firstMissing) {
      firstMissing.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`还差一点：还需要${missingParts.join('、')}`);
      return false;
    }

    return true;
  }

  const TRADE_RE = /(出售|售卖|买卖|购买|有偿|售价|价格|定金|押金|订金|运费|托运费|疫苗费|绝育费|分期|宠物贷|领养费|红包|转账|加微信|加v|加V|vx|VX|手机号|电话)/g;

  function checkTradeRisk(text) {
    TRADE_RE.lastIndex = 0;
    const matches = text.match(TRADE_RE);
    if (!matches) return [];
    return [...new Set(matches)];
  }

  function openTradeBlockSheet(words, text) {
    openSheet(
      'trade',
      '',
      sheetTop('无法发布到爱心领养') +
        `<div class="sheet-inner">
          <div class="block-illustration">${icon('shield')}</div>
          <h3 class="block-title">文案里出现了交易类表述</h3>
          <p class="block-desc">检测到 <b>“${escapeHTML(words.join('、'))}”</b>。本模块只面向无偿领养，不承接出售、押金、运费、分期或站外导流。</p>
          <div class="block-quote">“${escapeHTML(text.slice(0, 110))}${text.length > 110 ? '…' : ''}”</div>
          <div class="block-tips">
            <b>可以这样改：</b>
            <p>直接写明“免费领养，不收取任何费用”；删除价格、押金、运费、分期等词；不要留微信或手机号，所有沟通都通过站内申请完成。</p>
          </div>
          <button class="primary-btn" type="button" data-sheet-close style="width:100%;margin-top:14px;">回去修改文案</button>
        </div>`
    );
  }

  function buildUserCard() {
    const petName = pubPetName.value.trim() || '小可爱';
    const title = pubTitle.value.trim() || `${petName}，正在等一个温暖的家`;
    const desc = pubDesc.value.trim();
    const health = pubHealth.value.trim() || '基础健康状况待进一步确认';
    const speciesMap = { cat: '猫咪', dog: '狗狗', other: '其他' };
    const ageMap = { young: '1 岁内', adult: '1–6 岁', senior: '7 岁+' };
    const medias = publishMedia.map((item) => ({ ...item }));
    const firstIsVideo = medias[0] && (medias[0].type === 'video' || medias[0].type === 'sim-video');
    const certs = visibleCertSlots()
      .filter((slot) => publishCerts[slot.kind])
      .map((slot) => {
        const c = publishCerts[slot.kind];
        return {
          kind: c.kind,
          src: c.src,
          sample: !!c.sample,
          status: 'pending',
          reviewNo: '',
          reviewDate: '',
          issuer: c.sample ? '示例证明 · 发布后由平台审核' : '送养方上传 · 发布后由平台审核',
          date: '',
          note: c.sample ? '示例证明仅用于演示审核流程' : '',
        };
      });

    return {
      id: `mine-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      isUser: true,
      ownerId: APP_ID,
      name: petName,
      title,
      species: publishSeg.species,
      breed: speciesMap[publishSeg.species],
      sex: publishSeg.sex,
      ageLabel: ageMap[publishSeg.age],
      ageGroup: publishSeg.age,
      neutered: publishSeg.neutered === '已绝育' ? true : publishSeg.neutered === '未绝育' ? false : null,
      health,
      district: pubDistrict.value,
      distance: 0.4,
      publisher: '爱心送养人',
      publisherType: 'mine',
      verifySub: '本人发布 · 内容已确认',
      avatarChar: '送',
      avatarTone: 3,
      heat: 128,
      likes: 0,
      favs: 0,
      comments: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      timeLabel: '刚刚',
      mediaType: firstIsVideo ? 'video' : 'gallery',
      duration: firstIsVideo ? '00:18' : '',
      media: medias,
      traits: ['新发布', '待了解'],
      tags: [...publishTags],
      story: desc || '发布者暂时没有写下更多故事，欢迎在评论区提问，或提交申请后进一步了解。',
      personality: '发布者暂未补充，可在评论或申请沟通中进一步了解。',
      conditions: ['西安同城，稳定居住', '全家同意领养', '不遗弃、不转卖', '接受领养后回访'],
      followup: '接受领养后 7 / 30 / 90 天低打扰回访',
      hardConditions: [...publishHard],
      certs,
      special: false,
    };
  }

  function resetPublishForm(keepObjectUrls = false) {
    if (!keepObjectUrls) {
      publishMedia.forEach((item) => {
        if (String(item.src).startsWith('blob:')) {
          try {
            URL.revokeObjectURL(item.src);
          } catch (err) {
            /* noop */
          }
        }
      });
    }
    publishMedia = [];
    publishTags = new Set();
    publishHard = new Set();
    publishCerts = {};
    pendingCertKind = null;
    publishSeg = { species: 'cat', sex: '公', age: 'young', neutered: '已绝育' };
    pubTitle.value = '';
    pubDesc.value = '';
    pubPetName.value = '';
    pubHealth.value = '已驱虫，待接种疫苗';
    pubDistrict.value = '雁塔区';
    clearPublishErrors();
    renderPublishMedia();
    renderTagPicker();
    renderHardPicker();
    syncSegUI();
    renderCertGrid();
    updatePublishChecks();
    try {
      store.removeItem(DRAFT_KEY);
    } catch (err) {
      /* noop */
    }
  }

  function handlePublishSubmit() {
    if (!validatePublish()) return;

    const text = `${pubTitle.value} ${pubDesc.value} ${pubPetName.value} ${pubHealth.value}`;
    const riskyWords = checkTradeRisk(text);
    if (riskyWords.length) {
      openTradeBlockSheet(riskyWords, `${pubTitle.value} ${pubDesc.value}`.trim() || text);
      return;
    }

    const card = buildUserCard();
    userPosts.unshift(card);
    saveState();
    scheduleCertReview(card);

    // 发布成功后重置表单，进入模块并按默认热度排序
    sortMode = 'hot';
    category = 'all';
    filters = { district: 'all', age: 'all', sex: 'all', neutered: 'all', media: 'all' };

    publishOpen = false;
    detailOpen = false;
    moduleOpen = true;
    syncViews();
    resetPublishForm(true);
    renderFeed();

    openSheet(
      'pubSuccess',
      '',
      sheetTop('发布成功') +
        `<div class="sheet-inner">
          <div class="success-wrap" style="padding-top:10px;">
            <div class="pub-success-tag">${icon('check')}已进入「爱心领养」</div>
            <div class="success-icon" style="margin-top:2px;">${icon('check')}</div>
            <h3>${escapeHTML(card.name)}已经可以被看见啦</h3>
            <p>这条内容已带上 ${card.media.length} 个${card.mediaType === 'video' ? '视频' : '图文'}素材、${card.tags.length} 个领养话题和 ${card.hardConditions.length} 项硬性条件，进入「爱心领养」并参与热度排序。</p>
            <div class="pub-review-note" id="pubReviewNote">${icon('clock')} ${card.certs.length} 项健康证明已提交平台审核，通过后展示「平台已核验」</div>
            <div class="success-meta">
              <div><span>初始热度</span><b>${formatNum(card.heat)}（新发布）</b></div>
              <div><span>当前排序</span><b>热度榜 Top ${hotRankMap()[card.id]}</b></div>
              <div><span>已带话题</span><b>${escapeHTML(card.tags.join(' '))}</b></div>
              <div><span>硬性条件</span><b>${escapeHTML(card.hardConditions.map((id) => (HARD_MAP[id] ? HARD_MAP[id].label : id)).join('、'))}</b></div>
            </div>
            <div class="success-actions">
              <button class="primary-btn" id="pubViewCardBtn" type="button">查看我的领养卡</button>
              <button class="btn-secondary" id="pubViewFeedBtn" type="button">去看看它在热度榜的位置</button>
            </div>
          </div>
        </div>`,
      { cardId: card.id }
    );
  }

  function scheduleCertReview(card) {
    if (!Array.isArray(card.certs) || !card.certs.length) return;
    setTimeout(() => {
      const now = new Date();
      const dateLabel = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      card.certs.forEach((cert, index) => {
        if (cert.status !== 'pending') return;
        cert.status = 'verified';
        cert.reviewNo = `PT-2026-${String(Date.now()).slice(-6)}-${index + 1}`;
        cert.reviewDate = dateLabel;
        cert.date = cert.date || dateLabel;
        cert.issuer = cert.sample ? '示例证明 · 平台演示审核' : '送养方上传 · 平台已核验';
      });
      card.updatedAt = Date.now();
      saveState();
      const reviewNote = $('#pubReviewNote');
      if (reviewNote) {
        reviewNote.innerHTML = `${icon('shield')} 平台审核通过：${card.certs.map((c) => c.kind).join('、')}已生效`;
        reviewNote.classList.add('ok');
      }
      if (detailOpen && currentCardId === card.id) {
        const fresh = getCard(card.id);
        if (fresh) renderDetail(fresh);
      }
      showToast('平台审核通过：健康证明已生效');
    }, 2200);
  }

  function aiWriteFromMedia() {
    if (publishMedia.length === 0) {
      setSectionError('media', true);
      secMedia.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast('先添加图片或视频，AI 才能根据素材整理文案');
      return;
    }
    const sampleKey = publishMedia.map((m) => m.sampleKey).find(Boolean);
    const suggestion = AI_SUGGESTIONS[sampleKey] || AI_SUGGESTIONS.generic;

    pubTitle.value = suggestion.title;
    pubDesc.value = suggestion.desc;

    if (suggestion.petName) {
      pubPetName.value = suggestion.petName;
      publishSeg = {
        species: suggestion.species,
        sex: suggestion.sex,
        age: suggestion.age,
        neutered: suggestion.neutered,
      };
      pubDistrict.value = suggestion.district;
      pubHealth.value = suggestion.health;
      suggestion.tags.forEach((tag) => publishTags.add(tag));
    } else {
      suggestion.tags.forEach((tag) => publishTags.add(tag));
    }

    if (Array.isArray(suggestion.hard) && suggestion.hard.length) {
      publishHard = new Set(suggestion.hard.filter((id) => HARD_MAP[id]));
      renderHardPicker();
      if (publishHard.size > 0) clearSectionError('hard');
    }

    syncSegUI();
    renderTagPicker();
    renderHardPicker();
    if (publishTags.size > 0) clearSectionError('tags');
    updatePublishChecks();
    showToast('AI 已整理文案、话题与硬性条件，请确认后再发布');
  }

  /* ------------------------------------------------------------
     事件绑定：列表 & 首页
     ------------------------------------------------------------ */

  $('#statusTime').textContent = (() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  })();

  $('#homeMenuBtn').addEventListener('click', () => showToast('本 demo 聚焦「同城 → 爱心领养」板块'));
  $('#homeSearchBtn').addEventListener('click', () => showToast('搜索功能未展开，试试上方「爱心领养」'));

  $$('.home-tabs button').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.homeTab === '同城') return;
      showToast(`本 demo 聚焦「同城」频道，「${btn.dataset.homeTab}」未展开`);
    });
  });

  $('#subChips').addEventListener('click', (event) => {
    const chip = event.target.closest('.sub-chip');
    if (!chip) return;
    if (chip.id === 'enterAdoptBtn') {
      openModule();
      return;
    }
    showToast(`「${chip.dataset.sub}」是抖音原有板块，本 demo 暂未展开`);
  });

  $('#homeFeed').addEventListener('click', (event) => {
    if (event.target.closest('#homeAdoptCard')) return;
    if (event.target.closest('.rail-avatar') || event.target.closest('.rail-btn')) return;
    showToast('刷到流浪动物内容时，可以直接点卡片申请，或点上方「爱心领养」看看待领养的毛孩子');
  });

  // 视频页里的「爱心领养」卡片：一步直达领养资料填写（背后停在对应宠物详情页）
  const homeAdoptCard = $('#homeAdoptCard');
  if (homeAdoptCard) {
    homeAdoptCard.addEventListener('click', (event) => {
      event.stopPropagation();
      openDetail('xiaoju');
      openApplySheet('xiaoju');
    });
  }

  $('#homeFollowBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    state.homeFollowed = !state.homeFollowed;
    saveState();
    syncHomeUI();
    showToast(state.homeFollowed ? '已关注 @城西小动物日记' : '已取消关注');
  });

  $('#homeLikeBtn').addEventListener('click', (event) => {
    event.stopPropagation();
    state.homeLiked = !state.homeLiked;
    saveState();
    syncHomeUI();
    showToast(state.homeLiked ? '已点赞这条同城作品' : '已取消点赞');
  });

  $$('.rail-btn[data-home-toast]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      showToast(`「${btn.dataset.homeToast}」功能在本 demo 中未展开`);
    });
  });

  $$('.nav-item[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nav = btn.dataset.nav;
      if (nav === '首页') return;
      showToast(`本 demo 聚焦「同城 → 爱心领养」，「${nav}」未展开`);
    });
  });

  $('#homePlusBtn').addEventListener('click', openPlusSheet);
  $('#homeMeBtn').addEventListener('click', () => openProfile('favs'));

  /* ------------------------------------------------------------
     事件绑定：模块页
     ------------------------------------------------------------ */

  $('#moduleBackBtn').addEventListener('click', closeModule);
  $('#dockHomeBtn').addEventListener('click', closeModule);
  $('#dockPublishBtn').addEventListener('click', () => openPublish('module'));
  $('#dockMineBtn').addEventListener('click', () => openProfile('favs'));

  $('#cityBtn').addEventListener('click', () => showToast('当前城市：西安（按 IP 属地自动匹配）'));
  $('#moduleRulesBtn').addEventListener('click', () => openRulesSheet('all'));
  $('#moduleShareBtn').addEventListener('click', () => openShareSheet(null));
  $('#heatRuleBtn').addEventListener('click', () => openRulesSheet('heat'));
  $('#heatRuleBtn').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openRulesSheet('heat');
    }
  });

  sortTabs.addEventListener('click', (event) => {
    const btn = event.target.closest('.sort-tab');
    if (!btn) return;
    sortMode = btn.dataset.sort;
    renderFeed();
    scrollToListStart();
  });

  catScroll.addEventListener('click', (event) => {
    const btn = event.target.closest('.cat-chip');
    if (!btn) return;
    category = btn.dataset.cat;
    renderFeed();
    scrollToListStart();
  });

  filterBtn.addEventListener('click', openFilterSheet);

  adoptList.addEventListener('click', (event) => {
    const emptyReset = event.target.closest('[data-reset-filters]');
    if (emptyReset) {
      resetAllFilters();
      return;
    }
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      event.stopPropagation();
      const id = actionBtn.dataset.id;
      if (actionBtn.dataset.action === 'like') toggleLike(id, actionBtn);
      else if (actionBtn.dataset.action === 'fav') toggleFav(id);
      else if (actionBtn.dataset.action === 'comment') openCommentsSheet(id);
      return;
    }
    const cardEl = event.target.closest('.pet-card');
    if (cardEl) openDetail(cardEl.dataset.id);
  });

  adoptList.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!event.target.classList.contains('pet-card')) return;
    event.preventDefault();
    openDetail(event.target.dataset.id);
  });

  /* ------------------------------------------------------------
     事件绑定：详情页
     ------------------------------------------------------------ */

  $('#detailBackBtn').addEventListener('click', closeDetail);
  $('#detailShareBtn').addEventListener('click', () => openShareSheet(currentCardId));

  videoPlayBig.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleSimVideo();
  });

  detailMedia.addEventListener('click', (event) => {
    if (detailMedia.dataset.mode === 'sim-video') {
      if (event.target.closest('#videoPlayBig')) return;
      toggleSimVideo();
    }
  });

  mediaTrack.addEventListener('scroll', () => {
    if (detailMedia.dataset.mode !== 'gallery' || !currentCardId) return;
    const card = getCard(currentCardId);
    if (!card) return;
    const width = mediaTrack.clientWidth || 1;
    const index = Math.max(0, Math.min(card.media.length - 1, Math.round(mediaTrack.scrollLeft / width)));
    mediaCount.textContent = card.media.length > 1 ? `${index + 1}/${card.media.length}` : '';
  });

  detailBar.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-detail-action]');
    if (!btn || !currentCardId) return;
    const action = btn.dataset.detailAction;
    if (action === 'like') toggleLike(currentCardId);
    else if (action === 'fav') toggleFav(currentCardId);
    else if (action === 'comment') openCommentsSheet(currentCardId);
    else if (action === 'apply') {
      const app = applicationFor(currentCardId);
      if (app && app.screening && app.screening.passed) openChat(app.id);
      else openApplySheet(currentCardId);
    } else if (action === 'mine') showToast('这是你发布的领养信息，暂不支持向自己申请');
    else if (action === 'inbox') openProfile('received');
  });

  detailBody.addEventListener('click', (event) => {
    const actionEl = event.target.closest('[data-detail-action]');
    if (!actionEl || !currentCardId) return;
    const action = actionEl.dataset.detailAction;
    if (action === 'follow') toggleFollow(currentCardId);
    else if (action === 'rules') openRulesSheet('all');
    else if (action === 'cert') openCertSheet(currentCardId, Number(actionEl.dataset.certIndex));
  });

  /* ------------------------------------------------------------
     事件绑定：发布页
     ------------------------------------------------------------ */

  $('#publishBackBtn').addEventListener('click', closePublish);
  $('#saveDraftBtn').addEventListener('click', saveDraft);
  $('#publishSubmitBtn').addEventListener('click', handlePublishSubmit);
  $('#aiWriteBtn').addEventListener('click', aiWriteFromMedia);

  publishMediaGrid.addEventListener('click', (event) => {
    const removeBtn = event.target.closest('[data-remove-media]');
    if (removeBtn) {
      removePublishMedia(Number(removeBtn.dataset.removeMedia));
      return;
    }
    if (event.target.closest('#mediaAddBtn')) openPickSheet('pubMedia');
  });

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    if (!files.length) return;
    const room = 9 - publishMedia.length;
    if (room <= 0) {
      showToast('最多添加 9 个图片或视频素材');
      fileInput.value = '';
      return;
    }
    let added = 0;
    let skipped = 0;
    for (const file of files.slice(0, room)) {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) {
        skipped += 1;
        continue;
      }
      let src = '';
      if (isImage) {
        // 图片压缩成 dataURL：本机刷新、对方设备都能显示
        try {
          src = await compressImageFile(file, 900);
        } catch (err) {
          src = URL.createObjectURL(file);
        }
      } else {
        // 真实视频体积太大，跨设备演示请用下方示例视频（assets 路径两端通用）
        src = URL.createObjectURL(file);
      }
      publishMedia.push({
        id: `pm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: isVideo ? 'video' : 'image',
        src,
        name: file.name,
      });
      added += 1;
    }
    fileInput.value = '';
    if (added > 0) {
      renderPublishMedia();
      clearSectionError('media');
      updatePublishChecks();
      showToast(files.length > room ? `最多 9 个素材，已添加 ${added} 个` : `已添加 ${added} 个素材`);
    } else {
      showToast('仅支持图片或视频文件');
    }
    if (skipped > 0 && added === 0) {
      showToast('仅支持图片或视频文件');
    }
  });

  if (samplePickBtn) samplePickBtn.addEventListener('click', () => openPickSheet('pubMedia'));

  tagPicker.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-tag]');
    if (!btn) return;
    togglePublishTag(btn.dataset.tag);
  });

  hardPicker.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-hard]');
    if (!btn) return;
    togglePublishHard(btn.dataset.hard);
  });

  certGrid.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-cert-remove]');
    if (remove) {
      removeCert(remove.dataset.certRemove);
      return;
    }
    const add = event.target.closest('[data-cert-add]');
    if (add) {
      pendingCertKind = add.dataset.certAdd;
      certFileInput.click();
    }
  });

  certFileInput.addEventListener('change', async () => {
    const file = certFileInput.files && certFileInput.files[0];
    certFileInput.value = '';
    const kind = pendingCertKind;
    pendingCertKind = null;
    if (!file || !kind) return;
    if (!file.type.startsWith('image/')) {
      showToast('证明请上传图片文件');
      return;
    }
    try {
      const src = await compressImageFile(file, 1000);
      publishCerts[kind] = { kind, src, sample: false };
      renderCertGrid();
      clearSectionError('certs');
      updatePublishChecks();
      showToast(`已添加${kind}，发布后由平台审核`);
    } catch (err) {
      showToast('图片读取失败，请换一张试试');
    }
  });

  const certSampleBtn = $('#certSampleBtn');
  if (certSampleBtn) certSampleBtn.addEventListener('click', () => openPickSheet('pubCert'));

  [
    ['segSpecies', 'species'],
    ['segSex', 'sex'],
    ['segAge', 'age'],
    ['segNeutered', 'neutered'],
  ].forEach(([id, key]) => {
    const wrap = document.getElementById(id);
    if (!wrap) return;
    wrap.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-v]');
      if (!btn) return;
      publishSeg[key] = btn.dataset.v;
      syncSegUI();
    });
  });

  /* ------------------------------------------------------------
     事件绑定：私聊
     ------------------------------------------------------------ */

  $('#chatBackBtn').addEventListener('click', closeChat);
  $('#chatCardBtn').addEventListener('click', () => {
    const app = findApplication(currentChatAppId);
    if (!app) return;
    const cardId = app.cardId;
    closeChat();
    if (detailOpen && currentCardId === cardId) return;
    openDetail(cardId);
  });
  $('#chatPrivacyBtn').addEventListener('click', openPrivacySheet);
  $('#chatPhotoBtn').addEventListener('click', () => openPickSheet('chat'));

  chatForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = chatInput.value;
    if (CHAT_RISK_RE.test(value)) {
      showToast('为保护隐私与资金安全，站内聊天不能发送联系方式、二维码或转账信息');
      return;
    }
    chatInput.value = '';
    sendChatText(value);
    chatInput.focus();
  });

  chatQuick.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-chat-quick]');
    if (!btn) return;
    handleChatQuick(btn.dataset.chatQuick);
  });

  chatScroll.addEventListener('click', (event) => {
    const fuBtn = event.target.closest('[data-chat-fu]');
    if (fuBtn) {
      handleFollowupAction(fuBtn.dataset.chatFu, Number(fuBtn.dataset.msgIndex));
      return;
    }
    const btn = event.target.closest('[data-chat-meet]');
    if (!btn) return;
    handleMeetupAction(btn.dataset.chatMeet, Number(btn.dataset.msgIndex));
  });

  pickFileInput.addEventListener('change', async () => {
    const files = Array.from(pickFileInput.files || []);
    pickFileInput.value = '';
    if (!files.length) return;
    const kind = pickKind;
    const images = files.filter((file) => file.type.startsWith('image/'));
    if (!images.length) {
      showToast('请选择图片文件');
      return;
    }

    if (kind === 'chat') {
      const srcs = [];
      for (const file of images.slice(0, 6)) {
        try {
          srcs.push(await compressImageFile(file, 860));
        } catch (err) {
          /* skip */
        }
      }
      if (!srcs.length) {
        showToast('图片读取失败，请换一张试试');
        return;
      }
      closeSheet();
      sendChatImages(srcs, true);
      return;
    }

    if (kind === 'applyHome') {
      if (!currentApply) return;
      const photos = currentApply.data.homePhotos;
      const room = 3 - photos.length;
      if (room <= 0) {
        showToast('最多添加 3 张住家环境照片');
        return;
      }
      let added = 0;
      for (const file of images.slice(0, room)) {
        try {
          photos.push(await compressImageFile(file, 760));
          added += 1;
        } catch (err) {
          /* skip */
        }
      }
      closeSheet(); // 返回申请表单并刷新照片网格
      if (added > 0) showToast(`已添加 ${added} 张照片，仅送养方可见`);
      else showToast('图片读取失败，请换一张试试');
      return;
    }

    if (kind === 'pubMedia') {
      let added = 0;
      for (const file of images) {
        if (publishMedia.length >= 9) break;
        try {
          const src = await compressImageFile(file, 900);
          if (addPublishMedia({ type: 'image', src, name: file.name })) added += 1;
        } catch (err) {
          /* skip */
        }
      }
      if (added > 0) {
        closeSheet();
        showToast(`已添加 ${added} 张图片`);
      } else {
        showToast('图片读取失败，请换一张试试');
      }
      return;
    }

    if (kind === 'pubCert') {
      const slots = visibleCertSlots().filter((slot) => !publishCerts[slot.kind]);
      if (!slots.length) {
        showToast('证明都已添加，可以点发布页的证明卡片替换');
        return;
      }
      let index = 0;
      for (const file of images) {
        if (index >= slots.length) break;
        try {
          const src = await compressImageFile(file, 1000);
          publishCerts[slots[index].kind] = { kind: slots[index].kind, src, sample: false };
          index += 1;
        } catch (err) {
          /* skip */
        }
      }
      if (index > 0) {
        closeSheet();
        renderCertGrid();
        clearSectionError('certs');
        updatePublishChecks();
        showToast(`已添加 ${index} 张证明，发布后由平台审核`);
      } else {
        showToast('图片读取失败，请换一张试试');
      }
    }
  });

  /* ------------------------------------------------------------
     事件绑定：弹层
     ------------------------------------------------------------ */

  sheetBackdrop.addEventListener('click', closeSheet);

  sheet.addEventListener('click', (event) => {
    if (event.target.closest('[data-sheet-close]')) {
      closeSheet();
      return;
    }

    if (sheetType === 'pick') {
      const tile = event.target.closest('[data-pick-index]');
      if (tile) {
        if (tile.disabled) return;
        const index = Number(tile.dataset.pickIndex);
        if (pickSelected.has(index)) pickSelected.delete(index);
        else pickSelected.add(index);
        refreshPickUI();
        return;
      }
      if (event.target.closest('#pickUploadBtn')) {
        if (pickKind === 'pubCert' && !visibleCertSlots().some((s) => !publishCerts[s.kind])) {
          showToast('证明都已添加，可以点发布页的证明卡片替换');
          return;
        }
        pickFileInput.click();
        return;
      }
      if (event.target.closest('#pickConfirmBtn')) {
        confirmPick();
        return;
      }
      return;
    }

    if (sheetType === 'followupInfo' || sheetType === 'followupResult') {
      const pick = event.target.closest('[data-fu-pick]');
      if (pick && followupDraft) {
        const field = pick.dataset.fuPick;
        followupDraft[field] = pick.dataset.fuVal;
        const group = pick.closest('.fu-chips');
        if (group) group.querySelectorAll('.fu-chip').forEach((b) => b.classList.toggle('on', b === pick));
        if (field === 'level') {
          const hint = $('#fuResultHint');
          if (hint) {
            hint.innerHTML =
              pick.dataset.fuVal === 'good'
                ? `${icon('info')} 选择「适应良好」后，本次回访确认通过，平台会生成已确认回访记录。`
                : `${icon('info')} 选择「需要跟进」后，本次回访顺延 14 天，平台会记录并约定二次回访。`;
          }
        }
        return;
      }
      if (event.target.closest('#fuInfoSubmit')) {
        submitFollowupInfo();
        return;
      }
      if (event.target.closest('#fuResultSubmit')) {
        submitFollowupResult();
        return;
      }
      return;
    }

    const plusOpt = event.target.closest('[data-plus]');
    if (plusOpt) {
      const kind = plusOpt.dataset.plus;
      closeSheet();
      if (kind === 'adopt') openPublish('home');
      else showToast('普通日常作品不会进入「爱心领养」');
      return;
    }

    const filterOpt = event.target.closest('[data-fkey]');
    if (filterOpt && sheetType === 'filter') {
      draftFilters[filterOpt.dataset.fkey] = filterOpt.dataset.fval;
      setSheetHtml(filterSheetHTML());
      return;
    }

    if (event.target.closest('#filterResetBtn')) {
      draftFilters = { district: 'all', age: 'all', sex: 'all', neutered: 'all', media: 'all' };
      setSheetHtml(filterSheetHTML());
      return;
    }

    if (event.target.closest('#filterApplyBtn')) {
      applyFilters();
      return;
    }

    if (event.target.closest('#commentSendBtn')) {
      submitComment();
      return;
    }

    const profileTab = event.target.closest('[data-profile-tab]');
    if (profileTab) {
      sheetMeta.tab = profileTab.dataset.profileTab;
      if (sheetMeta.tab === 'received') {
        unreadReceived.clear();
        updateSyncBanner();
      }
      renderProfileInner();
      return;
    }

    const openCard = event.target.closest('[data-open-card]');
    if (openCard) {
      const id = openCard.dataset.openCard;
      closeSheet();
      openDetail(id);
      return;
    }

    const shareOpt = event.target.closest('[data-share]');
    if (shareOpt) {
      const kind = shareOpt.dataset.share;
      const text = sheetMeta.copyText || '';
      if (kind === 'copy') {
        const ok = copyText(text);
        closeSheet();
        showToast(ok ? '分享文案已复制' : '已尝试复制，若未生效请手动选择文案复制');
      } else if (kind === 'poster') {
        closeSheet();
        showToast('演示环境：已模拟生成分享海报');
      } else {
        closeSheet();
        showToast(`演示环境：已模拟分享到${kind === 'wechat' ? '微信好友' : '朋友圈'}`);
      }
      return;
    }

    const openReceivedRow = event.target.closest('[data-open-received]');
    if (openReceivedRow) {
      openReceivedSheet(openReceivedRow.dataset.openReceived);
      return;
    }

    if (event.target.closest('#receivedEnterChat')) {
      const appId = sheetMeta.appId;
      const app = findApplication(appId);
      closeSheet();
      if (app) openChat(app.id);
      return;
    }

    const openApplyRow = event.target.closest('[data-open-apply]');
    if (openApplyRow) {
      const app = findApplication(openApplyRow.dataset.openApply);
      if (!app) return;
      closeSheet();
      if (app.screening && app.screening.passed) openChat(app.id);
      else openApplySheet(app.cardId);
      return;
    }

    if (sheetType === 'apply' && currentApply) {
      if (event.target.closest('#applySubmitBtn')) {
        submitApplication();
        return;
      }
      if (event.target.closest('#applyModifyBtn')) {
        currentApply.step = 'form';
        renderApplyStep();
        const inner = $('.sheet-inner', sheet);
        if (inner) inner.scrollTop = 0;
        return;
      }
      if (event.target.closest('#applyEnterChatBtn')) {
        const app = currentApply.existing;
        if (app) openChat(app.id);
        return;
      }
      if (event.target.closest('#applyPhotoAdd')) {
        openPickSheet('applyHome');
        return;
      }
      const removePhoto = event.target.closest('[data-apply-photo-remove]');
      if (removePhoto) {
        const index = Number(removePhoto.dataset.applyPhotoRemove);
        currentApply.data.homePhotos.splice(index, 1);
        refreshApplyPhotoGrid();
        return;
      }
    }

    if (event.target.closest('#applyViewAppsBtn')) {
      closeSheet();
      openProfile('applications');
      return;
    }

    if (event.target.closest('#applyKeepBrowsingBtn')) {
      closeSheet();
      if (detailOpen) {
        detailOpen = false;
        stopDetailVideo();
        syncViews();
      }
      return;
    }

    if (event.target.closest('#pubViewCardBtn')) {
      const id = sheetMeta.cardId;
      closeSheet();
      openDetail(id);
      return;
    }

    if (event.target.closest('#pubViewFeedBtn')) {
      const id = sheetMeta.cardId;
      closeSheet();
      // 等底部弹层收起后，滚动到新发布卡片在热度榜里的实际位置
      setTimeout(() => scrollToCard(id), 120);
      return;
    }
  });

  sheet.addEventListener('keydown', (event) => {
    if (event.target.id === 'commentInput' && event.key === 'Enter') {
      event.preventDefault();
      submitComment();
      return;
    }
    if (event.target.id === 'applyName' && event.key === 'Enter') {
      event.preventDefault();
      submitApplication();
      return;
    }
    if (
      sheetType === 'profile' &&
      event.target.closest('[data-open-card], [data-open-apply], [data-open-received]') &&
      (event.key === 'Enter' || event.key === ' ')
    ) {
      event.preventDefault();
      event.target.closest('[data-open-card], [data-open-apply], [data-open-received]').click();
    }
  });

  sheet.addEventListener('change', async (event) => {
    if (!event.target || event.target.id !== 'applyPhotoInput' || !currentApply) return;
    const input = event.target;
    const files = Array.from(input.files || []);
    input.value = '';
    if (!files.length) return;
    const room = 3 - currentApply.data.homePhotos.length;
    if (room <= 0) {
      showToast('最多上传 3 张住家环境照片');
      return;
    }
    let added = 0;
    for (const file of files.slice(0, room)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const src = await compressImageFile(file, 760);
        currentApply.data.homePhotos.push(src);
        added += 1;
      } catch (err) {
        /* skip */
      }
    }
    refreshApplyPhotoGrid();
    if (added > 0) showToast(`已添加 ${added} 张照片，仅送养方可见`);
    else showToast('仅支持图片文件');
  });

  function scrollToCard(cardId) {
    const cardEl = $(`.pet-card[data-id="${CSS.escape(cardId)}"]`, adoptList);
    if (!cardEl) return;
    const sr = moduleScroll.getBoundingClientRect();
    const cr = cardEl.getBoundingClientRect();
    const target = moduleScroll.scrollTop + (cr.top - sr.top) - 104;
    moduleScroll.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    cardEl.style.animationDelay = '0ms';
    cardEl.classList.remove('just-published');
    void cardEl.offsetWidth;
    cardEl.classList.add('just-published');
  }

  /* ------------------------------------------------------------
     双人实时演示：跨窗口 / 跨设备同步
     ------------------------------------------------------------ */

  const syncRoomInput = $('#syncRoomInput');
  const syncApplyBtn = $('#syncApplyBtn');
  const syncStatusEl = $('#syncStatus');
  const syncDotEl = $('#syncDot');
  const syncBannerEl = $('#syncBanner');
  const statusSyncEl = $('#statusSync');
  const statusSyncTextEl = $('#statusSyncText');

  const SYNC = {
    ready: false,
    room: '',
    bc: null,
    mq: null,
    mqConnected: false,
    suppress: false,
    lastSent: '',
    timer: 0,
  };

  const unreadReceived = new Set(); // 已到达、送养方还没查看的申请
  const pendingNewPosts = []; // 刚收到、还没点开的新领养信息

  function sanitizeRoom(value) {
    const cleaned = String(value || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24);
    return cleaned || DEFAULT_ROOM;
  }

  function readRoom() {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromQuery = (params.get('room') || '').trim();
      if (fromQuery) return sanitizeRoom(fromQuery);
    } catch (err) {
      /* noop */
    }
    try {
      const saved = (store.getItem(ROOM_KEY) || '').trim();
      if (saved) return sanitizeRoom(saved);
    } catch (err) {
      /* noop */
    }
    return DEFAULT_ROOM;
  }

  function syncTopic() {
    return `adopt-v1/${SYNC.room}/snap`;
  }

  const PILL_STATE_TEXT = { on: '已联机', connecting: '连接中', waiting: '等待组员', off: '未联机' };

  function paintScreenPill(which, state) {
    const pill = which === 'peer' ? $('#screenPillPeer') : $('#screenPillMine');
    if (!pill) return;
    const key = PILL_STATE_TEXT[state] ? state : 'off';
    pill.dataset.state = key;
    const label = pill.querySelector('b');
    if (label) label.textContent = PILL_STATE_TEXT[key];
  }

  // 手机状态栏中间的小胶囊：让组员在自己手机上也能一眼确认「房间号 + 是否联上」
  function paintStatusChip(state) {
    if (!statusSyncEl) return;
    const key = state === 'on' ? 'on' : state === 'connecting' ? 'connecting' : 'off';
    if (statusSyncEl.dataset.state !== key) statusSyncEl.dataset.state = key;
    const label = key === 'on' ? `${SYNC.room} 已联机` : key === 'connecting' ? '联机中…' : '未联机';
    if (statusSyncTextEl && statusSyncTextEl.textContent !== label) statusSyncTextEl.textContent = label;
  }

  let lastSyncToastState = '';

  function setSyncUI(state, text) {
    if (syncStatusEl) syncStatusEl.textContent = text;
    if (syncDotEl) syncDotEl.dataset.state = state;
    paintScreenPill('mine', state);
    paintStatusChip(state);
    // 手机端（看不到左侧面板）用轻提示告知联机结果，组员才知道自己有没有进房间
    if (!IS_EMBED && window.innerWidth <= 1120) {
      const label = text || '';
      if (state === 'on' && lastSyncToastState !== 'on') {
        showToast(`已联机 · 房间 ${SYNC.room}`, 2600);
      } else if (state === 'off' && label.indexOf('仅同机') !== -1) {
        showToast('联机组件未加载，请刷新页面', 3200);
      } else if (state === 'off' && lastSyncToastState === 'on') {
        showToast('联机断开，正在重连…', 2600);
      }
    }
    lastSyncToastState = state;
    if (IS_EMBED && window.parent && window.parent !== window) {
      try {
        window.parent.postMessage(
          { type: 'adopt-peer-status', state, text: syncStatusEl ? syncStatusEl.textContent : text, room: SYNC.room },
          '*'
        );
      } catch (err) {
        /* noop */
      }
    }
  }

  function buildSnapshot() {
    return {
      kind: 'snapshot',
      from: APP_ID,
      room: SYNC.room,
      sentAt: Date.now(),
      posts: userPosts.map((card) => ({ ...card })),
      // 只广播已通过 AI 初筛的申请：被拦截的申请不会转交给送养方
      apps: state.applications.filter((app) => app.screening && app.screening.passed),
    };
  }

  // 稳定序列化（按字段名排序、按 id 排序），避免两端 JSON 字段顺序不同造成“假不同”而互相反复补发
  function canonicalJSON(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJSON).join(',') + ']';
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ':' + canonicalJSON(value[key]))
        .join(',') +
      '}'
    );
  }

  function sortedById(list) {
    return (Array.isArray(list) ? list : [])
      .slice()
      .sort((a, b) => String((a && a.id) || '').localeCompare(String((b && b.id) || '')));
  }

  function snapshotSignature(snap) {
    return canonicalJSON({
      posts: sortedById(snap && snap.posts),
      apps: sortedById(snap && snap.apps),
    });
  }

  function scheduleSync() {
    if (!SYNC.ready || SYNC.suppress) return;
    clearTimeout(SYNC.timer);
    SYNC.timer = setTimeout(flushSync, 60);
  }

  function flushSync() {
    if (!SYNC.ready) return;
    const snap = buildSnapshot();
    const signature = snapshotSignature(snap);
    if (signature === SYNC.lastSent) return;
    SYNC.lastSent = signature;
    try {
      store.setItem(POSTS_KEY, JSON.stringify(userPosts));
    } catch (err) {
      /* noop */
    }
    broadcastSync(snap);
  }

  function broadcastSync(snap) {
    const payload = JSON.stringify(snap);
    try {
      if (SYNC.bc) SYNC.bc.postMessage(snap);
    } catch (err) {
      /* noop */
    }
    try {
      store.setItem(PING_KEY, JSON.stringify({ room: SYNC.room, payload, t: Date.now() }));
    } catch (err) {
      /* noop */
    }
    if (SYNC.mq && SYNC.mqConnected) {
      try {
        SYNC.mq.publish(syncTopic(), payload, { qos: 0 });
      } catch (err) {
        /* noop */
      }
    }
  }

  function handleIncoming(snap) {
    if (!snap || snap.room !== SYNC.room || snap.from === APP_ID) return;
    if (snap.kind === 'reset') {
      // 对端点了“重新开始演示”：本机也清空后刷新
      try {
        store
          .demoKeys()
          .filter((k) => k !== ROOM_KEY)
          .forEach((k) => store.removeItem(k));
      } catch (err) {
        /* noop */
      }
      window.location.reload();
      return;
    }
    applySnapshot(snap);
    // 对方刚加入 / 刚重连，手里数据比本机少：把本机快照补发一次，让对方补齐
    const localSnap = buildSnapshot();
    const localSig = snapshotSignature(localSnap);
    if (localSig !== snapshotSignature(snap) && Date.now() - (SYNC.resendAt || 0) > 400) {
      SYNC.resendAt = Date.now();
      SYNC.lastSent = localSig;
      broadcastSync(localSnap);
    }
  }

  function applySnapshot(snap) {
    const notices = [];
    let changed = false;

    (Array.isArray(snap.posts) ? snap.posts : []).forEach((rp) => {
      if (!rp || !rp.id) return;
      const local = userPosts.find((p) => p.id === rp.id);
      if (!local) {
        const card = { ...rp };
        userPosts.push(card);
        changed = true;
        if (card.ownerId !== APP_ID) {
          pendingNewPosts.push(card.id);
          notices.push({ type: 'post', card });
        }
      } else {
        const remoteTs = rp.updatedAt || rp.createdAt || 0;
        const localTs = local.updatedAt || local.createdAt || 0;
        if (remoteTs > localTs) {
          Object.assign(local, rp);
          changed = true;
          notices.push({ type: 'refreshDetail', card: local });
        }
      }
    });

    (Array.isArray(snap.apps) ? snap.apps : []).forEach((ra) => {
      if (!ra || !ra.id || !ra.screening || !ra.screening.passed) return;
      const local = state.applications.find((a) => a.id === ra.id);
      if (!local) {
        state.applications.push(ra);
        changed = true;
        if (ra.ownerId === APP_ID && ra.applicantId !== APP_ID) {
          unreadReceived.add(ra.id);
          notices.push({ type: 'received', app: ra });
        }
      } else {
        const prevChatLen = Array.isArray(local.chat) ? local.chat.length : 0;
        if ((ra.updatedAt || 0) > (local.updatedAt || 0)) {
          Object.assign(local, ra);
          changed = true;
          const chat = Array.isArray(local.chat) ? local.chat : [];
          if (chat.length > prevChatLen) {
            const last = chat[chat.length - 1];
            if (last) notices.push({ type: 'message', app: local, msg: last });
          }
        }
      }
    });

    if (!changed) return;
    try {
      store.setItem(POSTS_KEY, JSON.stringify(userPosts));
    } catch (err) {
      /* noop */
    }
    SYNC.suppress = true;
    try {
      saveState();
    } finally {
      SYNC.suppress = false;
    }
    refreshAfterSync();
    notices.forEach(handleSyncNotice);
  }

  function handleSyncNotice(n) {
    if (n.type === 'post') {
      showToast(`收到新的领养信息：${n.card.name}，快去看看吧`, 3800);
      return;
    }
    if (n.type === 'received') {
      showToast(`收到新的领养申请：${n.app.name || '申请人'} 已通过 AI 初筛`, 4200);
      return;
    }
    if (n.type === 'message') {
      if (chatOpen && currentChatAppId === n.app.id) return;
      const m = n.msg || {};
      if (m.from === 'system') {
        if (m.notify && m.text) showToast(m.text, 4200);
        return;
      }
      const fromOwner = m.from === 'owner';
      const who = fromOwner ? '送养方' : n.app.name || '申请人';
      const text =
        m.type === 'text'
          ? m.text
          : m.type === 'image'
          ? '[发来一张照片]'
          : m.type === 'followup'
          ? '发来了领养回访约定卡片'
          : '发来了见面邀请';
      showToast(`${who}：${text}`, 3800);
      return;
    }
    if (n.type === 'refreshDetail') {
      if (detailOpen && currentCardId === n.card.id) {
        const fresh = getCard(n.card.id);
        if (fresh) renderDetail(fresh);
      }
    }
  }

  function refreshAfterSync() {
    renderFeed();
    if (detailOpen && currentCardId) {
      const card = getCard(currentCardId);
      if (card) refreshDetailBar();
    }
    if (chatOpen) {
      const app = findApplication(currentChatAppId);
      if (app) renderChat();
    }
    if (sheetType === 'profile') renderProfileInner();
    if (sheetType === 'received' && sheetMeta.appId) {
      const app = findApplication(sheetMeta.appId);
      if (app) renderReceivedSheet(app);
    }
  }

  function updateSyncBanner() {
    if (!syncBannerEl) return;
    const items = [];
    const postId = pendingNewPosts.find((id) => !!getCard(id));
    if (postId) {
      const card = getCard(postId);
      items.push(
        `<button class="sb-item sb-post" type="button" data-sync-banner="post" data-id="${escapeHTML(card.id)}">${icon(
          'paw',
          'fill'
        )}<span>新领养信息：<b>${escapeHTML(card.name)}</b> 正在等待领养</span><em>查看</em></button>`
      );
    }
    const recList = receivedApplications().filter((a) => unreadReceived.has(a.id));
    if (recList.length) {
      items.push(
        `<button class="sb-item sb-recv" type="button" data-sync-banner="received">${icon(
          'users'
        )}<span>收到 ${recList.length} 份领养申请（已通过 AI 初筛）</span><em>去查看</em></button>`
      );
    }
    if (!items.length) {
      syncBannerEl.hidden = true;
      syncBannerEl.innerHTML = '';
      return;
    }
    syncBannerEl.hidden = false;
    syncBannerEl.innerHTML = items.join('');
  }

  function connectMqtt() {
    disconnectMqtt();
    if (!window.mqtt) {
      setSyncUI('off', '未联机 · 仅同机窗口同步');
      return;
    }
    setSyncUI('connecting', '连接中…');
    try {
      const client = window.mqtt.connect(MQTT_URL, {
        clientId: 'adopt_' + Math.random().toString(16).slice(2, 10),
        connectTimeout: 8000,
        reconnectPeriod: 4000,
        clean: true,
        keepalive: 30,
      });
      SYNC.mq = client;
      client.on('connect', () => {
        if (SYNC.mq !== client) return;
        SYNC.mqConnected = true;
        client.subscribe(syncTopic(), { qos: 0 }, () => {
          if (SYNC.mq !== client) return;
          setSyncUI('on', `已联机 · ${SYNC.room}`);
        });
        client.subscribe(mirrorReqTopic(), { qos: 0 });
        SYNC.lastSent = '';
        scheduleSync();
        // 连接/重连后主动广播一次当前画面；并响应右侧镜像屏的“请求画面”
        mirrorLastHTML = '';
        scheduleMirror(true);
      });
      client.on('message', (topic, payload) => {
        if (SYNC.mq !== client) return;
        if (topic === mirrorReqTopic()) {
          scheduleMirror(true);
          return;
        }
        if (topic !== syncTopic()) return;
        try {
          handleIncoming(JSON.parse(payload.toString()));
        } catch (err) {
          /* noop */
        }
      });
      client.on('reconnect', () => {
        if (SYNC.mq !== client) return;
        SYNC.mqConnected = false;
        setSyncUI('connecting', '重连中…');
      });
      client.on('close', () => {
        if (SYNC.mq !== client) return;
        SYNC.mqConnected = false;
        setSyncUI('off', '未联机（同机窗口仍可同步）');
      });
      client.on('error', () => {
        /* 连接错误由 reconnect / close 统一提示 */
      });
    } catch (err) {
      setSyncUI('off', '未联机（同机窗口仍可同步）');
    }
  }

  function disconnectMqtt() {
    if (!SYNC.mq) return;
    const old = SYNC.mq;
    SYNC.mq = null;
    SYNC.mqConnected = false;
    try {
      if (old.removeAllListeners) old.removeAllListeners();
      old.end(true);
    } catch (err) {
      /* noop */
    }
  }

  function setSyncRoom(room) {
    SYNC.room = sanitizeRoom(room);
    try {
      store.setItem(ROOM_KEY, SYNC.room);
    } catch (err) {
      /* noop */
    }
    if (syncRoomInput) syncRoomInput.value = SYNC.room;
    try {
      if (SYNC.bc) SYNC.bc.close();
    } catch (err) {
      /* noop */
    }
    SYNC.bc = null;
    try {
      if (!IS_EMBED && 'BroadcastChannel' in window) {
        SYNC.bc = new BroadcastChannel('adopt-sync-' + SYNC.room);
        SYNC.bc.onmessage = (ev) => {
          try {
            handleIncoming(typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data);
          } catch (err) {
            /* noop */
          }
        };
      }
    } catch (err) {
      /* noop */
    }
    SYNC.lastSent = '';
    mirrorLastHTML = '';
    connectMqtt();
  }

  /* ------------------------------------------------------------
     双屏舞台：中间屏（本页面）负责操控，右侧屏（iframe）是组员的手机
     ------------------------------------------------------------ */

  let peerFrameEl = null;
  let peerFrameLoaded = false;
  let peerMirrorSrc = '';

  // 右侧屏只是一个“实时画面”查看器：加载 mirror.html，显示房间里另一台设备广播的屏幕
  function notifyPeerRoom(room) {
    if (IS_EMBED || !peerFrameLoaded || !peerFrameEl) return;
    const next = 'mirror.html?room=' + encodeURIComponent(room) + '&ignore=' + encodeURIComponent(APP_ID);
    if (peerMirrorSrc === next) return;
    peerMirrorSrc = next;
    paintScreenPill('peer', 'waiting');
    try {
      peerFrameEl.src = next;
    } catch (err) {
      /* noop */
    }
  }

  function layoutDevices() {
    if (IS_EMBED) return;
    const stage = $('.stage');
    const area = $('#devicesArea');
    const devices = $('#devices');
    const peerCol = $('#peerCol');
    if (!stage || !area || !devices) return;
    const wide = window.matchMedia('(min-width: 1121px)').matches;
    if (peerCol) peerCol.classList.toggle('is-off', !wide);
    if (!wide) {
      area.style.width = '';
      area.style.height = '';
      devices.style.transform = '';
      return;
    }
    ensurePeerFrame();
    devices.style.transform = 'none';
    const nw = devices.offsetWidth;
    const nh = devices.offsetHeight;
    const panel = $('.demo-panel', stage);
    const panelW = panel && getComputedStyle(panel).display !== 'none' ? panel.offsetWidth : 0;
    const cs = getComputedStyle(stage);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const gap = parseFloat(cs.columnGap) || 44;
    const availW = stage.clientWidth - padX - panelW - gap;
    const availH = window.innerHeight - 28;
    const scale = Math.max(0.42, Math.min(1.06, availW / nw, availH / nh));
    devices.style.transform = `scale(${scale})`;
    area.style.width = Math.round(nw * scale) + 'px';
    area.style.height = Math.round(nh * scale) + 'px';
  }

  function ensurePeerFrame() {
    if (IS_EMBED) return;
    if (!peerFrameEl) peerFrameEl = $('#peerFrame');
    if (!peerFrameEl || peerFrameLoaded) return;
    peerFrameLoaded = true;
    notifyPeerRoom(SYNC.room || readRoom());
  }

  function setupDualScreen() {
    if (IS_EMBED) return;
    window.addEventListener('resize', layoutDevices);
    try {
      const mq = window.matchMedia('(min-width: 1121px)');
      if (mq.addEventListener) mq.addEventListener('change', layoutDevices);
    } catch (err) {
      /* noop */
    }
    window.addEventListener('message', (ev) => {
      if (!peerFrameEl || !peerFrameEl.contentWindow || ev.source !== peerFrameEl.contentWindow) return;
      const data = ev.data;
      if (!data || data.type !== 'adopt-peer-status') return;
      paintScreenPill('peer', data.state);
    });
    layoutDevices();
    // 右侧屏刚开始加载时可能已经错过一次 room 通知，稍后再补一次
    setTimeout(() => notifyPeerRoom(SYNC.room || readRoom()), 1500);
  }

  // 组员屏（iframe 内）：接收主页面发来的房间切换 / 复位指令
  if (IS_EMBED) {
    window.addEventListener('message', (ev) => {
      const data = ev.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'adopt-set-room') {
        const next = sanitizeRoom(data.room);
        if (next !== SYNC.room) setSyncRoom(next);
      }
    });
  }

  /* ------------------------------------------------------------
     画面镜像：把本设备的手机屏幕（当前视图 + 弹层 + 输入值）广播给房间里另一台设备
     ------------------------------------------------------------ */

  let mirrorTimer = 0;
  let mirrorForce = false;
  let mirrorLastHTML = '';
  let mirrorObserver = null;

  function mirrorTopic() {
    return `adopt-v1/${SYNC.room}/mirror`;
  }

  function mirrorReqTopic() {
    return `adopt-v1/${SYNC.room}/mirror-req`;
  }

  function captureMirrorFrame() {
    if (!phone) return null;
    try {
      const clone = phone.cloneNode(true);
      const originals = phone.querySelectorAll('*');
      const clones = clone.querySelectorAll('*');
      const len = Math.min(originals.length, clones.length);
      for (let i = 0; i < len; i += 1) {
        const o = originals[i];
        const c = clones[i];
        const tag = o.tagName;
        if (tag === 'INPUT') {
          const type = (o.type || '').toLowerCase();
          if (type === 'file') continue;
          if (type === 'checkbox' || type === 'radio') {
            if (o.checked) c.setAttribute('checked', '');
            else c.removeAttribute('checked');
          } else {
            c.setAttribute('value', o.value);
          }
        } else if (tag === 'TEXTAREA') {
          c.textContent = o.value;
        } else if (tag === 'SELECT') {
          const opts = o.options || [];
          const cOpts = c.options || [];
          for (let j = 0; j < opts.length && j < cOpts.length; j += 1) {
            if (j === o.selectedIndex) cOpts[j].setAttribute('selected', '');
            else cOpts[j].removeAttribute('selected');
          }
        }
        if (o.scrollTop > 0 && o.scrollHeight > o.clientHeight + 2) {
          c.setAttribute('data-mscroll', String(Math.round(o.scrollTop)));
        } else if (c.hasAttribute('data-mscroll')) {
          c.removeAttribute('data-mscroll');
        }
      }
      clone.querySelectorAll('.view:not(.active)').forEach((el) => el.remove());
      const layer = clone.querySelector('#sheetLayer');
      if (layer && !layer.classList.contains('open')) layer.innerHTML = '';
      return { html: clone.outerHTML, mode: phone.dataset.mode || 'dark' };
    } catch (err) {
      return null;
    }
  }

  function flushMirror() {
    if (IS_EMBED) return;
    if (!SYNC.mq || !SYNC.mqConnected || !SYNC.room) return;
    const frame = captureMirrorFrame();
    if (!frame || !frame.html) return;
    if (!mirrorForce && frame.html === mirrorLastHTML) return;
    mirrorForce = false;
    mirrorLastHTML = frame.html;
    try {
      SYNC.mq.publish(
        mirrorTopic(),
        JSON.stringify({ from: APP_ID, room: SYNC.room, mode: frame.mode, html: frame.html, ts: Date.now() }),
        { qos: 0 }
      );
    } catch (err) {
      /* noop */
    }
  }

  function scheduleMirror(force) {
    if (IS_EMBED) return;
    if (force) mirrorForce = true;
    if (mirrorTimer) return;
    mirrorTimer = setTimeout(() => {
      mirrorTimer = 0;
      flushMirror();
    }, 90);
  }

  function setupMirrorPublisher() {
    if (IS_EMBED || !phone || typeof MutationObserver === 'undefined') return;
    mirrorObserver = new MutationObserver(() => scheduleMirror(false));
    mirrorObserver.observe(phone, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'hidden', 'style', 'data-mode'],
    });
    document.addEventListener('input', (ev) => { if (phone.contains(ev.target)) scheduleMirror(false); }, true);
    document.addEventListener('change', (ev) => { if (phone.contains(ev.target)) scheduleMirror(false); }, true);
    document.addEventListener('scroll', (ev) => {
      if (ev.target && ev.target !== document && phone.contains(ev.target)) scheduleMirror(false);
    }, true);
    window.addEventListener('resize', () => scheduleMirror(false));
  }

  function setupSync() {
    SYNC.room = readRoom();
    if (syncRoomInput) syncRoomInput.value = SYNC.room;
    if (!IS_EMBED) {
      window.addEventListener('storage', (ev) => {
        if (ev.key !== PING_KEY || !ev.newValue) return;
        try {
          const data = JSON.parse(ev.newValue);
          if (!data || data.room !== SYNC.room || !data.payload) return;
          handleIncoming(JSON.parse(data.payload));
        } catch (err) {
          /* noop */
        }
      });
    }
    if (syncApplyBtn) {
      syncApplyBtn.addEventListener('click', () => {
        const next = sanitizeRoom(syncRoomInput ? syncRoomInput.value : '');
        setSyncRoom(next);
        notifyPeerRoom(next);
        showToast(`已切换到联机房间：${next}`);
      });
    }
    if (syncBannerEl) {
      syncBannerEl.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-sync-banner]');
        if (!btn) return;
        if (btn.dataset.syncBanner === 'post') {
          const id = btn.dataset.id;
          const idx = pendingNewPosts.indexOf(id);
          if (idx >= 0) pendingNewPosts.splice(idx, 1);
          updateSyncBanner();
          openDetail(id);
        } else if (btn.dataset.syncBanner === 'received') {
          openProfile('received');
        }
      });
    }
    setSyncRoom(SYNC.room);
    SYNC.ready = true;
    scheduleSync();
  }

  /* ------------------------------------------------------------
     全局键盘 & 初始化
     ------------------------------------------------------------ */

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (sheetLayer.classList.contains('open')) {
      closeSheet();
    } else if (publishOpen) {
      closePublish();
    } else if (chatOpen) {
      closeChat();
    } else if (detailOpen) {
      closeDetail();
    }
  });

  // 桌面演示：可随时清空本地互动数据，回到初始状态（联机时通知另一端一起清空）
  const resetBtn = $('#resetDemoBtn');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      try {
        if (SYNC.ready) {
          broadcastSync({ kind: 'reset', from: APP_ID, room: SYNC.room, sentAt: Date.now() });
        }
      } catch (err) {
        /* noop */
      }
      setTimeout(() => {
        try {
          store
            .demoKeys()
            .filter((k) => k !== ROOM_KEY)
            .forEach((k) => store.removeItem(k));
          store.removeItem('adoptDemoState_v1');
          store.removeItem('adoptDemoDraft_v1');
        } catch (err) {
          /* noop */
        }
        window.location.reload();
      }, 180);
    });
  }

  setupSync();
  setupDualScreen();
  setupSimVideo();
  syncHomeUI();
  renderFeed();
  syncViews();
  renderHardPicker();
  renderCertGrid();
  updatePublishChecks();
  setupMirrorPublisher();
  scheduleMirror(true);
})();
