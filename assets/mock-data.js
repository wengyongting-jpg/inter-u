/*
 * Inter U · Prompt 模板 + Mock 引擎
 * prompts：所有 AI 任务的输出契约集中在这里，便于切换模型时保持一致。
 * mock：内置一套完整的演示数据，无 API Key 也能走通六阶段。
 */
(function (global) {
  'use strict';

  // ---------- Prompt 模板：统一 JSON 契约 ----------
  var prompts = {
    parse: function (ctx) {
      return [
        '请解析岗位 JD 与候选人简历，输出 JSON 对象，格式为：',
        '{"experiences":["经历1（只来自简历，含公司/项目/成果）",...],"requirements":["岗位核心要求1（只来自 JD）",...]}',
        'experiences 只从简历提取 3-6 条真实经历，不要把技能清单或 JD 内容当作经历；requirements 只从 JD 提取 4-8 条核心要求，不要从简历提取。',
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
        '分数为 0-100 的整数，必须客观，不要一律给高分。只输出 JSON。',
        '\n【岗位 JD】\n' + ctx.jd,
        '\n【解析结果】\n' + JSON.stringify(ctx.parse)
      ].join('\n');
    },
    advice: function (ctx) {
      return [
        '根据 ATS 评分结果给出 3-5 条可执行的简历优化建议，输出 JSON 对象，格式为：',
        '{"items":[{"title":"问题标题","detail":"为什么影响匹配","suggestion":"具体改法或可替换的表述"}]}',
        '只输出 JSON。',
        '\n【评分结果】\n' + JSON.stringify(ctx.score)
      ].join('\n');
    },
    briefing: function (ctx) {
      return [
        '为完全不了解该岗位的候选人生成一份入门科普，输出 JSON 对象，格式为：',
        '{"content":"分段的简体中文说明，包含：岗位定位、核心职责、典型能力要求、面试常见考察点",',
        '"quiz":{"question":"检验理解的小问题","options":["选项A","选项B","选项C"],"correctIndex":0,"explanation":"解析"}}',
        'content 中可使用 \n 换行，不要使用 Markdown 标题符号；开头要点名目标公司，并说明这家公司做/what 业务，不要写成通用科普。只输出 JSON。',
        '\n【目标公司名称】\n' + (ctx.company || '未提供，请以「目标公司」指代，不要编造具体公司'),
        '\n【岗位 JD】\n' + ctx.jd
      ].join('\n');
    },
    questions: function (ctx) {
      return [
        '根据 JD、候选人经历和面试模式生成 5 道模拟面试问题，输出 JSON 对象，格式为：',
        '{"questions":[{"type":"JD定制题|宝洁八大问|企业认知题","title":"问题内容","hint":"回答提示"}]}',
        '5 道题中至少包含 2 道紧扣候选人过往经历的 JD 定制题、1 道宝洁八大问（按 JD 场景改写）、1 道企业认知题。',
        '企业认知题必须点名【目标公司名称】，问候选人「为什么选择这家公司、对这家公司业务的理解」；不要把候选人过往实习的公司当成目标公司。',
        '问题要具体、有追问空间，不要泛泛而谈。只输出 JSON。',
        '\n【目标公司名称】\n' + (ctx.company || '未提供，企业认知题用「目标公司」指代，不要编造具体名字'),
        '\n【岗位 JD】\n' + ctx.jd,
        '\n【候选人经历】\n' + JSON.stringify(ctx.parse.experiences),
        '\n【公司信息补充】\n' + (ctx.companyInfo || '未提供，请基于 JD 推断')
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
        '你是面试教练。基于候选人的原始回答、评分反馈与简历素材，写一段「参考回答示范」，让用户能照着重新组织语言。输出 JSON 对象，格式为：',
        '{"reference":"参考回答全文，用《》包裹需要用户替换成自己真实细节的片段",',
        '"weakSpots":[{"original":"原回答中的薄弱表述","problem":"为什么不好","rewrite":"建议怎么改"}],',
        '"note":"一句话提示用户如何使用这份示范"}',
        '要求：reference 必须紧扣原题，采用 STAR 结构，用《》明确标出需要用户填自己真实经历的地方，禁止编造用户没做过的具体数字或公司。',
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
        '只检查可核实的事实（数字、时间、公司、项目、角色、成果），不评价表达或结构。',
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

  // ---------- 样例材料 ----------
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

  // ---------- Mock 引擎：按 task 返回预设 JSON ----------
  var mockResponders = {
    parse: function () {
      return {
        experiences: [
          '在线教育公司产品实习：负责家长端小程序课程预约模块，访谈 12 位用户，输出 Axure 原型与 PRD，协同研发上线，转化率提升 15%',
          '在线教育公司：通过 Excel 分析预约漏斗，定位时间选择步骤 40% 流失率并提出优化方案',
          '电商平台运营实习：参与新用户增长活动，活动页配置与数据跟踪，新增用户 2000+',
          '校园二手交易平台课程项目：担任产品负责人，完成需求调研、竞品分析与功能设计，使用 SQL 完成基础数据查询'
        ],
        requirements: [
          'B 端产品经理，负责企业客户管理模块的需求调研与产品设计',
          '撰写 PRD 并推动研发落地',
          '通过数据分析定位产品问题，输出优化方案并跟进 AB 实验',
          '跨部门协作：研发、设计、销售，把控需求优先级',
          '客户访谈，提炼 B 端场景真实痛点',
          '熟练使用 Axure 或 Figma 进行原型设计',
          '掌握 SQL 者优先，具备基础数据分析能力',
          '对 SaaS 行业有兴趣'
        ]
      };
    },
    score: function () {
      return {
        dimensions: [
          { name: '硬技能关键词覆盖率', score: 60, evidence: '命中 PRD、Axure、Figma、SQL、用户调研；缺少 AB 实验、SaaS、企业客户管理' },
          { name: '语义相似度', score: 55, evidence: '经历围绕 C 端教育小程序，与 B 端企业服务的场景语义存在差距' },
          { name: '经历相关性', score: 52, evidence: '有产品设计全流程经历，但缺少 B 端 / 企业服务相关项目' },
          { name: '量化成果', score: 68, evidence: '转化率提升 15%、漏斗流失 40%、新增用户 2000+，量化意识较好' }
        ],
        missingKeywords: ['B 端 / 企业服务', 'SaaS', 'AB 实验', '需求优先级', '跨部门协作'],
        summary: '具备产品基本功与量化意识，但 C 端经历与 B 端岗位的场景不匹配，需强化企业服务叙事。'
      };
    },
    advice: function () {
      return {
        items: [
          {
            title: '缺少 B 端 / 企业服务关键词',
            detail: 'JD 明确要求 B 端产品经验，而简历通篇是家长端小程序等 C 端场景，ATS 很难识别相关性。',
            suggestion: '在实习描述开头补充一句定位，例如「面向企业客户的产品设计实践」，并说明与 B 端可迁移的能力。'
          },
          {
            title: '未体现 AB 实验与需求优先级',
            detail: '这两项是 JD 的高频要求，简历中完全没有对应表述。',
            suggestion: '把漏斗优化经历改写为「提出 AB 实验方案验证时间选择器改版，并按影响面 / 开发成本排定需求优先级」。'
          },
          {
            title: '跨部门协作写得过于笼统',
            detail: '只写了「协同 3 名研发」，没有体现与设计、销售等多方协作的过程。',
            suggestion: '改为「与设计、研发、销售三方评审需求，按客户反馈调整优先级，推动功能按期上线」。'
          },
          {
            title: '缺少对 SaaS 行业的主动表达',
            detail: 'JD 提到对 SaaS 有兴趣，简历和项目里都没有相关信号。',
            suggestion: '在项目经历后加一句「持续关注 SaaS 领域，拆解过 XX 产品的客户管理模块」，用具体动作代替兴趣声明。'
          }
        ]
      };
    },
    briefing: function (ctx) {
      var company = ctx.company || '目标公司';
      return {
        content: [
          '【公司与岗位定位】你面试的是「' + company + '」，这是一家企业服务 SaaS 公司。' + company + '的 B 端产品经理服务的是企业客户，核心目标是把企业的业务流程转化为可用、高效的软件产品。和 C 端产品相比，它更强调流程严谨性、角色权限和可配置性，用户口碑往往来自「能不能把活干完」。',
          '',
          '【核心职责】一是需求调研：通过客户访谈、工单和数据分析找到真实痛点；二是产品设计：把模糊需求拆解成 PRD、原型和验收标准；三是跨部门推动：和研发、设计、销售对齐优先级，保证项目按期落地；四是效果验证：用数据和 AB 实验判断改版是否真的解决问题。',
          '',
          '【典型能力要求】结构化的需求拆解能力、基础数据分析（SQL 是加分项）、原型工具（Axure / Figma）、以及能把技术语言和业务语言互相翻译的沟通能力。',
          '',
          '【面试常见考察点】面试官最常问三类问题：你如何从零做一次需求调研、遇到需求和资源冲突时怎么排优先级、以及用数据证明你做的改动有效。宝洁八大问中的「说服他人」「团队冲突」也经常出现在这个岗位上。'
        ].join('\n'),
        quiz: {
          question: '与 C 端产品相比，B 端产品设计最需要优先考虑的是？',
          options: ['视觉风格的年轻化', '业务流程的严谨性与角色权限', '社交传播系数', '首页的转化率'],
          correctIndex: 1,
          explanation: 'B 端产品服务企业协作场景，流程严谨性和权限体系直接决定产品能否被客户采用，是最核心的设计约束。'
        }
      };
    },
    questions: function (ctx) {
      var company = ctx.company || '目标公司';
      return {
        questions: [
          {
            type: 'JD定制题',
            title: '你在在线教育公司负责过家长端小程序的课程预约模块。请讲一次你从用户访谈到功能上线的完整过程，你是怎么确定需求优先级的？',
            hint: '用 STAR 结构，重点讲清「依据什么排序」和「最终取舍了什么」。'
          },
          {
            type: 'JD定制题',
            title: '你提到通过漏斗分析发现时间选择步骤流失率 40%。如果让你在这个 B 端企业客户管理模块上做类似的优化，你会怎么设计验证方案？',
            hint: '把你的数据分析方法迁移到 B 端场景，主动提到 AB 实验和指标定义。'
          },
          {
            type: '宝洁八大问',
            title: '举一个你说服团队或跨部门同事接受你方案的例子。当时对方为什么不同意，你具体做了什么？',
            hint: '突出冲突的具体性、你的行动和最终结果，避免泛泛讲「沟通很重要」。'
          },
          {
            type: '企业认知题',
            title: '你为什么想加入「' + company + '」？结合这家公司的业务，说说你对它所在的企业服务赛道的理解，以及你能贡献什么。',
            hint: '点名目标公司，结合它的业务和 JD 职责作答；说明你为进入这家公司做了哪些具体准备，不要泛泛谈行业。'
          },
          {
            type: '压力追问',
            title: '如果研发告诉你需求太多做不完，而销售又承诺客户这个月必须上线，你会怎么处理？',
            hint: '展示优先级框架和沟通动作，不要只说「我会协调」。'
          }
        ]
      };
    },
    feedback: function (ctx) {
      var answer = (ctx.answer || '');
      var len = answer.length;
      var base = Math.min(85, 45 + Math.floor(len / 12));
      var hasNumber = /\d/.test(answer);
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
          '能结合简历中的真实经历作答，可信度较高。',
          len > 120 ? '细节充分，面试官能够理解你的具体动作。' : '表达简洁，没有冗长的铺垫。'
        ],
        improvements: [
          hasStar ? 'STAR 结构基本完整，但「结果」部分可以再明确你个人贡献的边界。' : '建议按情境—任务—行动—结果组织，尤其是把「我做了什么」和「团队做了什么」分开。',
          hasNumber ? '数字已有，但可以补充对比基线，例如从多少提升到多少。' : '补充可量化的结果，例如转化率、效率提升、用户规模，会让回答更有说服力。',
          '这道题指向 B 端场景，可以主动把 C 端经验迁移过来，说明哪些方法可复用。'
        ],
        followup: '如果重来一次，你会在这件事上做哪一点不同的决定？为什么？'
      };
    },
    verify: function (ctx) {
      var answer = ctx.answer || '';
      var resume = ctx.resume || '';
      var claims = [];
      var seen = {};

      // 从回答中抽取带数字的事实声明，与简历按 token 精确对账
      // 用整个数字串匹配，避免「15%」里的「5」被误认为简历有「5 人」
      var numRe = /(\d+(?:\.\d+)?\s*%?)/g;
      var resumeTokens = (resume.match(/\d+(?:\.\d+)?\s*%?/g) || []).map(function (t) { return t.replace(/\s/g, ''); });
      var m;
      while ((m = numRe.exec(answer)) !== null && claims.length < 5) {
        var token = m[1].trim();
        if (seen[token]) continue;
        seen[token] = 1;
        var normalized = token.replace(/\s/g, '');
        var inResume = resumeTokens.indexOf(normalized) !== -1;
        claims.push({
          text: '提到「' + token + '」这一量化结果',
          status: inResume ? 'supported' : 'unverifiable',
          evidence: inResume ? '简历中出现过相同数字，可对应到原始经历' : '简历中未找到该数字，面试中容易被追问出处',
          detail: inResume ? '数字有据可查，可以放心展开讲计算口径。' : '如果这是估算，请说明计算方式；如果只是参考值，建议换成你简历里的真实数字。'
        });
      }

      // 检查强角色词：面试官最常在这里抓"包装过度"
      // 只有当简历出现同一个词时才算有依据；仅有「负责」不等于「带领」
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

      // 从各题改进建议里提取高频短板
      var gaps = [];
      reviews.forEach(function (r) {
        (r.improvements || []).forEach(function (imp) {
          if (imp.indexOf('量化') !== -1 || imp.indexOf('数字') !== -1) {
            if (gaps.indexOf('结果缺少量化，说服力不足') === -1) gaps.push('结果缺少量化，说服力不足');
          }
          if (imp.indexOf('STAR') !== -1 || imp.indexOf('结构') !== -1) {
            if (gaps.indexOf('叙事结构松散，行动与结果边界不清') === -1) gaps.push('叙事结构松散，行动与结果边界不清');
          }
          if (imp.indexOf('B 端') !== -1 || imp.indexOf('场景') !== -1) {
            if (gaps.indexOf('经历场景与目标岗位存在距离，迁移表达不足') === -1) gaps.push('经历场景与目标岗位存在距离，迁移表达不足');
          }
        });
      });
      if (!gaps.length) gaps.push('追问环节的深层细节还可以更扎实');

      var strengths = [];
      if (reviews.some(function (r) { return /\d/.test(r.answer || ''); })) strengths.push('有数据意识，能主动给出量化结果');
      if (reviews.some(function (r) { return (r.followups || []).length && (r.followupAvg || 0) >= 60; })) strengths.push('面对追问能守住主要事实，细节经得起深挖');
      if (verifySummary.risk === 'low') strengths.push('回答与简历一致，没有明显的包装过度');
      if (!strengths.length) strengths.push('能够完整回答问题，没有明显跑题');

      // 覆盖度用 3-4 字滑动窗口匹配，避免固定切块把词切断；同时兼容「数据分析 / 分析数据」这类倒装表达
      var stopChars = /[，。、（）()：:]/g;
      var filler = /负责|通过|参与|进行|完成|主导|协助|以及|的|和|与|及|对|为/g;
      var coverage = requirements.map(function (req) {
        var clean = req.replace(stopChars, '').replace(filler, ' ');
        var keys = [];
        (clean.match(/[\u4e00-\u9fa5A-Za-z]{3,}/g) || []).forEach(function (chunk) {
          for (var len = 4; len >= 3; len--) {
            for (var i = 0; i + len <= chunk.length; i++) {
              keys.push(chunk.slice(i, i + len));
            }
          }
        });
        var hit = reviews.some(function (r) {
          var text = (r.question || '') + (r.answer || '');
          return keys.some(function (k) {
            if (text.indexOf(k) !== -1) return true;
            // 四字词常见倒装：数据分析 ↔ 分析数据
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
        priority: 'P1', title: '把 C 端经历翻译成 B 端语言',
        what: '针对目标岗位，把每段经历按「流程严谨性、角色权限、可配置性、业务目标」四个角度重新描述。',
        how: '找一个你做过的功能，分别写 C 端版本和 B 端版本的介绍，对比差异；再用这套语言回答「你为什么转方向」。',
        why: '你的经历与目标岗位场景存在距离，直接搬运会被认为不理解 B 端产品。'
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
    suggest: function (ctx) {
      var answer = ctx.answer || '';
      var q = ctx.question || '';
      var weakSpots = [];

      // 从原回答里识别可改进的表达，逐条给可替换的说法
      if (answer.length > 0 && answer.length < 60) {
        weakSpots.push({
          original: answer.length > 34 ? answer.slice(0, 34) + '…' : answer,
          problem: '回答偏短，缺少情境与动作的细节，面试官无法判断你具体做了什么。',
          rewrite: '按「背景—任务—我做了什么—结果」四步展开，每步至少一句具体动作。'
        });
      }
      if (!/\d/.test(answer)) {
        weakSpots.push({
          original: '「' + (answer.slice(0, 20) || '……') + '」中没有数字',
          problem: '结果不可衡量，面试官无法判断这件事的影响有多大。',
          rewrite: '补一个你简历里真实存在的数字，如「转化率提升 15%」「流失率 40%」「新增用户 2000+」，并说明计算口径。'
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

      var reference = [
        '（背景）当时我在《你简历里的某个项目》负责《具体模块》，遇到了《一个可描述的困难或目标》。',
        '（任务）我的任务是《你要达成的目标》，并且要在《某个约束，如时间或资源》下完成。',
        '（行动）我先《你做的第一件事，如访谈用户 / 拉数据》，发现《一个具体发现》；接着《你的关键决策》，把方案按《你的排序标准》排了优先级；然后《你怎么推动他人一起做》。',
        '（结果）最终《一个可量化的结果，如转化率提升 15%》，其中我个人的贡献是《你独立负责的那一步》。'
      ].join('\n');

      return {
        reference: reference,
        weakSpots: weakSpots.slice(0, 4),
        note: '《》里的内容请替换成你简历里真实发生过的事，不要照抄示范里的占位文字。'
      };
    },
    followups: function (ctx) {
      var q = ctx.question || '';
      var a = ctx.answer || '';
      // 从回答里取一个具体名词，让追问"咬住"用户的原话
      var focus = '';
      var m = a.match(/(课程预约|预约模块|漏斗|访谈|原型|PRD|Axure|SQL|AB实验|转化率|需求优先级)/);
      if (m) focus = m[1];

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

  /**
   * Mock 调用：模拟网络延迟后返回预设结果
   */
  function call(task, ctx) {
    var responder = mockResponders[task];
    if (!responder) return Promise.reject(new Error('未知的 Mock 任务：' + task));
    var delay = 320 + Math.random() * 280;
    return new Promise(function (resolve) {
      setTimeout(function () { resolve(responder(ctx || {})); }, delay);
    });
  }

  global.InterUData = {
    prompts: prompts,
    samples: samples,
    mock: { call: call }
  };
})(window);
