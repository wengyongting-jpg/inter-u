/*
 * Inter U · Prompt 模板 + 本地启发式引擎
 * prompts：所有 AI 任务的输出契约集中在这里，便于切换模型时保持一致。
 * mock：无 API Key 时的本地引擎。它读取用户实际输入的 JD / 简历 / 公司名，
 *       动态生成解析、评分、建议、题目与反馈，不会返回固定样例内容。
 */
(function (global) {
  'use strict';

  // ---------- Prompt 模板：统一 JSON 契约 ----------
  var prompts = {
    parse: function (ctx) {
      return [
        '请解析岗位 JD 与候选人简历，输出 JSON 对象，格式为：',
        '{"experiences":["经历1（概括：公司/项目名称 + 我做了哪几件事 + 结果）",...],"requirements":["岗位核心要求1（只来自 JD 的完整短语）",...]}',
        'experiences 只从简历提取并概括 3-6 条真实工作/项目经历：先理解原文，再用一段完整中文写清公司/项目、2-3 个具体动作和真实结果；',
        '保留原文里的数字、专有名词与结果口径，但不要整段复制粘贴长句，更不能用省略号截断词句；不能只写孤立关键词或章节标题；年份是时间信息，不是量化成果。',
        '严禁把姓名、手机号、邮箱、微信、住址、教育背景、技能清单、证书、章节标题（如 Responsibilities / 教育背景）或 JD 内容当作经历；requirements 只从 JD 提取 4-8 条核心要求的完整短语，不要截断。',
        '严格区分「目标公司」（候选人即将面试的公司）和「候选人过往公司」（简历里实习过的公司），两者不可混为一谈。',
        '只输出 JSON。',
        '\n【目标公司名称】\n' + (ctx.company || '未提供'),
        '\n【岗位 JD】\n' + ctx.jd,
        '\n【简历 / 领英】\n' + ctx.resume
      ].join('\n');
    },
    score: function (ctx) {
      return [
        '基于 JD 与解析结果计算 ATS 匹配分，输出 JSON 对象，格式为：',
        '{"dimensions":[{"name":"硬技能关键词覆盖率","score":0,"evidence":"依据"}],',
        '"missingKeywords":["缺失关键词"],"summary":"一句话总评"}',
        'dimensions 固定四项且顺序为：硬技能关键词覆盖率、语义相似度、经历相关性、量化成果。',
        '分数为 0-100 的整数，必须客观，不要一律给高分。',
        'missingKeywords 必须是 JD 原文里的完整关键词或完整短语，不得截断、不得省略号、不得放章节标题；不要把年份当成可量化结果；summary 一句话说清通过与否和缺口方向，不要罗列被截断的词。只输出 JSON。',
        '\n【岗位 JD】\n' + ctx.jd,
        '\n【原始简历】\n' + ctx.resume,
        '\n【解析结果】\n' + JSON.stringify(ctx.parse)
      ].join('\n');
    },
    advice: function (ctx) {
      return [
        '根据 ATS 评分结果给出 3-5 条可执行的简历优化建议，输出 JSON 对象，格式为：',
        '{"items":[{"title":"问题标题","detail":"为什么影响匹配","suggestion":"具体改法或可替换的表述"}]}',
        '建议必须针对 missingKeywords 与低分维度，不要泛泛而谈。只输出 JSON。',
        '\n【评分结果】\n' + JSON.stringify(ctx.score),
        '\n【原始简历】\n' + ctx.resume
      ].join('\n');
    },
    briefing: function (ctx) {
      return [
        '为完全不了解该岗位的候选人生成一份入门科普，输出 JSON 对象，格式为：',
        '{"content":"分段的简体中文说明，包含：岗位定位、核心职责、典型能力要求、面试常见考察点",',
        '"probe":"一道开放式面试级岗位认知题：要求候选人说明这个岗位最核心的两项考察点、依据是什么、自己哪段经历能证明其中一项，2 分钟作答"}',
        '不要生成选择题或判断题。probe 必须结合目标公司与这份 JD，能考察深度理解，而不是让人勾选关键词。',
        'content 中可使用 \n 换行，不要使用 Markdown 标题符号；开头要点名目标公司，并结合给出的 JD 说明这个岗位具体做什么，不要写成通用科普。',
        'content 必须包含三个小节：【公司业务与愿景】【这家公司偏好的候选人特质】【岗位与面试考察点】。',
        '公司信息只能取自下面「公司公开资料 / 用户补充」，并明确标注哪些是公开事实、哪些是基于资料与 JD 的推断；没有资料时直说没有，禁止编造愿景或办公文化。只输出 JSON。',
        '\n【目标公司名称】\n' + (ctx.company || '未提供，请以「目标公司」指代，不要编造具体公司'),
        '\n【公司公开资料 / 用户补充】\n' + (ctx.companyInfo || '未提供'),
        '\n【公司画像（含来源）】\n' + (ctx.companyResearch && ctx.companyResearch.status === 'found'
          ? JSON.stringify({ business: ctx.companyResearch.business, vision: ctx.companyResearch.vision, traits: ctx.companyResearch.traits, source: ctx.companyResearch.source })
          : '未检索到公开资料，不要编造公司业务细节'),
        '\n【岗位 JD】\n' + ctx.jd
      ].join('\n');
    },
    questions: function (ctx) {
      return [
        '根据 JD、候选人经历和面试模式生成 5 道模拟面试问题，输出 JSON 对象，格式为：',
        '{"questions":[{"type":"JD定制题|宝洁八大问|企业认知题","title":"问题内容","hint":"回答提示"}]}',
        '5 道题中至少包含 2 道紧扣候选人过往经历的 JD 定制题、1 道宝洁八大问（按 JD 场景改写）、1 道企业认知题。',
        'JD 定制题必须引用【候选人经历】里已经概括好的整段经历：直接说清公司/项目、做了哪几件事和结果，再要求候选人按背景—任务—行动—结果讲清楚个人贡献；',
        '禁止逐字复制简历长句、禁止用省略号截断、禁止只引用章节标题（如 Responsibilities）或孤立关键词出题，否则候选人无从作答。',
        '企业认知题必须点名【目标公司名称】，问候选人「为什么选择这家公司、对这家公司业务的理解」；不要把候选人过往实习的公司当成目标公司。',
        '问题要具体、有追问空间，不要泛泛而谈。只输出 JSON。',
        '\n【目标公司名称】\n' + (ctx.company || '未提供，企业认知题用「目标公司」指代，不要编造具体名字'),
        '\n【岗位 JD】\n' + ctx.jd,
        '\n【候选人经历】\n' + JSON.stringify(ctx.parse.experiences),
        '\n【公司公开资料 / 用户补充】\n' + (ctx.companyInfo || '未提供，请基于 JD 推断'),
        '\n【公司画像（含来源）】\n' + (ctx.companyResearch && ctx.companyResearch.status === 'found'
          ? JSON.stringify({ business: ctx.companyResearch.business, vision: ctx.companyResearch.vision, traits: ctx.companyResearch.traits, source: ctx.companyResearch.source })
          : '未检索到公开资料；企业认知题不要编造公司具体业务'),
        '企业认知题如引用公司画像，必须提示用户核实来源，不能把推断说成官方信息。'
      ].join('\n');
    },
    feedback: function (ctx) {
      return [
        '评估候选人的面试回答，输出 JSON 对象，格式为：',
        '{"score":0,"dimensions":[{"name":"相关性","score":0},{"name":"STAR完整度","score":0},',
        '{"name":"量化程度","score":0},{"name":"表达清晰度","score":0}],',
        '"strengths":["做得好的点"],"improvements":["可改进的点"],"followup":"一道追问"}',
        'dimensions 固定四项且顺序不变，score 为 0-100 整数。评价要具体、可执行，不要空泛夸奖。只输出 JSON。',
        '\n【面试问题】\n' + ctx.question,
        '\n【候选人回答】\n' + ctx.answer
      ].join('\n');
    },
    suggest: function (ctx) {
      return [
        '你是面试教练。基于候选人的原始回答、评分反馈与简历素材，先理解候选人经历，再写一份可直接照着讲的参考回答。输出 JSON 对象，格式为：',
        '{"star":[{"label":"背景","text":"..."},{"label":"任务","text":"..."},{"label":"行动","text":"..."},{"label":"结果","text":"..."}],',
        '"reference":"一版完整、连贯的中文示范回答，200 字左右，按背景—任务—行动—结果展开，能直接开口讲",',
        '"weakSpots":[{"original":"原回答中的薄弱表述","problem":"为什么不好","rewrite":"建议怎么改"}],',
        '"note":"一句话提示如何按自己的真实情况使用"}',
        '要求：star 四项必须分点列清楚，每项都是基于简历真实经历的具体内容；reference 必须把四项串成完整回答，不是填空模板。',
        '禁止使用《》占位符、禁止写「你简历里的某个项目」这类空话、禁止编造用户没做过的公司或数字；年份是时间，不是量化结果。',
        'weakSpots 提取 2-4 处原回答里表达薄弱、含糊或缺证据的句子，逐条给出可替换的说法。只输出 JSON。',
        '\n【面试问题】\n' + ctx.question,
        '\n【候选人原回答】\n' + ctx.answer,
        '\n【评分反馈】\n' + JSON.stringify(ctx.feedback),
        '\n【简历素材】\n' + JSON.stringify(ctx.experiences)
      ].join('\n');
    },
    verify: function (ctx) {
      return [
        '对比候选人的面试回答与原始简历，检查回答中的事实声明是否得到简历支撑，输出 JSON 对象，格式为：',
        '{"risk":"low|medium|high","claims":[{"text":"回答中的具体事实声明","status":"supported|exaggerated|fabricated|unverifiable",',
        '"evidence":"简历中的对应依据，没有则写未找到","detail":"判断说明"}],',
        '"summary":"一句话总评"}',
        '只检查可核实的事实（带指标含义的数字、时间、公司、项目、角色、成果），不评价表达或结构；孤立的年份（如 2025）和无单位的小数字不算量化结果，不要拿来生成声明。',
        'status 含义：supported=简历明确支撑；exaggerated=有依据但被夸大；fabricated=与简历矛盾；unverifiable=简历未提及，无法验证。',
        '最多列 6 条最关键声明。risk 取所有声明中最严重的一档：任一 fabricated 为 high，exaggerated/unverifiable 为 medium，否则 low。只输出 JSON。',
        '\n【原始简历】\n' + ctx.resume,
        '\n【面试回答】\n' + ctx.answer
      ].join('\n');
    },
    report: function (ctx) {
      return [
        '你是面试复盘教练。基于下面这份完整的演练记录，生成总结性判断，输出 JSON 对象，格式为：',
        '{"headline":"一句话总评，指出最该优先解决的一个问题",',
        '"profile":{"strengths":["跨题目反复出现的能力优势"],"gaps":["跨题目反复出现的短板"]},',
        '"coverage":[{"requirement":"JD 中的一条核心要求","covered":true,"evidence":"哪道题体现了/未体现"}],',
        '"actions":[{"priority":"P0|P1|P2","title":"行动标题","what":"具体练什么","how":"怎么练，给出可操作的方法","why":"为什么这件事最重要"}]}',
        '要求：profile 必须基于多道题的共同表现，不要复述单题反馈；coverage 逐条对应给出的岗位要求；',
        'actions 生成 4-6 条，按优先级排序，P0 不超过 2 条，每条都要具体到可执行，禁止写"加强练习"这类空话。',
        'covered 为 false 时在 evidence 里说明缺口。只输出 JSON。',
        '\n【岗位核心要求】\n' + JSON.stringify(ctx.requirements),
        '\n【逐题记录】\n' + JSON.stringify(ctx.reviews),
        '\n【一致性校验汇总】\n' + JSON.stringify(ctx.verifySummary)
      ].join('\n');
    },
    followups: function (ctx) {
      return [
        '针对候选人的回答生成一组连环追问，用来检验回答的真实性与深度，输出 JSON 对象，格式为：',
        '{"questions":[{"text":"追问内容","intent":"这一问想考察什么","level":1}]}',
        '生成 3 条追问，level 依次为 1、2、3，逐层加压：',
        '第 1 层问细节（具体怎么做的、数据怎么来的）；第 2 层问取舍与反面（为什么这么做、有没有别的方案）；',
        '第 3 层问边界与复盘（哪些是你做的、重来会怎么改）。',
        '追问必须紧扣候选人的原话，引用其中的具体细节，不要用通用问题搪塞。只输出 JSON。',
        '\n【面试问题】\n' + ctx.question,
        '\n【候选人回答】\n' + ctx.answer
      ].join('\n');
    }
  };

  // ---------- 样例材料（仅用于「一键载入样例」演示） ----------
  var samples = {
    company: '云舟科技（企业服务 SaaS 公司）',
    jd: [
      '岗位：B 端产品经理（实习生 / 校招）',
      '公司：云舟科技',
      '',
      '岗位职责：',
      '1. 负责企业客户管理模块的需求调研与产品设计，撰写 PRD 并推动落地；',
      '2. 通过数据分析定位产品问题，输出优化方案并跟进 AB 实验；',
      '3. 与研发、设计、销售团队跨部门协作，把控需求优先级与项目节奏；',
      '4. 参与客户访谈，提炼 B 端场景下的真实痛点。',
      '',
      '任职要求：',
      '1. 本科及以上，计算机、信息管理等相关专业优先；',
      '2. 有 B 端产品 / 企业服务相关实习经历优先；',
      '3. 熟练使用 Axure 或 Figma 进行原型设计；',
      '4. 具备基础数据分析能力，掌握 SQL 者优先；',
      '5. 逻辑清晰，沟通协作能力强，对 SaaS 行业有兴趣。'
    ].join('\n'),
    resume: [
      '张同学',
      '教育背景：某重点大学 信息管理与信息系统专业 本科 2023 届',
      '',
      '实习经历：',
      '在线教育公司 产品实习生 2024.03-2024.08',
      '- 负责家长端小程序「课程预约」模块的需求梳理，访谈 12 位家长用户并整理痛点清单；',
      '- 使用 Axure 输出原型与 PRD，协同 3 名研发完成功能上线，预约转化率提升 15%；',
      '- 通过 Excel 分析预约漏斗数据，定位到「时间选择」步骤流失率高达 40%，提出优化方案。',
      '',
      '电商平台 运营实习生 2023.07-2023.09',
      '- 参与新用户增长活动，负责活动页配置与数据跟踪，活动期间新增用户 2000+；',
      '- 协助整理用户反馈，输出 3 份竞品分析报告。',
      '',
      '项目经历：',
      '校园二手交易平台（课程项目）',
      '- 担任产品负责人，完成需求调研、竞品分析与功能设计，使用 SQL 完成基础数据查询。',
      '',
      '技能：Axure、Figma、Excel（数据透视表）、SQL（基础）、用户调研、PRD 撰写',
      '英语：CET-6'
    ].join('\n')
  };

  // ---------- 本地启发式引擎：只读用户真实材料 ----------
  // 领域/能力词表，用于从 JD 中识别「可评分的关键词」；刻意不含「上线 / 复盘」等通用动词
  var LEXICON = [
    'B 端', 'C 端', 'To B', 'To C', '企业服务', 'SaaS', 'PaaS', 'AB 实验', 'A/B 测试',
    'PRD', 'BRD', 'MRD', 'Axure', 'Figma', 'Sketch', 'SQL', 'Excel', 'Python',
    'Java', 'JavaScript', 'React', 'Vue', 'Node.js', 'Tableau', 'Power BI', 'Jira',
    '敏捷', 'Scrum', '需求调研', '需求分析', '需求优先级', '需求管理', '产品设计',
    '原型设计', '交互设计', '用户调研', '用户访谈', '客户访谈', '竞品分析',
    '数据分析', '数据埋点', '漏斗分析', '跨部门协作', '项目管理', '客户成功',
    '客户管理', '企业客户', '业务流程', '转化率', '留存率', '用户增长',
    '用户运营', '内容运营', '活动运营', '商业化', '增长实验', '产品规划',
    '指标体系', '报表', '数据可视化', '机器学习', '深度学习', '大模型',
    'Prompt', 'RAG', 'LLM', '推荐算法', '数据挖掘', 'API', '微服务', '数据库'
  ];
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s\-_/]/g, ''); }
  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (x) { if (x && !seen[x]) { seen[x] = 1; out.push(x); } });
    return out;
  }
  function lines(text) {
    return String(text || '').split(/\r?\n/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; });
  }
  function short(s, n) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  }
  // 展示用：按完整分句取前几句，绝不在词中间截断
  function clauseText(s, maxClauses) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    var parts = t.split(/(?<=[。！？!?；;])\s*|\s*-\s+/).filter(function (p) { return p.trim(); });
    if (!parts.length) parts = [t];
    return parts.slice(0, maxClauses || 2).join(' ').trim();
  }
  // 只把「有指标含义」的数字算作量化结果；年份、日期、孤立小数字不算
  var YEAR_ONLY = /^(19|20)\d{2}$/;
  function meaningfulQuant(text) {
    var t = String(text || '');
    var out = [], re = /(\d+(?:\.\d+)?)\s*(%|个百分点|人|位|次|倍|万|千|个|天|小时|分钟|条|份|元|users?|customers?)/gi;
    var m;
    while ((m = re.exec(t)) !== null) {
      if (YEAR_ONLY.test(m[1])) continue;
      out.push(m[1] + (m[2] || ''));
    }
    // 明确的结果句（提升 X / 降低 X / 增长 X）即使没带单位也算
    re = /(?:提升|提高|降低|减少|增长|缩短|增加|提升了|grew|increased|reduced|improved)\s*(\d+(?:\.\d+)?)(?!\d|\s*%|[年月日])/gi;
    // 英文单位统一成中文说法，避免出现 15customer 这种半英半中的数字
    var UNIT_ZH = { customer: '位客户', customers: '位客户', user: '位用户', users: '位用户' };
    out = out.map(function (x) {
      var m2 = x.match(/^(\d+(?:\.\d+)?)([A-Za-z]+)$/);
      return m2 && UNIT_ZH[m2[2].toLowerCase()] ? m2[1] + UNIT_ZH[m2[2].toLowerCase()] : x;
    });
    while ((m = re.exec(t)) !== null) {
      if (YEAR_ONLY.test(m[1])) continue;
      var token = m[1];
      var already = out.some(function (x) { return x === token || x.indexOf(token + '%') === 0; });
      if (!already) out.push(token);
    }
    return uniq(out);
  }
  // 关键词只认「JD 里实际出现的词」
  function jdKeywords(jd) {
    var flat = norm(jd);
    return uniq(LEXICON.filter(function (k) { return flat.indexOf(norm(k)) !== -1; }));
  }
  function inText(text, k) { return norm(text).indexOf(norm(k)) !== -1; }
  function roleOf(jd) {
    var m = String(jd || '').match(/岗位[:：]\s*([^\n]+)/);
    if (m) return short(m[1], 36);
    var first = lines(jd)[0];
    return first ? short(first, 36) : '目标岗位';
  }
  // 从简历按「公司/项目上下文 + 多条动作/成果」整段抽取经历，兼容中英文简历
  var EXP_SECTION_END = /^(教育背景|教育经历|实习经历|工作经历|项目经历|校园经历|社会实践|技能|专业技能|英语|语言能力|个人简介|自我评价|获奖|荣誉|证书|联系方式|姓名|电话|手机|邮箱|微信|地址|性别|年龄|籍贯|政治面貌|求职意向|其他信息|education|academic background|skills|technical skills|languages|certificates|certifications|awards|interests|summary|profile|personal (?:information|details)|contact|objective|highlights|work experience|professional experience|internships?|projects|project experience|work history|career)/i;
  var EXP_SUBHEAD = /^(工作职责|工作内容|职责|主要职责|工作描述|主要成果|responsibilities|duties|key responsibilities|what you did|accomplishments|achievements|key achievements)/i;
  var EXP_CONTACT = /(1[3-9]\d{9})|([\w.\-]+@[\w.\-]+\.[A-Za-z]{2,})|(微信号?)|(手机号)|(联系电话)|(邮箱)|(e-?mail)|linkedin|github|https?:\/\/|www\./i;
  var EXP_EDU = /(大学|学院|学校|专业|本科|硕士|博士|大专|gpa|cet|学历|学位|届|\b(university|college|bachelor|master|phd|gpa)\b)/i;
  var EXP_SKILL = /(熟练掌握|精通|熟悉|掌握|技能清单|熟练使用|熟练运用)/;
  var EXP_ACTION_CN = /(负责|参与|主导|设计|搭建|优化|推动|完成|开发|分析|运营|策划|执行|协助|管理|带领|统筹|实现|交付|梳理|调研|输出|跟进|落地|提升|降低|增长|减少|节约|支持|维护|测试|上线|迭代|复盘|协作|沟通|组织|制定|监控|定位|解决|担任|撰写|提炼|配置|访谈|推进)/;
  var EXP_ACTION_EN = /\b(led|lead|managed|built|designed|developed|launched|improved|optimized|analyzed|conducted|collaborated|created|delivered|drove|implemented|increased|reduced|owned|partnered|researched|supported|assisted|coordinated|aligned|defined|executed|automated|mentored|spearheaded|tested|maintained|produced|wrote|presented|mapped|validated|interviewed|gathered|tracked|monitored|scoped|prioritized|prioritised|translated|turned|converted|configured|integrated|scaled|issued|responsible)\b/i;
  var EXP_ACTION = new RegExp('(' + EXP_ACTION_CN.source + ')|(' + EXP_ACTION_EN.source + ')', 'i');
  // 英文组织词必须带单词边界，否则 internal-control 里的 intern 会被误判成公司/实习行
  var EXP_ORG = /(公司|集团|科技|有限|企业|工作室|实验室|中心|事业部|部门|项目|工程师|经理|分析师|设计师|产品经理|运营|研究员|开发|负责人|志愿者|社团|实习|\binc\b|\bltd\b|\bllc\b|\bcorp\b|\bcompany\b|\btechnologies\b|\bgroup\b|\bintern\b|\bmanager\b|\bengineer\b|\banalyst\b|\bdesigner\b|\bproduct\b|\boperations\b|\bconsultant\b|\bassociate\b|\blead\b)/i;
  var EXP_DATE = /(\d{4}[.\-\/年]\d{1,2}|\b(19|20)\d{2}\b|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:19|20)\d{2}|\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:present|now|(?:19|20)\d{2}))/i;
  var EXP_RESULT = /(提升|降低|增长|完成|上线|交付|增加|减少|节约|\d+\s*%|\b(increased|reduced|improved|grew|saved|launched|delivered)\b)/i;

  // 语言一致的「经历概括」：先把动作行理解成语义骨架，再用单一语言重新成句。
  // 旧的逐词半翻译会把 turned / and / of / product 等英文碎片留在中文句子里，已彻底弃用。
  var ACTION_CONCEPTS = [
    { re: /\b(conducted|interviewed|researched|gathered)\b|访谈|调研|走访/i, zh: '开展了调研与访谈', en: 'ran discovery interviews and research' },
    { re: /\b(designed|prototyped|scoped|defined)\b|设计|原型|梳理/i, zh: '设计了方案与流程', en: 'designed the solution and workflow' },
    { re: /\b(built|developed|implemented|automated|integrated|configured)\b|搭建|开发|实现|配置/i, zh: '搭建了相关模块', en: 'built the relevant module' },
    { re: /\b(analyzed|validated|tested|monitored|tracked)\b|分析|监控|定位|核对/i, zh: '分析了相关数据', en: 'analysed the relevant data' },
    { re: /\b(optimized|improved|increased|reduced|scaled)\b|优化|提升|降低|迭代/i, zh: '优化了现有方案', en: 'improved the existing solution' },
    { re: /\b(launched|delivered|shipped|produced|issued|wrote|presented)\b|上线|交付|输出|撰写/i, zh: '交付并输出了成果', en: 'delivered and documented the output' },
    { re: /\b(turned|translated|converted|mapped)\b|转化|转译|拆解/i, zh: '把要求转化成可执行的方案', en: 'translated requirements into an executable solution' },
    { re: /\b(collaborated|partnered|coordinated|aligned|mentored)\b|协作|对齐|协同|跨部门/i, zh: '推动了跨方协作', en: 'coordinated across teams' },
    { re: /\b(maintained|supported|assisted|owned|managed|led|lead|spearheaded|drove|prioritized|translated|mapped)\b|维护|支持|负责|主导|带领|统筹|推动|排序/i,
      zh: '牵头推进相关工作', en: 'led the workstream' }
  ];
  // 有实际信息量的名词概念：中文模式只取中文译名，英文模式保留英文原短语
  var TERMS = [
    [/\baccounting standards\b/gi, '会计准则', 'accounting standards'],
    [/\binternal-control requirements\b/gi, '内控要求', 'internal-control requirements'],
    [/\bbusiness rules\b/gi, '业务规则', 'business rules'],
    [/\bprompt and model iteration\b/gi, '提示词与模型迭代', 'prompt and model iteration'],
    [/\bcustomer interviews\b/gi, '客户访谈', 'customer interviews'],
    [/\bonboarding pain points\b/gi, '新用户引导痛点', 'onboarding pain points'],
    [/\bfunnel data\b/gi, '漏斗数据', 'funnel data'],
    [/\bactivation rate\b/gi, '激活率', 'activation rate'],
    [/\bstakeholders\b/gi, '相关方', 'stakeholders'],
    [/\btracking log\b/gi, '跟踪台账', 'tracking log'],
    [/\bexception distribution\b/gi, '异常分布', 'exception distribution'],
    [/\brecognition accuracy\b/gi, '识别准确率', 'recognition accuracy'],
    [/\bperiodic (?:evaluation )?reports?\b/gi, '定期评估报告', 'periodic evaluation reports'],
    [/\biteration prioritisation\b|\biteration prioritization\b/gi, '迭代优先级', 'iteration prioritisation'],
    [/\bregional finance\b/gi, '区域财务', 'regional finance'],
    [/\bacross time zones\b/gi, '跨时区', 'across time zones'],
    [/\bproduct discovery\b/gi, '产品探索', 'product discovery'],
    [/\bprototype\b/gi, '原型', 'prototype'],
    [/\broadmap\b/gi, '产品路线图', 'roadmap'],
    [/\bengineers\b/gi, '工程师', 'engineers'],
    [/\bpain points\b/gi, '痛点', 'pain points']
  ];
  var ROLE_TERMS = [
    [/\bProduct Manager Intern\b/gi, '产品经理实习'],
    [/\bProduct Manager\b/gi, '产品经理'],
    [/\bData Analyst\b/gi, '数据分析师'],
    [/\bSoftware Engineer\b/gi, '软件工程师'],
    [/\bIntern\b/gi, '实习'],
    [/\bFinance\b/gi, '财务'],
    [/\bMarketing\b/gi, '市场'],
    [/\bOperations\b/gi, '运营'],
    [/\bEngineer\b/gi, '工程师'],
    [/\bManager\b/gi, '经理'],
    [/\bProduct\b/gi, '产品'],
    [/\bData\b/gi, '数据'],
    [/\bAI\b/g, '智能']
  ];
  var TOOL_TERMS = /\b(SQL|Python|Figma|Axure|Excel|Tableau|PRD|BRD|API|RAG|LLM|Prompt|React|Vue|Java)\b/g;

  function conceptsOf(line, lang) {
    var out = [];
    TERMS.forEach(function (t) {
      if (out.length < 3 && t[0].test(line)) out.push(lang === 'en' ? t[2] : t[1]);
      t[0].lastIndex = 0;
    });
    // 工具 / 专有名词两种语言都保留原文，它们是通用术语而非语种混杂
    var m = String(line).match(TOOL_TERMS);
    if (m) m.slice(0, 2).forEach(function (x) { if (out.indexOf(x) === -1 && out.length < 3) out.push(x); });
    // 去掉被更长概念包含的短词，避免「新用户引导痛点、痛点」这类重复
    return out.filter(function (c, i) {
      return !out.some(function (o, j) { return j !== i && o.length > c.length && o.indexOf(c) !== -1; });
    });
  }

  // 英文模式里把中文量词换成英文说法，避免 12位 这种中英夹杂
  var METRIC_UNITS = { '位': ' people', '人': ' people', '次': ' times', '倍': 'x',
    '万': '0k', '千': 'k', '个': '', '天': ' days', '小时': ' hours', '分钟': ' minutes',
    '条': ' items', '份': ' reports', '元': ' CNY', '个百分点': ' percentage points' };
  function enMetric(m) {
    return String(m).replace(/(\d+(?:\.\d+)?)(个百分点|位|人|次|倍|万|千|个|天|小时|分钟|条|份|元)/g,
      function (_, num, unit) { return num + (METRIC_UNITS[unit] || ''); });
  }

  function describeAction(line, lang) {
    var concept = null;
    for (var i = 0; i < ACTION_CONCEPTS.length; i++) {
      if (ACTION_CONCEPTS[i].re.test(String(line))) { concept = ACTION_CONCEPTS[i]; break; }
    }
    var phrase = concept ? (lang === 'en' ? concept.en : concept.zh)
      : (lang === 'en' ? 'contributed to the workstream' : '参与了相关工作');
    var concepts = conceptsOf(line, lang);
    var metrics = meaningfulQuant(line).map(function (m) { return lang === 'en' ? enMetric(m) : m; });
    var out = lang === 'en' ? 'I ' + phrase : '我' + phrase;
    if (concepts.length) out += lang === 'en' ? ', covering ' + concepts.join(', ') : '，涉及' + concepts.join('、');
    if (metrics.length) out += lang === 'en' ? ' (measured: ' + metrics.join(', ') + ')' : '（含' + metrics.join('、') + '的量化结果）';
    return out;
  }

  // 公司 / 项目上下文：保留专有名词，中文模式把英文职位翻成中文，去掉日期等时间信息
  function renderContext(text, lang) {
    var MONTHS = '\\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
    var t = String(text || '').replace(/\s*\|\s*/g, '，')
      .replace(new RegExp(MONTHS + '\\s*(?:19|20)\\d{2}\\s*(?:[-–—]|to)\\s*(?:present|now|(?:19|20)\\d{2})', 'gi'), '')
      .replace(new RegExp(MONTHS, 'gi'), '')
      .replace(/\d{4}[.\-\/年]\d{1,2}\s*(?:[-–—]|至|到)\s*(?:\d{4}[.\-\/年]\d{1,2}|至今|present)/gi, '')
      .replace(/\b(19|20)\d{2}\b/g, '')
      .replace(/\s*[-–—]\s*/g, ' ')
      .replace(/[,，]/g, '，')
      .replace(/[，]{2,}/g, '，').replace(/^[，,、\s]+|[，,、\s.]+$/g, '').trim();
    if (lang !== 'en') {
      ROLE_TERMS.forEach(function (pair) { t = t.replace(pair[0], pair[1]); });
      t = t.replace(/\s*,\s*/g, '，').replace(/，\s+/g, '，').replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, '$1$2');
    } else if (/[\u4e00-\u9fa5]/.test(t)) {
      // 中文材料里的公司/职位名无法可靠音译，英文模式统一用英文泛指，不夹带中文
      t = 'an earlier role or project';
    }
    return t || (lang === 'en' ? 'an earlier role or project' : '某段工作或项目经历');
  }

  // 把一组动作概括成一段通顺的单语叙述，不复制长句、不截断、不夹带另一种语言
  function summarizeActions(actions, lang) {
    var doing = [], results = [];
    actions.forEach(function (action) {
      var sentence = describeAction(action, lang);
      if (EXP_RESULT.test(String(action)) || /\d+\s*%/.test(String(action))) results.push(sentence);
      else doing.push(sentence);
    });
    var sep = lang === 'en' ? '; ' : '；';
    var body = doing.length ? doing.join(sep) : (lang === 'en' ? 'I contributed to the workstream' : '我参与了相关工作');
    var tail = results.length
      ? (lang === 'en' ? '; As a result, ' + results.join('; ') : '，最终' + results.join('；'))
      : '';
    return body + tail + (lang === 'en' ? '.' : '。');
  }

  function isPersonalLine(text) {
    return (EXP_CONTACT.test(text) && !EXP_ACTION.test(text)) ||
      (EXP_EDU.test(text) && !EXP_ACTION.test(text)) ||
      (EXP_SKILL.test(text) && !EXP_ACTION.test(text));
  }
  function looksLikeContext(text) {
    if (text.length < 6 || text.length > 120) return false;
    // 带日期的公司 / 职位行优先识别为抬头
    if (EXP_DATE.test(text) && EXP_ORG.test(text)) return true;
    // 由 7 个以上英文单词组成的句子是正文，不是公司/项目抬头
    if (/[A-Za-z]/.test(text) && text.split(/\s+/).length > 6) return false;
    return EXP_ORG.test(text) && !EXP_ACTION.test(text) && !/[，,；;。.]/.test(text) &&
      !/\d+\s*%/.test(text);
  }
  function extractExperiences(resume, lang) {
    var mode = lang === 'en' ? 'en' : 'zh';
    var sep = mode === 'en' ? ': ' : '：';
    var out = [], context = '', bucket = [];
    function flush() {
      if (context && bucket.length) {
        out.push(renderContext(context, mode) + sep + summarizeActions(bucket, mode));
      }
      bucket = [];
    }
    lines(resume).forEach(function (line) {
      var clean = line.replace(/^[-•*·\d.、)\s]+/, '').replace(/[；;，,。]\s*$/, '').trim();
      if (clean.length < 6) return;
      if (isPersonalLine(clean)) { flush(); context = ''; return; }
      if (EXP_SECTION_END.test(clean)) { flush(); context = ''; return; }
      if (EXP_SUBHEAD.test(clean)) return; // 职责类小标题保留上文，不单独成为经历
      if (looksLikeContext(clean)) { flush(); context = clauseText(clean, 1); return; }
      var hasAction = EXP_ACTION.test(clean);
      var hasResult = EXP_RESULT.test(clean) || /\d/.test(clean);
      if (hasAction && (context || hasResult)) {
        bucket.push(clean);
        if (bucket.length >= 4) flush();
      }
    });
    flush();
    return uniq(out).slice(0, 6);
  }
  // 从 JD 逐行抽取核心要求：编号行、职责行、要求行
  function extractRequirements(jd) {
    var out = [];
    lines(jd).forEach(function (line) {
      var clean = line.replace(/^[-•*·\s]+/, '').replace(/^\d+[.、)]\s*/, '')
        .replace(/[；;，,。]\s*$/, '').trim();
      if (clean.length < 6) return;
      if (/^(岗位职责|任职要求|岗位要求|职位要求|岗位描述|工作职责|任职要求)[:：]?$/.test(clean)) return;
      if (/^(岗位|公司)[:：]/.test(clean) && clean.length < 32) return;
      out.push(clauseText(clean, 3));
    });
    return uniq(out).slice(0, 8);
  }
  function quantScore(resume) {
    var nums = meaningfulQuant(resume);
    return { count: nums.length, score: Math.max(25, Math.min(95, 30 + nums.length * 9)) };
  }
  // JD 要求里提取完整短语，绝不按固定字数截断，也不把章节标题当成关键词
  var REQ_SIGNAL = /(负责|要求|具备|熟悉|掌握|熟练|优先|经验|能力|技能|参与|主导|设计|分析|沟通|协作|了解|落地|推动|must|should|required|requirement|experience|skill|ability|proficien|familiar|responsible|knowledge|strong)/i;
  var JD_HEADING = /^(about|responsibilities|requirements|qualifications|what you|who you|our mission|building|about the team|about us|we are|you will|the role|company|job description|description|overview|key responsibilities|what we offer|benefits|core|key|skills|experience|education|summary|profile|duties|job summary|position|highlights|responsibilities and)/i;
  function phraseFromRequirement(req) {
    var clean = String(req || '').replace(/^\d+[.、)]\s*/, '').trim();
    var segs = clean.split(/[，,、；;：:（）()]/).map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length >= 3 && s.length <= 80 && !JD_HEADING.test(s); });
    var strong = segs.filter(function (s) { return REQ_SIGNAL.test(s); });
    return (strong.length ? strong : segs).slice(0, 2);
  }

  // 演练范围：从 JD 要求里统计主题出现频次并结合本次低分维度排序，不是随机选题
  var THEME_RULES = [
    { label: '需求调研与客户访谈', en: 'Discovery & user interviews', re: /需求调研|需求分析|用户访谈|客户访谈|访谈用户|收集需求|requirements?|user interview|customer interview|discovery|gather/i },
    { label: '产品设计与原型交付', en: 'Product design & prototyping', re: /产品设计|原型|PRD|BRD|Axure|Figma|交互设计|prototype|product design|wireframe/i },
    { label: '数据分析与实验', en: 'Data analysis & experiments', re: /数据分析|SQL|Python|AB\s*实验|A\/B|漏斗|指标|报表|data analysis|experiment|funnel|metrics|tableau/i },
    { label: '跨部门协作与推动', en: 'Cross-functional collaboration', re: /跨部门|协作|沟通|推动|对齐|stakeholder|cross-functional|collaborat|communicat/i },
    { label: '项目管理与优先级', en: 'Project management & prioritisation', re: /优先级|项目节奏|项目管理|路线图|排期|roadmap|prioriti|project management|timeline/i },
    { label: '目标业务与行业理解', en: 'Business & industry understanding', re: /企业服务|SaaS|To\s*B|B\s*端|C\s*端|电商|零售|直播|内容生态|业务流程|客户成功|livestream|e-?commerce|content|business/i },
    { label: '技术实现与工具应用', en: 'Technical implementation & tools', re: /开发|接口|API|数据库|工程|Python|Excel|Tableau|Java|JavaScript|React|Vue|engineering|technical|integration/i }
  ];
  function focusAreas(ctx) {
    var en = ctx && ctx.lang === 'en';
    var jd = String((ctx && ctx.jd) || '');
    var reqs = (ctx && ctx.requirements) || [];
    var score = (ctx && ctx.score) || {};
    var low = (score.dimensions || []).filter(function (d) { return Number(d.score) < 60; }).map(function (d) { return d.name; });
    var missing = score.missingKeywords || [];
    var ranked = THEME_RULES.map(function (rule) {
      var inReq = reqs.filter(function (r) { return rule.re.test(r); }).length;
      var matches = jd.match(new RegExp(rule.re.source, 'gi')) || [];
      var inMissing = missing.some(function (k) { return rule.re.test(k); });
      var weight = inReq * 3 + Math.min(matches.length, 6) + (inMissing ? 2 : 0);
      var why = [];
      if (inReq) why.push(en ? 'appears in ' + inReq + ' explicit JD requirement(s)' : 'JD 中 ' + inReq + ' 条明确要求涉及');
      else if (matches.length) why.push(en ? 'mentioned ' + matches.length + ' time(s) in the JD' : 'JD 中出现 ' + matches.length + ' 次相关表述');
      if (inMissing) why.push(en ? 'no matching evidence in the resume' : '简历缺少对应证据');
      return {
        label: en ? rule.en : rule.label,
        weight: weight,
        basis: why.join(en ? ', ' : '，') || (en ? 'directly tied to the role' : '与岗位职责直接相关')
      };
    }).filter(function (x) { return x.weight > 0; })
      .sort(function (a, b) { return b.weight - a.weight; });
    if (low.some(function (n) { return (en ? /quant|Quant/ : /量化/).test(n); })) {
      ranked.push({
        label: en ? 'Quantified results & review' : '结果量化与复盘',
        weight: 4,
        basis: en ? 'the quantified-results dimension scored under 60; expect follow-ups on the calculation' : '本次量化成果维度低于 60 分，面试会被追问结果口径'
      });
      ranked.sort(function (a, b) { return b.weight - a.weight; });
    }
    if (!ranked.length) ranked.push({
      label: en ? 'Core responsibilities of the role' : '岗位核心职责',
      weight: 1,
      basis: en ? 'no classifiable requirement lines; follow the JD wording' : 'JD 未提供可分类的职责条目，请按岗位原文准备'
    });
    return ranked.slice(0, 5);
  }

  var mockResponders = {
    parse: function (ctx) {
      return {
        experiences: extractExperiences(ctx.resume, ctx.lang),
        requirements: extractRequirements(ctx.jd)
      };
    },
    score: function (ctx) {
      var jd = ctx.jd || '', resume = ctx.resume || '';
      var parse = ctx.parse || {};
      var keys = jdKeywords(jd);
      var reqs = parse.requirements || extractRequirements(jd);
      var exps = parse.experiences || extractExperiences(resume, ctx.lang);
      if (!keys.length) {
        // JD 不在词表覆盖范围内时，从要求里取完整短语；绝不按固定字数截断
        keys = [];
        reqs.forEach(function (r) {
          if (keys.length < 8) keys = uniq(keys.concat(phraseFromRequirement(r)));
        });
      }
      var hit = keys.filter(function (k) { return inText(resume, k); });
      var missing = keys.filter(function (k) { return !inText(resume, k); });
      var cover = keys.length ? Math.round(hit.length / keys.length * 100) : 50;
      cover = Math.max(18, Math.min(95, cover));
      var expText = exps.join(' ');
      var overlap = keys.length ? keys.filter(function (k) { return inText(expText, k); }).length / keys.length : 0.3;
      var semantic = Math.max(25, Math.min(92, Math.round(30 + overlap * 65)));
      var relevance = Math.max(25, Math.min(92, Math.round(26 + overlap * 50 + Math.min(exps.length, 6) * 3)));
      var quant = quantScore(resume);
      var missingOut = uniq(missing.slice(0, 8));
      // 词表没覆盖到时，从 JD 明确要求里取完整短语补足，不截断、不拿章节标题凑数
      if (missingOut.length < 4) {
        reqs.forEach(function (r) {
          if (missingOut.length >= 6) return;
          phraseFromRequirement(r).forEach(function (phrase) {
            if (!inText(resume, phrase) && missingOut.indexOf(phrase) === -1) missingOut.push(phrase);
          });
        });
      }
      missingOut = uniq(missingOut).slice(0, 8);
      var dims = [
        { name: '硬技能关键词覆盖率', score: cover, evidence: 'JD 关键词命中 ' + hit.length + '/' + keys.length + '（' + (short(hit.join('、'), 46) || '无') + '）' },
        { name: '语义相似度', score: semantic, evidence: '经历描述与 JD 关键词的重合度约 ' + Math.round(overlap * 100) + '%' },
        { name: '经历相关性', score: relevance, evidence: '简历提取到 ' + exps.length + ' 条经历，其中与 JD 要求相关的表述约 ' + Math.round(overlap * 100) + '%' },
        { name: '量化成果', score: quant.score, evidence: '简历中含 ' + quant.count + ' 处带指标含义的量化结果（年份不计入）' + (quant.count < 4 ? '，量化偏少' : '') }
      ];
      var total = Math.round(dims[0].score * 0.4 + dims[1].score * 0.3 + dims[2].score * 0.2 + dims[3].score * 0.1);
      // 一句话总评：只说通过与否和缺口数量，不再罗列被截断的关键词
      var verdict = total >= 85 ? '稳定高于 70 分通过线'
        : total >= 70 ? '刚过 70 分通过线，分数小幅浮动就可能掉线'
          : '低于 70 分通过线';
      var summary = 'ATS 匹配分 ' + total + '，' + verdict +
        '；命中 ' + hit.length + '/' + keys.length + ' 项关键要求，仍有 ' + missingOut.length +
        ' 项能力证据未在简历中体现，建议优先补齐可迁移的能力证据。';
      return { dimensions: dims, missingKeywords: missingOut, summary: summary };
    },
    advice: function (ctx) {
      var s = ctx.score || {};
      var missing = s.missingKeywords || [];
      var dims = s.dimensions || [];
      var items = missing.slice(0, 4).map(function (k) {
        return {
          title: '简历未体现「' + k + '」',
          detail: '这是 JD 里的明确要求，但在你上传的简历中找不到对应表述，ATS 与面试官都会注意到这一处缺口。',
          suggestion: '在相关经历里补一句能体现「' + k + '」的具体动作或结果；若确实没做过，用可迁移的能力说明，不要硬塞关键词。'
        };
      });
      var weak = dims.filter(function (d) { return Number(d.score) < 60; });
      weak.slice(0, 2).forEach(function (d) {
        items.push({
          title: d.name + '偏低（' + d.score + ' 分）',
          detail: d.evidence || '这一维度在本次匹配中得分较低。',
          suggestion: d.name === '量化成果'
            ? '为每段经历补一个可解释的数字（基线、动作、结果、计算口径），没有精确数据时用估算并说明口径。'
            : '把简历里最相关的经历改写成 JD 使用的表述，并补上能证明能力的具体动作与结果。'
        });
      });
      while (items.length < 3) {
        items.push({
          title: '关键经历缺少可验证的细节',
          detail: '简历里的经历描述偏概括，追问时容易暴露证据链不完整。',
          suggestion: '挑一段最重要的经历，按「背景—我的任务—我做的动作—结果」重写，并明确哪些是你独立完成的。'
        });
      }
      return { items: items.slice(0, 5) };
    },
    briefing: function (ctx) {
      var company = ctx.company || '目标公司';
      var jd = ctx.jd || '';
      var role = roleOf(jd);
      var reqs = extractRequirements(jd);
      var keys = jdKeywords(jd);
      var duties = reqs.slice(0, 4);
      var focus = keys.slice(0, 2).join('、') || (reqs[0] ? short(reqs[0], 24) : '岗位核心职责');
      return {
        content: [
          '【公司与岗位定位】你面试的是「' + company + '」的「' + role + '」。下面这份说明基于你提供的 JD 和已获取的公开资料，不套用通用岗位模板。',
          '',
          '【公司业务与愿景】' + (ctx.companyResearch && ctx.companyResearch.status === 'found'
            ? '公开资料：' + short(ctx.companyResearch.business, 180) + '。愿景：' + short(ctx.companyResearch.vision, 130) +
              '。资料来源：' + short(ctx.companyResearch.source, 70) + '。'
            : '未检索到公司的公开资料。请补充官网介绍后再看这一节；这里不会替你编造公司业务或愿景。'),
          '',
          '【这家公司偏好的候选人特质】' + (ctx.companyResearch && ctx.companyResearch.traits && ctx.companyResearch.traits.length
            ? ctx.companyResearch.traits.map(function (t, i) { return (i + 1) + '. ' + t; }).join(' ')
            : '暂无公开资料支撑。先从 JD 的任职要求里提炼，再用官网/面经补充。') + '（以上为基于公开资料与 JD 的推断，不是公司官方表述。）',
          '',
          '【核心职责】' + (duties.length
            ? duties.map(function (d, i) { return (i + 1) + '. ' + d; }).join(' ')
            : 'JD 中未给出明确职责条目，建议以你粘贴的岗位描述原文为准。'),
          '',
          '【典型能力要求】' + (keys.length
            ? 'JD 反复出现或明确要求的关键词包括：' + keys.slice(0, 8).join('、') + '。准备面试故事时，尽量让每段经历都能落到其中一两项上。'
            : '请回到 JD 原文，把「任职要求」逐条圈出来，作为准备清单。'),
          '',
          '【面试常见考察点】一是围绕上面职责问「你具体做过什么」；二是针对能力关键词问「你怎么证明」；三是问你为什么选择「' + company + '」。宝洁八大问中的「说服他人」「团队冲突」「失败复盘」几乎必考，建议提前准备可复用的母题。'
        ].join('\n'),
        probe: '你面试的是「' + company + '」的「' + role + '」。请把这份 JD 归纳成最核心的两项考察点（涉及「' + focus +
          '」），说明你为什么这样判断，再用你简历里的一段真实经历证明其中一项，并说清还缺什么证据。按面试要求用 2 分钟作答。'
      };
    },
    questions: function (ctx) {
      var company = ctx.company || '目标公司';
      var exps = (ctx.parse && ctx.parse.experiences) || [];
      var keys = jdKeywords(ctx.jd);
      var role = roleOf(ctx.jd);
      var e0 = exps[0] || ('一段与「' + role + '」相关的真实经历');
      var e1 = exps[1] || e0;
      var focus = keys[0] || '岗位的核心要求';
      // 经历已经是概括好的句子，直接引用整段；不在词中间截断
      function excerpt(exp) {
        var s = String(exp || '');
        var i = s.indexOf('：');
        var ctx = i >= 0 ? s.slice(0, i) : '';
        var body = i >= 0 ? s.slice(i + 1) : s;
        if (!/[。！？]$/.test(body)) body += '。';
        return (ctx ? '在「' + ctx + '」中，' : '') + body;
      }
      return {
        questions: [
          {
            type: 'JD定制题',
            title: '你简历里有一段经历：' + excerpt(e0) + '请按背景—任务—行动—结果完整讲一遍：当时要解决什么问题，你具体做了哪几件事，最终结果如何，其中哪几步是你独立负责的？',
            hint: '必须落到具体动作和有指标含义的结果；把「我做了什么」和「团队做了什么」分开，并主动联系 JD 中的「' + focus + '」。'
          },
          {
            type: 'JD定制题',
            title: '你还做过：' + excerpt(e1) + '如果把这段经验迁移到「' + role + '」，哪些方法可以直接复用、哪些做法必须调整？请举一个具体动作说明。',
            hint: '说清迁移的边界和原因，不要只说「能力通用」；结合 JD 里的「' + focus + '」解释。'
          },
          {
            type: '宝洁八大问',
            title: '举一个你说服团队或跨部门同事接受你方案的例子。当时对方为什么不同意，你具体做了什么？',
            hint: '突出冲突的具体性、你的行动和最终结果，避免泛泛讲「沟通很重要」。'
          },
          {
            type: '企业认知题',
            title: '你为什么想加入「' + company + '」？' + (ctx.companyResearch && ctx.companyResearch.status === 'found'
              ? '公开资料显示它「' + clauseText(ctx.companyResearch.business, 2) + '」。结合这块业务，说说你对赛道的理解和能贡献什么。'
              : '结合你能查到的业务信息，说说你对它所在赛道的理解，以及你能贡献什么。'),
            hint: '点名目标公司，结合它的业务和 JD 职责作答；公司信息请核对来源，推断不等于官方表述。'
          },
          {
            type: '压力追问',
            title: '如果研发告诉你需求太多做不完，而业务方又承诺这个月必须上线，你会怎么处理？',
            hint: '展示优先级框架和沟通动作，不要只说「我会协调」。'
          }
        ]
      };
    },
    feedback: function (ctx) {
      var answer = (ctx.answer || '');
      var len = answer.length;
      var base = Math.min(85, 45 + Math.floor(len / 12));
      var hasNumber = meaningfulQuant(answer).length > 0;
      var hasStar = /背景|情境|任务|行动|结果|当时|于是|最终/.test(answer);
      return {
        score: Math.max(30, base + (hasNumber ? 8 : 0) + (hasStar ? 6 : 0)),
        dimensions: [
          { name: '相关性', score: Math.max(35, base + 6) },
          { name: 'STAR完整度', score: hasStar ? Math.min(90, base + 10) : Math.max(30, base - 12) },
          { name: '量化程度', score: hasNumber ? Math.min(92, base + 14) : Math.max(25, base - 18) },
          { name: '表达清晰度', score: Math.min(88, base + 4) }
        ],
        strengths: [
          hasNumber ? '回答中包含具体数字，结果可衡量，这是加分项。' : '回答覆盖了问题的主要方面，没有明显跑题。',
          '能结合自己简历中的经历作答，可信度较高。',
          len > 120 ? '细节充分，面试官能够理解你的具体动作。' : '表达简洁，没有冗长的铺垫。'
        ],
        improvements: [
          hasStar ? 'STAR 结构基本完整，但「结果」部分可以再明确你个人贡献的边界。' : '建议按情境—任务—行动—结果组织，尤其是把「我做了什么」和「团队做了什么」分开。',
          hasNumber ? '数字已有，但可以补充对比基线，例如从多少提升到多少。' : '补充可量化的结果，例如转化率、效率提升、用户规模，会让回答更有说服力。',
          '回答要紧扣题目问的场景，主动把简历里的方法迁移到目标岗位，说明哪些经验可复用，不要停在通用描述。'
        ],
        followup: '如果重来一次，你会在这件事上做哪一点不同的决定？为什么？'
      };
    },
    suggest: function (ctx) {
      var answer = ctx.answer || '';
      var exps = ctx.experiences || [];
      var first = String(exps[0] || '');
      var cut = first.indexOf('：');
      var contextText = cut >= 0 ? first.slice(0, cut) : '';
      var body = (cut >= 0 ? first.slice(cut + 1) : first).replace(/。$/, '');
      var actions = [], results = [];
      body.split('；').forEach(function (part) {
        var p = part.replace(/^我/, '').trim();
        if (!p) return;
        if (/^最终/.test(p)) results.push(p.replace(/^最终/, ''));
        else actions.push(p);
      });
      var a0 = actions[0] || '负责这段经历里最核心的一块工作';
      var a1 = actions[1] || '';
      var a2 = actions[2] || '';
      var resultText = results.join('；') || '完成了这段工作并沉淀了可复用的方法';
      var quant = meaningfulQuant(exps.join(' '));

      var star = [
        { label: '背景', text: contextText
          ? '当时我在「' + contextText + '」，这段经历围绕' + a0 + '展开。'
          : '当时的场景是' + a0 + '。' },
        { label: '任务', text: '我的任务是' + a0 + (a1 ? '，同时要推进' + a1 : '') + '。' },
        { label: '行动', text: '我先' + a0 + (a1 ? '；接着' + a1 : '') + (a2 ? '；然后' + a2 : '') + '。' },
        { label: '结果', text: '最终' + resultText + '；其中我独立负责的是' + a0 + '，团队配合完成其余环节。' }
      ];
      var reference = contextText
        ? '当时我在「' + contextText + '」。' + star[1].text + star[2].text + star[3].text
        : star[0].text + star[1].text + star[2].text + star[3].text;

      var weakSpots = [];
      if (answer.length > 0 && answer.length < 60) {
        weakSpots.push({
          original: clauseText(answer, 1),
          problem: '回答偏短，缺少情境与动作的细节，面试官无法判断你具体做了什么。',
          rewrite: '按「背景—任务—我做了什么—结果」四步展开，每步至少一句具体动作。'
        });
      }
      if (!meaningfulQuant(answer).length) {
        weakSpots.push({
          original: '回答里没有带指标含义的结果',
          problem: '结果不可衡量，面试官无法判断这件事的影响有多大；年份和无单位的小数字不算结果。',
          rewrite: quant.length
            ? '补一个你简历里真实存在的量化结果（如「' + quant[0] + '」），并说明计算口径。'
            : '补一个你简历里真实存在的结果数字或明确产出，并说明计算口径。'
        });
      }
      if (!/背景|情境|当时|任务|于是|行动|最终|结果/.test(answer)) {
        weakSpots.push({
          original: '叙事没有区分「当时的情况」和「我采取的行动」',
          problem: '缺 STAR 结构，容易讲成一堆结论，面试官抓不到你的个人贡献。',
          rewrite: '用「当时……我的任务是……我做了三件事……最终……」把句子串起来。'
        });
      }
      if (!weakSpots.length) {
        weakSpots.push({
          original: '整体表达完整，但个人贡献边界仍可更清晰',
          problem: '「我」和「团队」的动作混在一起，追问时容易被质疑。',
          rewrite: '把属于团队的部分和属于你的决策分开说，明确「我负责的是其中哪一步」。'
        });
      }

      return {
        star: star,
        reference: reference,
        weakSpots: weakSpots.slice(0, 4),
        note: '这版示范用你简历里的真实经历写成；细节与事实不符时，请按你自己做过的事调整，不要照抄。'
      };
    },
    verify: function (ctx) {
      var answer = ctx.answer || '';
      var resume = ctx.resume || '';
      var claims = [];
      var seen = {};

      // 只抽取带指标含义的量化结果；年份与孤立小数字不参与对账
      var resumeTokens = meaningfulQuant(resume).map(function (t) { return t.replace(/\s/g, ''); });
      meaningfulQuant(answer).slice(0, 5).forEach(function (raw) {
        var token = raw.trim();
        var normalized = token.replace(/\s/g, '');
        if (seen[normalized]) return;
        seen[normalized] = 1;
        var inResume = resumeTokens.indexOf(normalized) !== -1;
        claims.push({
          text: '提到量化结果「' + token + '」',
          status: inResume ? 'supported' : 'unverifiable',
          evidence: inResume ? '简历中出现过相同的量化结果，可对应到原始经历' : '简历中未找到该结果，面试中容易被追问计算口径',
          detail: inResume ? '数字有据可查，可以放心展开讲计算口径。' : '如果这是估算，请说明计算方式；如果只是参考值，建议换成你简历里的真实结果。'
        });
      });

      // 检查强角色词：只有当简历出现同一个词时才算有依据
      ['主导', '独立负责', '带领', '从0到1', '从 0 到 1', '统筹'].forEach(function (w) {
        if (answer.indexOf(w) !== -1 && claims.length < 6) {
          var normalizedW = w.replace(/\s/g, '');
          var backed = resume.replace(/\s/g, '').indexOf(normalizedW) !== -1;
          var participated = resume.indexOf('参与') !== -1 || resume.indexOf('协助') !== -1;
          claims.push({
            text: '使用「' + w + '」描述自己的角色',
            status: backed ? 'supported' : (participated ? 'exaggerated' : 'unverifiable'),
            evidence: backed ? '简历中出现了同等的角色表述' : (participated ? '简历只写了参与/协助，未体现该层级的主导角色' : '简历未提及该角色层级'),
            detail: backed ? '角色表述与简历一致。' : '强角色词会被重点追问。若实际是参与者，改成「我负责其中的某一步」更稳妥。'
          });
        }
      });

      if (!claims.length) {
        claims.push({
          text: '回答中未检出可核实的具体事实声明',
          status: 'unverifiable',
          evidence: '缺少数字、时间或明确角色',
          detail: '回答偏概括，面试官无法验证真实性。建议补一个具体项目、一个数字或一个动作。'
        });
      }

      var risky = claims.filter(function (c) { return c.status !== 'supported'; }).length;
      return {
        risk: risky === 0 ? 'low' : risky <= 1 ? 'medium' : 'high',
        claims: claims,
        summary: risky === 0
          ? '回答中的事实声明与简历一致，可以继续深挖细节。'
          : '有 ' + risky + ' 处声明缺少简历依据，建议改成你真实做过的事，或准备好解释口径。'
      };
    },
    report: function (ctx) {
      var reviews = ctx.reviews || [];
      var requirements = ctx.requirements || [];
      var scores = reviews.map(function (r) { return Number(r.score) || 0; });
      var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / (scores.length || 1));
      var lowScores = reviews.filter(function (r) { return (Number(r.score) || 0) < 65; });
      var verifySummary = ctx.verifySummary || {};

      var gaps = [];
      reviews.forEach(function (r) {
        (r.improvements || []).forEach(function (imp) {
          if (imp.indexOf('量化') !== -1 || imp.indexOf('数字') !== -1) {
            if (gaps.indexOf('结果缺少量化，说服力不足') === -1) gaps.push('结果缺少量化，说服力不足');
          }
          if (imp.indexOf('STAR') !== -1 || imp.indexOf('结构') !== -1) {
            if (gaps.indexOf('叙事结构松散，行动与结果边界不清') === -1) gaps.push('叙事结构松散，行动与结果边界不清');
          }
          if (imp.indexOf('岗位') !== -1 || imp.indexOf('场景') !== -1 || imp.indexOf('迁移') !== -1) {
            if (gaps.indexOf('经历场景与目标岗位存在距离，迁移表达不足') === -1) gaps.push('经历场景与目标岗位存在距离，迁移表达不足');
          }
        });
      });
      if (!gaps.length) gaps.push('追问环节的深层细节还可以更扎实');

      var strengths = [];
      if (reviews.some(function (r) { return meaningfulQuant(r.answer || '').length > 0; })) strengths.push('有数据意识，能主动给出带指标含义的结果');
      if (reviews.some(function (r) { return (r.followups || []).length && (r.followupAvg || 0) >= 60; })) strengths.push('面对追问能守住主要事实，细节经得起深挖');
      if (verifySummary.risk === 'low') strengths.push('回答与简历一致，没有明显的包装过度');
      if (!strengths.length) strengths.push('能够完整回答问题，没有明显跑题');

      // 覆盖度用 3-4 字滑动窗口匹配，兼容「数据分析 / 分析数据」这类倒装表达
      var stopChars = /[，。、（）()：:]/g;
      var filler = /负责|通过|参与|进行|完成|主导|协助|以及|的|和|与|及|对|为/g;
      var coverage = requirements.map(function (req) {
        var clean = req.replace(stopChars, '').replace(filler, ' ');
        var keys = [];
        (clean.match(/[\u4e00-\u9fa5A-Za-z]{3,}/g) || []).forEach(function (chunk) {
          for (var len = 4; len >= 3; len--) {
            for (var i = 0; i + len <= chunk.length; i++) keys.push(chunk.slice(i, i + len));
          }
        });
        var hit = reviews.some(function (r) {
          var text = (r.question || '') + (r.answer || '');
          return keys.some(function (k) {
            if (text.indexOf(k) !== -1) return true;
            if (k.length === 4 && text.indexOf(k.slice(2) + k.slice(0, 2)) !== -1) return true;
            return false;
          });
        });
        return {
          requirement: req,
          covered: hit,
          evidence: hit
            ? '回答中出现了相关的业务关键词，可作为面试素材；注意仍需补具体证据'
            : '本次演练未覆盖，面试被问到时需提前准备'
        };
      });

      var focusReq = requirements[0] ? short(requirements[0], 24) : '目标岗位的核心要求';
      var actions = [];
      if (gaps.indexOf('结果缺少量化，说服力不足') !== -1) {
        actions.push({
          priority: 'P0', title: '把每段经历的结果补上数字',
          what: '为你简历里每段实习各准备一个可量化的结果，例如转化率、效率提升、用户规模、成本节约。',
          how: '用「动作 → 指标 → 前后数值 → 计算口径」四步重写，写在卡片上，每次作答前扫一眼。没有精确数字时用可解释的估算并说明口径。',
          why: '这是本次演练跨题目反复出现的失分点，也是面试官判断真实性的最快入口。'
        });
      }
      if (gaps.indexOf('叙事结构松散，行动与结果边界不清') !== -1) {
        actions.push({
          priority: 'P0', title: '用 STAR 拆分你的核心故事',
          what: '选 3 个最高频的面试故事，按情境、任务、行动、结果四段写下来。',
          how: '每段控制在 90 秒内；把「团队做了什么」和「我做了什么」分两行写，作答时只讲自己那一行。',
          why: '结构混乱会让面试官抓不到重点，也容易在追问时暴露贡献边界不清。'
        });
      }
      if (verifySummary.risk !== 'low') {
        actions.push({
          priority: 'P0', title: '清理回答里没有简历依据的表述',
          what: '把本次一致性校验标为「无法核实」和「可能夸大」的声明逐条改掉或准备好解释。',
          how: '每个存疑数字要么换成简历里的真实数字，要么准备好计算公式；每个强角色词降到实际层级，例如把「主导」改成「负责其中一步」。',
          why: '面试官对简历注水的敏感度极高，一处对不上会连带否定其他回答的可信度。'
        });
      }
      actions.push({
        priority: 'P1', title: '把既有经历翻译成目标岗位语言',
        what: '针对「' + focusReq + '」，把每段经历按 JD 使用的关键词重新描述。',
        how: '找一段你做过的事，分别写「原版本」和「面向目标岗位的版本」，对比用词差异；再用这套语言回答「你为什么转方向」。',
        why: '你的经历与目标岗位场景存在距离，直接搬运会被认为不理解这个岗位。'
      });
      actions.push({
        priority: 'P1', title: '为宝洁八大问准备可复用母题',
        what: '准备 4 个真实故事，分别对应说服他人、团队冲突、压力下的决策、失败复盘。',
        how: '每个故事写成 200 字的核心版本，标注可以适配哪几类问题；一周内对着镜子讲三遍，录下来回听。',
        why: '八大问几乎必考，临场编故事容易前后矛盾，母题能让回答稳定。'
      });
      actions.push({
        priority: 'P2', title: '补一次真实面试检验',
        what: '把这份报告里的 P0 项改完后，找一次真实面试或模拟面试验证。',
        how: '面完立刻记录被问到的问题和自己的回答，与本报告对照，看哪些改进真的生效。',
        why: '模拟反馈再准也是推测，只有真实面试结果才能验证改进是否有效。'
      });

      var headline = avg >= 75
        ? '整体表现扎实，下一步重点是把优势变成稳定输出，并补齐岗位场景的表达差距。'
        : avg >= 60
          ? '基本面具备，但存在跨题目反复出现的失分点，优先解决 P0 项再面试。'
          : '当前回答距离岗位要求有明显差距，建议先按 P0 项重写核心故事再继续演练。';
      if (lowScores.length) headline += ' 本次有 ' + lowScores.length + ' 道题低于 65 分，值得单独复盘。';

      return {
        headline: headline,
        profile: { strengths: strengths, gaps: gaps.slice(0, 3) },
        coverage: coverage,
        actions: actions
      };
    },
    followups: function (ctx) {
      var q = ctx.question || '';
      var a = ctx.answer || '';
      // 从回答里取一个具体名词，让追问"咬住"用户的原话（不再依赖样例专有词）
      var m = a.match(/[\u4e00-\u9fa5]{2,6}(?:模块|系统|平台|项目|流程|方案|数据|用户|实验|指标|工具|原型|需求)/) ||
        a.match(/[A-Za-z]{3,12}/) || a.match(/\d+(?:\.\d+)?%?/);
      var focus = m ? m[0] : '';
      var base = focus ? '你刚才提到「' + focus + '」，' : '你刚才的回答里，';
      var questions;
      if (q.indexOf('优先级') !== -1 || q.indexOf('研发') !== -1) {
        questions = [
          base + '当时具体有哪几个方案摆在桌面上？你用什么标准排的顺序？',
          '如果研发负责人不同意你的优先级判断，你打算怎么说服他？说说你会拿什么证据。',
          '现在回头看，这次排序有没有判断失误的地方？下一次你会怎么调整？'
        ];
      } else if (q.indexOf('说服') !== -1 || q.indexOf('团队') !== -1) {
        questions = [
          base + '对方当时反对的具体理由是什么？你第一反应是怎么应对的？',
          '除了你用的办法，还有没有别的路径？为什么没选那条？',
          '这件事里哪些是团队其他人的功劳？你的贡献边界在哪里？'
        ];
      } else {
        questions = [
          base + '能说一个具体的细节吗？当时这个决定是怎么做出来的？',
          '有没有另一种做法？你为什么排除了它？',
          '如果重来一次，你会改哪一步？为什么？'
        ];
      }
      var intents = ['考察细节真实性', '考察决策与取舍', '考察复盘与贡献边界'];
      return {
        questions: questions.map(function (text, i) {
          return { text: text, intent: intents[i], level: i + 1 };
        })
      };
    }
  };

  // ---------- English engine ----------
  // 与中文引擎结构完全对齐，但所有自然语言字段只用英文成句，不夹带中文。
  var EN_DIM_NAMES = ['Hard-skill keyword coverage', 'Semantic similarity', 'Experience relevance', 'Quantified results'];
  function enExps(ctx) {
    return (ctx.parse && ctx.parse.experiences) || ctx.experiences ||
      extractExperiences(ctx.resume || '', 'en');
  }
  function enExcerpt(exp) {
    var s = String(exp || '');
    var i = s.indexOf(': ');
    var org = i >= 0 ? s.slice(0, i) : '';
    var body = i >= 0 ? s.slice(i + 2) : s;
    if (!/[.!?]$/.test(body)) body += '.';
    return (org ? 'At ' + org + ', ' : '') + body;
  }

  var enResponders = {
    parse: function (ctx) {
      return { experiences: extractExperiences(ctx.resume, 'en'), requirements: extractRequirements(ctx.jd) };
    },
    score: function (ctx) {
      var base = mockResponders.score(ctx);
      var dims = base.dimensions.map(function (d, i) {
        return {
          name: EN_DIM_NAMES[i] || d.name,
          score: d.score,
          evidence: [
            'Share of JD keywords found in the resume, scored from the actual keyword list.',
            'Overlap between the summarised experience and the JD requirements.',
            'How much of the extracted experience is relevant to this role.',
            'Count of numbers with a real metric meaning; years are excluded.'
          ][i] || d.evidence
        };
      });
      var total = Math.round(dims[0].score * 0.4 + dims[1].score * 0.3 + dims[2].score * 0.2 + dims[3].score * 0.1);
      var verdict = total >= 85 ? 'comfortably above the 70-point pass line'
        : total >= 70 ? 'just above the 70-point pass line, so a small swing could drop it'
          : 'below the 70-point pass line';
      return {
        dimensions: dims,
        missingKeywords: base.missingKeywords,
        summary: 'ATS score ' + total + ', ' + verdict + '. ' + (base.missingKeywords || []).length +
          ' JD requirements still lack supporting evidence in the resume; add transferable proof first.'
      };
    },
    advice: function (ctx) {
      var s = ctx.score || {};
      var items = (s.missingKeywords || []).slice(0, 4).map(function (k) {
        return {
          title: 'Resume does not evidence "' + k + '"',
          detail: 'This is an explicit JD requirement with no matching wording in the uploaded resume. Both ATS and the interviewer will notice the gap.',
          suggestion: 'Add one concrete action or result tied to "' + k + '" in a relevant experience; if you have not done it, explain transferable skills instead of stuffing keywords.'
        };
      });
      ((s.dimensions || []).filter(function (d) { return Number(d.score) < 60; })).slice(0, 2).forEach(function (d) {
        items.push({
          title: d.name + ' is weak (' + d.score + ')',
          detail: d.evidence || 'This dimension scored low in the current match.',
          suggestion: 'Rewrite your most relevant experience using the JD wording and add concrete actions and results as evidence.'
        });
      });
      while (items.length < 3) items.push({
        title: 'Key experience lacks verifiable detail',
        detail: 'The experience is described too generally, so the evidence chain breaks under follow-up questions.',
        suggestion: 'Rewrite one key experience as Context - My task - My actions - Result, and state which steps you owned.'
      });
      return { items: items.slice(0, 5) };
    },
    briefing: function (ctx) {
      var company = ctx.company || 'the target company';
      var jd = ctx.jd || '';
      var role = roleOf(jd);
      var reqs = extractRequirements(jd).slice(0, 4);
      var keys = jdKeywords(jd).slice(0, 8);
      var research = ctx.companyResearch || {};
      return {
        content: [
          '[Company and role] You are interviewing for ' + role + ' at ' + company + '. This brief is built from the JD you supplied and the public material retrieved, not a generic template.',
          '',
          '[Business and vision] ' + (research.status === 'found'
            ? 'Public sources: ' + short(research.business, 180) + ' Vision: ' + short(research.vision, 130) + ' Source: ' + short(research.source, 70) + '.'
            : 'No public material was found. Add an official company description before relying on this section; no business or vision will be invented here.'),
          '',
          '[Candidate traits this company favours] ' + (research.traits && research.traits.length
            ? research.traits.map(function (t, i) { return (i + 1) + '. ' + t; }).join(' ')
            : 'No public evidence yet. Derive these from the JD requirements and confirm with the careers page or interview reports.') +
            ' (Inferred from public material and the JD, not an official statement.)',
          '',
          '[Core responsibilities] ' + (reqs.length ? reqs.map(function (d, i) { return (i + 1) + '. ' + d; }).join(' ') : 'The JD gives no explicit duty lines; follow the wording you pasted.'),
          '',
          '[Typical capability requirements] ' + (keys.length
            ? 'The JD repeatedly asks for: ' + keys.join(', ') + '. Try to land each story on one or two of these.'
            : 'Go back to the JD and list every requirement line as your preparation checklist.'),
          '',
          '[What interviews usually probe] First, "what did you actually do" against the duties above; second, "how do you prove" each capability keyword; third, why ' + company + '. Behavioural questions about persuading others, team conflict and failure reviews come up almost every time, so prepare reusable stories.'
        ].join('\n'),
        probe: 'You are interviewing for ' + role + ' at ' + company + '. Reduce this JD to the two most important things the interview will assess, explain the evidence for your judgement, then prove one of them with a real experience from your resume and name the evidence you still lack. Answer in about two minutes.'
      };
    },
    questions: function (ctx) {
      var company = ctx.company || 'the target company';
      var exps = enExps(ctx);
      var keys = jdKeywords(ctx.jd);
      var role = roleOf(ctx.jd);
      var e0 = exps[0] || ('a real experience relevant to ' + role);
      var e1 = exps[1] || e0;
      var focus = 'the core requirements of the JD';
      var research = ctx.companyResearch || {};
      return {
        questions: [
          {
            type: 'JD-tailored', title: 'One experience on your resume reads: ' + enExcerpt(e0) +
              ' Walk me through it using Context - Task - Action - Result: what problem were you solving, what exactly did you do, how did it end, and which steps did you personally own?',
            hint: 'Land on concrete actions and results that carry a real metric; separate "what I did" from "what the team did" and connect it to ' + focus + '.'
          },
          {
            type: 'JD-tailored', title: 'You also did: ' + enExcerpt(e1) +
              ' If you transfer that experience into ' + role + ', which methods carry over and which must change? Give one concrete action as an example.',
            hint: 'Explain the boundary and the reason, not just "the skills are transferable"; anchor it in ' + focus + '.'
          },
          {
            type: 'Behavioural', title: 'Tell me about a time you persuaded your team or a cross-functional partner to accept your proposal. Why did they disagree, and what exactly did you do?',
            hint: 'Make the conflict specific, then your actions, then the outcome; avoid generic claims that communication matters.'
          },
          {
            type: 'Company knowledge', title: 'Why do you want to join ' + company + '? ' + (research.status === 'found'
              ? 'Public sources describe it as "' + clauseText(research.business, 2) + '". Based on that business, explain your view of the market and what you can contribute.'
              : 'Using the business information you can find, explain your view of its market and what you can contribute.'),
            hint: 'Name the target company, connect its business to the JD duties, and verify your sources; inference is not an official statement.'
          },
          {
            type: 'Pressure follow-up', title: 'Engineering says there is too much work to finish, while the business side promised a launch this month. How would you handle it?',
            hint: 'Show a prioritisation framework and concrete communication actions, not just "I would coordinate".'
          }
        ]
      };
    },
    feedback: function (ctx) {
      var answer = ctx.answer || '';
      var len = answer.length;
      var base = Math.min(85, 45 + Math.floor(len / 12));
      var hasNumber = meaningfulQuant(answer).length > 0;
      var hasStar = /context|situation|task|action|result|at the time|then|finally|first|initially/i.test(answer);
      return {
        score: Math.max(30, base + (hasNumber ? 8 : 0) + (hasStar ? 6 : 0)),
        dimensions: [
          { name: 'Relevance', score: Math.max(35, base + 6) },
          { name: 'STAR completeness', score: hasStar ? Math.min(90, base + 10) : Math.max(30, base - 12) },
          { name: 'Quantified results', score: hasNumber ? Math.min(92, base + 14) : Math.max(25, base - 18) },
          { name: 'Clarity of expression', score: Math.min(88, base + 4) }
        ],
        strengths: [
          hasNumber ? 'You included concrete numbers, so the result is measurable.' : 'You covered the main aspects of the question without going off topic.',
          'You drew on your own resume experience, which makes the answer credible.',
          len > 120 ? 'Enough detail for the interviewer to follow your actions.' : 'Concise, without a long preamble.'
        ],
        improvements: [
          hasStar ? 'The STAR structure is mostly there, but the Result section should clarify the boundary of your personal contribution.' : 'Structure the answer as Situation - Task - Action - Result, and separate "I did" from "the team did".',
          hasNumber ? 'You have numbers; add a comparison baseline, e.g. from what value to what value.' : 'Add a measurable result such as conversion rate, efficiency gain or user scale.',
          'Stay on the scenario in the question and actively transfer your methods into the target role; name what carries over instead of staying generic.'
        ],
        followup: 'If you could do it again, which single decision would you change, and why?'
      };
    },
    suggest: function (ctx) {
      var answer = ctx.answer || '';
      var exps = enExps(ctx);
      var first = String(exps[0] || '');
      var i = first.indexOf(': ');
      var org = i >= 0 ? first.slice(0, i) : '';
      var body = (i >= 0 ? first.slice(i + 2) : first).replace(/\.$/, '');
      var parts = body.split(';').map(function (p) { return p.trim(); }).filter(Boolean);
      var a0 = (parts[0] || 'I owned the core part of this experience').replace(/^I /i, '');
      var a1 = (parts[1] || '').replace(/^I /i, '');
      var a2 = (parts[2] || '').replace(/^I /i, '');
      var result = (parts[parts.length - 1] || 'the work was delivered and the method was reusable').replace(/^As a result,?\s*/i, '');
      var quant = meaningfulQuant(exps.join(' ')).map(enMetric);
      var star = [
        { label: 'Context', text: (org ? 'I was at ' + org + '. ' : '') + 'The work centred on ' + a0 + '.' },
        { label: 'Task', text: 'My task was to ' + a0 + (a1 ? ', while also moving ' + a1 + ' forward' : '') + '.' },
        { label: 'Action', text: 'First I ' + a0 + (a1 ? '; then ' + a1 : '') + (a2 ? '; after that ' + a2 : '') + '.' },
        { label: 'Result', text: 'As a result, ' + result + '. I personally owned ' + a0 + ', with the team covering the remaining steps.' }
      ];
      var reference = (org ? 'I was at ' + org + '. ' : '') + star[1].text + ' ' + star[2].text + ' ' + star[3].text;
      var weakSpots = [];
      if (answer.length > 0 && answer.length < 60) weakSpots.push({
        original: clauseText(answer, 1),
        problem: 'The answer is too short; without context and actions the interviewer cannot tell what you did.',
        rewrite: 'Expand in four steps - Context, Task, What I did, Result - with at least one concrete action each.'
      });
      if (!meaningfulQuant(answer).length) weakSpots.push({
        original: 'No result with a real metric in the answer',
        problem: 'The impact is unmeasurable; years and bare small numbers do not count as results.',
        rewrite: quant.length ? 'Add a real metric from your resume (e.g. ' + quant[0] + ') and explain how it was calculated.' : 'Add a real result number or concrete deliverable and explain the calculation.'
      });
      if (!/context|situation|at the time|task|then|action|finally|result|first/i.test(answer)) weakSpots.push({
        original: 'The narrative does not distinguish the situation from your actions',
        problem: 'Without a STAR structure the answer becomes a list of conclusions and your contribution gets lost.',
        rewrite: 'Use "At the time... My task was... I did three things... In the end..." to connect the sentences.'
      });
      if (!weakSpots.length) weakSpots.push({
        original: 'Complete answer, but the boundary of your contribution could be clearer',
        problem: 'Mixing "I" and "we" invites tough follow-ups.',
        rewrite: 'Separate what the team did from your own decisions, and state which single step you owned.'
      });
      return {
        star: star,
        reference: reference,
        weakSpots: weakSpots.slice(0, 4),
        note: 'This model answer is written from your real resume experience; adjust anything that does not match what you actually did rather than reading it verbatim.'
      };
    },
    verify: function (ctx) {
      var answer = ctx.answer || '', resume = ctx.resume || '';
      var claims = [], seen = {};
      var resumeTokens = meaningfulQuant(resume);
      meaningfulQuant(answer).slice(0, 5).forEach(function (raw) {
        var token = raw.trim().replace(/\s/g, '');
        if (seen[token]) return;
        seen[token] = 1;
        var backed = resumeTokens.indexOf(token) !== -1;
        claims.push({
          text: 'Mentions the quantified result "' + token + '"',
          status: backed ? 'supported' : 'unverifiable',
          evidence: backed ? 'The same figure appears in the resume' : 'No matching figure found in the resume',
          detail: backed ? 'The number is traceable; explain the calculation with confidence.' : 'If this is an estimate, explain the method; otherwise replace it with a real figure from your resume.'
        });
      });
      [['led', 'led'], ['owned', 'owned'], ['drove', 'drove'], ['from scratch', 'from scratch'], ['single-handedly', 'single-handedly']]
        .forEach(function (pair) {
          if (answer.toLowerCase().indexOf(pair[0]) !== -1 && claims.length < 6) {
            var backed = resume.toLowerCase().indexOf(pair[0]) !== -1;
            var soft = /assisted|supported|contributed|participated/i.test(resume);
            claims.push({
              text: 'Describes your role as "' + pair[1] + '"',
              status: backed ? 'supported' : (soft ? 'exaggerated' : 'unverifiable'),
              evidence: backed ? 'The resume uses the same role wording' : (soft ? 'The resume only says assisted / supported' : 'The resume does not state that level of ownership'),
              detail: backed ? 'Role wording matches the resume.' : 'Strong ownership claims get probed hard. If you were a contributor, say which single step you owned instead.'
            });
          }
        });
      if (!claims.length) claims.push({
        text: 'No verifiable factual claims detected',
        status: 'unverifiable', evidence: 'No numbers, dates or explicit role', detail: 'The answer is too general; add one project, one number or one concrete action.'
      });
      var risky = claims.filter(function (c) { return c.status !== 'supported'; }).length;
      return {
        risk: risky === 0 ? 'low' : risky <= 1 ? 'medium' : 'high',
        claims: claims,
        summary: risky === 0
          ? 'Factual claims match the resume; you can safely go deeper into detail.'
          : risky + ' claim(s) lack resume evidence; replace them with what you really did or prepare an explanation.'
      };
    },
    followups: function (ctx) {
      var q = ctx.question || '', a = ctx.answer || '';
      var m = a.match(/[A-Za-z]{3,16}(?:\s+[A-Za-z]{3,16})?/) || a.match(/\d+(?:\.\d+)?%?/);
      var focus = m ? m[0] : '';
      var base = focus ? 'You mentioned "' + focus + '"; ' : 'In your answer, ';
      var questions = /prioriti|engineering|launch/i.test(q)
        ? [base + 'which options were actually on the table, and what criteria did you use to rank them?',
           'If the engineering lead disagreed with your ranking, how would you persuade them? What evidence would you bring?',
           'Looking back, where did that ranking go wrong, and what would you change next time?']
        : /persuad|team|conflict/i.test(q)
          ? [base + 'what exactly was their objection, and what was your first move?',
             'What other path was available, and why did you rule it out?',
             'Which parts belong to other people on the team, and where is your contribution boundary?']
          : [base + 'can you give me one concrete detail about how that decision was made?',
             'Was there another approach? Why did you exclude it?',
             'If you did it again, which step would you change, and why?'];
      var intents = ['Tests factual detail', 'Tests trade-offs and decisions', 'Tests review and contribution boundary'];
      return { questions: questions.map(function (text, idx) { return { text: text, intent: intents[idx], level: idx + 1 }; }) };
    },
    report: function (ctx) {
      var reviews = ctx.reviews || [], requirements = ctx.requirements || [];
      var scores = reviews.map(function (r) { return Number(r.score) || 0; });
      var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / (scores.length || 1));
      var verifySummary = ctx.verifySummary || {};
      var text = reviews.map(function (r) { return (r.improvements || []).join(' '); }).join(' ');
      var gaps = [];
      if (/quant|number|metric/i.test(text)) gaps.push('Results lack quantification, which weakens the answer');
      if (/STAR|structure/i.test(text)) gaps.push('Loose narrative; the boundary between actions and results is unclear');
      if (/role|scenario|transfer|migration/i.test(text)) gaps.push('Experience scenarios differ from the target role; transfer is poorly expressed');
      if (!gaps.length) gaps.push('Detail under follow-up questions could be stronger');
      var strengths = [];
      if (reviews.some(function (r) { return meaningfulQuant(r.answer || '').length > 0; })) strengths.push('Uses metrics proactively to make results measurable');
      if (reviews.some(function (r) { return (r.followupAvg || 0) >= 60; })) strengths.push('Holds the main facts under follow-up questioning');
      if (verifySummary.risk === 'low') strengths.push('Answers consistent with the resume, no obvious over-claiming');
      if (!strengths.length) strengths.push('Answers the questions fully without going off topic');
      var coverage = requirements.map(function (req) {
        var words = (String(req).match(/[A-Za-z]{3,}|[\u4e00-\u9fa5]{2,}/g) || []).slice(0, 8);
        var hit = reviews.some(function (r) {
          var t = ((r.question || '') + ' ' + (r.answer || '')).toLowerCase();
          return words.some(function (w) { return t.indexOf(w.toLowerCase()) !== -1; });
        });
        return { requirement: req, covered: hit, evidence: hit ? 'Related wording appears in an answer; still needs concrete evidence' : 'Not covered in this session; prepare it before the interview' };
      });
      var actions = [];
      if (gaps[0] && /quant/i.test(gaps[0])) actions.push({
        priority: 'P0', title: 'Attach a number to every experience',
        what: 'Prepare one measurable result per internship: conversion, efficiency, user scale or cost saving.',
        how: 'Rewrite with Action - Metric - Before/after - Calculation, keep it on a card and scan it before answering. Use a explained estimate when exact data is unavailable.',
        why: 'This was the recurring weak point across questions and the fastest way an interviewer tests credibility.'
      });
      if (gaps.some(function (g) { return /narrative|structure/i.test(g); })) actions.push({
        priority: 'P0', title: 'Break your core stories into STAR',
        what: 'Pick your three most-used stories and write Situation, Task, Action, Result.',
        how: 'Keep each under 90 seconds; write "team did" and "I did" on separate lines and only speak your line.',
        why: 'A loose structure hides your point and exposes unclear contribution under follow-ups.'
      });
      if (verifySummary.risk !== 'low') actions.push({
        priority: 'P0', title: 'Remove claims with no resume evidence',
        what: 'Fix every claim flagged as unverifiable or exaggerated in the consistency check.',
        how: 'Replace each doubtful number with a real one or prepare the formula; downgrade strong ownership words to your actual level.',
        why: 'Interviewers are highly sensitive to resume inflation; one mismatch undermines everything else.'
      });
      actions.push({
        priority: 'P1', title: 'Translate your experience into the target role language',
        what: 'Rephrase each experience using the JD keywords, starting with ' + (requirements[0] ? short(requirements[0], 40) : 'the core requirement') + '.',
        how: 'Write an "original" and a "role-facing" version of one story, compare the wording, then answer "why the switch" in that language.',
        why: 'Reusing the original wording makes you look like you do not understand this role.'
      });
      actions.push({
        priority: 'P1', title: 'Prepare reusable behavioural stories',
        what: 'Four real stories covering persuasion, team conflict, decisions under pressure and failure review.',
        how: 'Write a 200-word core version of each, tag which question types it fits, and rehearse aloud three times with recordings.',
        why: 'Behavioural questions are near-certain; improvising on the spot causes contradictions.'
      });
      actions.push({
        priority: 'P2', title: 'Validate with a real interview',
        what: 'After fixing the P0 items, test them in a real or mock interview.',
        how: 'Log the questions and your answers immediately after, then compare with this report to see which changes actually worked.',
        why: 'Simulated feedback is still inference; only a real interview validates the improvement.'
      });
      var headline = avg >= 75
        ? 'Solid overall; next, make strengths repeatable and close the wording gap to this role.'
        : avg >= 60
          ? 'The fundamentals are there, but the same weaknesses recur across questions - fix the P0 items before interviewing.'
          : 'Answers are clearly short of the role requirements; rewrite core stories against the P0 items before more practice.';
      return { headline: headline, profile: { strengths: strengths, gaps: gaps.slice(0, 3) }, coverage: coverage, actions: actions };
    }
  };

  /**
   * Mock 调用：模拟网络延迟后，基于 ctx 里的真实材料返回结果
   */
  function call(task, ctx) {
    var c = ctx || {};
    var responder = (c.lang === 'en' && enResponders[task]) ? enResponders[task] : mockResponders[task];
    if (!responder) return Promise.reject(new Error('未知的本地任务：' + task));
    var delay = 320 + Math.random() * 280;
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(responder(c)); }, delay);
    });
  }

  global.InterUData = {
    prompts: prompts,
    samples: samples,
    focusAreas: focusAreas,
    meaningfulQuant: meaningfulQuant,
    mock: { call: call }
  };
})(typeof window !== 'undefined' ? window : globalThis);
