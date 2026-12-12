const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'outside-only',
  url: 'http://localhost/',
  pretendToBeVisual: true
});
const { window } = dom;
const { document } = window;

// polyfill
window.scrollTo = () => {};
window.confirm = () => true;
if (!window.navigator.clipboard) {
  window.navigator.clipboard = { writeText: () => Promise.resolve() };
}

// 手动注入脚本，避免 jsdom 的资源加载路径问题
['providers.js', 'mock-data.js', 'app.js'].forEach((f) => {
  const code = fs.readFileSync(path.join(__dirname, 'assets', f), 'utf8');
  window.eval(code);
});

// DOCX 测试样本：构造一个只含 word/document.xml 的最小 ZIP（存储模式，无需解压）
function makeDocx(xmlText) {
  const xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="x"><w:body><w:p><w:t>' +
    xmlText + '</w:t></w:p></w:body></w:document>';
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from(xml);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, eocd]);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: !!cond, extra: extra || '' });
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' | ' + extra : ''));
}

// 独立 DOM：验证「换成自己的材料后，不再出现示例简历」
async function runMaterialChecks() {
  const dom2 = new JSDOM(html, {
    runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true
  });
  const w = dom2.window, d = w.document;
  w.scrollTo = () => {};
  ['providers.js', 'mock-data.js', 'app.js'].forEach((f) => {
    w.eval(fs.readFileSync(path.join(__dirname, 'assets', f), 'utf8'));
  });
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(400);
  const q = (s) => d.querySelector(s);

  // 1) 样例来源必须被明确标注
  q('#btn-sample').click();
  await wait(30);
  check('样例材料来源被标注', q('#input-note').textContent.includes('内置样例简历'));
  q('#btn-analyze').click();
  await wait(1600);
  const ds = q('#data-source').textContent;
  check('解析页显示实际使用的简历', ds.includes('内置样例简历') && ds.includes('本地演示引擎'));
  check('解析页提示可换成自己的简历', ds.includes('换成你自己的简历'));

  // 2) JD 文件上传入口已移除
  check('JD 不支持文件上传', !q('#jd-file-input') && !q('[data-group="jd"] [data-tab="file"]'));
  check('简历文件支持 PDF/DOCX', (q('#resume-file-input').getAttribute('accept') || '').includes('.pdf') &&
    (q('#resume-file-input').getAttribute('accept') || '').includes('.docx'));

  // 3) PDF 上传走本地解析并填入正文（用桩模拟 pdf.js，验证应用侧链路）
  q('#btn-back-2').click();
  await wait(30);
  const fileInput = q('#resume-file-input');
  w.pdfjsLib = {
    GlobalWorkerOptions: {},
    getDocument: () => ({ promise: Promise.resolve({
      numPages: 1,
      getPage: () => Promise.resolve({ getTextContent: () => Promise.resolve({ items: [
        { str: '王华', transform: [0, 0, 0, 0, 0, 700] },
        { str: '字节跳动 产品经理实习', transform: [0, 0, 0, 0, 0, 680] },
        { str: '用 SQL 搭建指标看板，效率提升 40%', transform: [0, 0, 0, 0, 0, 660] }
      ] }) })
    }) })
  };
  Object.defineProperty(fileInput, 'files', { configurable: true, value: [{
    name: '王华简历.pdf', arrayBuffer: () => Promise.resolve(new ArrayBuffer(8))
  }] });
  fileInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(120);
  check('PDF 上传解析为正文', q('#resume-text').value.includes('字节跳动') &&
    q('#resume-text').value.includes('SQL 搭建指标看板'));
  check('PDF 解析标注来源', q('#input-note').textContent.includes('王华简历.pdf'));
  check('PDF 解析给出核对提示', q('#resume-file-name').textContent.includes('可在「粘贴文本」里核对'));

  // 4) DOCX 上传走本地 ZIP 解析并填入正文
  const docxBuffer = makeDocx('赵敏 清华大学 腾讯产品经理实习 用 Python 分析用户留存，30 天内提升 12 个百分点，并推动跨部门协作落地');
  w.TextDecoder = require('util').TextDecoder;
  Object.defineProperty(fileInput, 'files', { configurable: true, value: [{
    name: '赵敏简历.docx', arrayBuffer: () => Promise.resolve(Uint8Array.from(docxBuffer).buffer)
  }] });
  fileInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(120);
  check('DOCX 上传解析为正文', q('#resume-text').value.includes('赵敏') &&
    q('#resume-text').value.includes('留存'));
  check('DOCX 解析标注来源', q('#input-note').textContent.includes('赵敏简历.docx'));

  // 5) 旧版 .doc 明确拒绝
  Object.defineProperty(fileInput, 'files', { configurable: true, value: [{ name: '旧简历.doc' }] });
  fileInput.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(30);
  check('旧版 .doc 给出明确提示', q('#resume-file-name').textContent.includes('另存为 .docx'));

  // 6) 链接 tab 未抓取时不允许拿旧材料解析
  q('[data-group="jd"] [data-tab="link"]').click();
  q('#jd-link').value = 'https://example.com/job/123';
  q('#jd-link').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#btn-analyze').click();
  await wait(30);
  check('链接未抓取时不进入解析', q('#view-1').classList.contains('active'));
  check('链接未抓取给出明确提示', q('#jd-link-status').textContent.includes('抓取页面正文'));

  // 7) 抓取成功后正文写入 JD 并切回粘贴文本
  w.fetch = () => Promise.resolve({
    ok: true,
    text: () => Promise.resolve('<html><body><script>bad()</script><h1>岗位：数据分析师</h1><p>负责 SQL 与 Python 数据分析，输出报表与指标体系，并跟进 AB 实验效果。</p></body></html>')
  });
  q('#btn-fetch-link').click();
  await wait(400);
  check('链接抓取写入页面正文', q('#jd-text').value.includes('数据分析师') && !q('#jd-text').value.includes('bad()'));
  check('抓取后切回粘贴文本', q('[data-pane="jd-text"]').classList.contains('active'));
  check('抓取状态明确反馈', q('#jd-link-status').textContent.includes('已抓取'));

  // 8) 换成完全不同的自定义简历，全流程内容必须跟着变
  const customResume = [
    '李明',
    '手机：13900001111 邮箱：liming@example.com 微信号：liming2025',
    '教育背景：某大学 统计学 硕士',
    '工作经历：',
    '星图电商 数据分析实习生 2025.01-2025.06',
    '- 用 SQL 抽取订单数据搭建日报，覆盖 8 个业务指标，报表产出时间缩短 60%；',
    '- 设计并复盘 3 组 AB 实验，用 Python 做显著性检验，推动首页改版，转化率提升 9%；',
    '- 与运营团队协作做漏斗分析，定位结算页流失 22% 的主因。',
    '技能：SQL、Python、Tableau、数据可视化'
  ].join('\n');
  q('#resume-text').value = customResume;
  q('#resume-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#company-name').value = '星澜数据';
  q('#company-name').dispatchEvent(new w.Event('input', { bubbles: true }));
  const parsedCustom = await w.InterUData.mock.call('parse', {
    jd: q('#jd-text').value, resume: customResume
  });
  const exp = parsedCustom.experiences.join('\n');
  check('解析结果来自自定义简历', exp.includes('星图电商') && exp.includes('SQL'));
  check('解析结果不再出现样例经历', !exp.includes('在线教育公司') && !exp.includes('课程预约') && !exp.includes('张同学'));
  check('经历不含姓名与联系方式', !exp.includes('李明') && !exp.includes('13900001111') &&
    !exp.includes('liming@example.com') && !exp.includes('微信号'));
  check('经历不含教育与技能行', !exp.includes('统计学 硕士') && !exp.includes('SQL、Python、Tableau'));
  check('经历概括保留真实结果数字', /星图电商[^\n]*：/.test(exp) && exp.includes('9%'));
  check('中文模式概括不夹带英文句子碎片', !exp.includes('Conducted') && !exp.includes('customer interviews') && !exp.includes('stakeholders'));
  q('#btn-analyze').click();
  await wait(1600);
  check('解析来源不再标为样例', !q('#data-source').textContent.includes('内置样例简历'));
  check('自定义材料得到不同评分', q('#ats-preview').textContent.includes('ATS 通过率') &&
    q('#score-breakdown').children.length === 4);
  q('#btn-to-mode').click();
  await wait(30);
  q('[data-mode="familiar"]').click();
  check('演练范围按重要度归纳', q('#briefing-content').textContent.includes('按重要度排序') &&
    q('#briefing-content').querySelectorAll('.focus-list li').length >= 2 &&
    q('#briefing-content').textContent.includes('JD 中'),
    q('#briefing-content').querySelectorAll('.focus-list li').length + ' 项 | ' + q('#briefing-content').textContent.slice(0, 120));
  check('演练范围不复制 JD 原句', !q('#briefing-content').textContent.includes('TikTok LIVE Team is committed'));
  q('#btn-to-interview').click();
  await wait(900);
  check('面试题基于自定义经历', q('#q-title').textContent.includes('星图电商') || q('#q-title').textContent.includes('数据分析师'),
    q('#q-title').textContent.slice(0, 60));
  check('面试题不含样例专有内容', !q('#q-title').textContent.includes('课程预约'));
  check('面试题不截断词句', !q('#q-title').textContent.includes('…'));

  // 9) 英文简历：按整段公司/项目 + 动作 + 结果识别，不把章节标题或个人信息当经历
  const enResume = [
    'John Smith',
    'john.smith@example.com | +1 415 555 0199',
    'Education',
    'University of X, Master of Science in Information Systems, 2023',
    'Professional Experience',
    'Product Manager Intern, Acme Technologies | Jun 2024 - Aug 2024',
    'Responsibilities:',
    '- Conducted 15 customer interviews to identify onboarding pain points;',
    '- Designed prototype in Figma and collaborated with 3 engineers to launch the module;',
    '- Analyzed funnel data in SQL and improved activation rate by 18%.',
    'Skills: SQL, Figma, Python'
  ].join('\n');
  const enJd = w.InterUData.samples.jd;
  const enParsed = await w.InterUData.mock.call('parse', { jd: enJd, resume: enResume });
  const enExp = enParsed.experiences.join('\n');
  check('英文简历整段识别经历', enExp.includes('Acme Technologies') && enExp.includes('客户访谈') &&
    enExp.includes('18%'), enExp.slice(0, 100));
  check('英文简历排除个人信息与章节标题', !enExp.includes('john.smith') && !enExp.includes('University of X') &&
    !enExp.includes('Responsibilities') && !enExp.includes('Skills:'));
  const enQ = await w.InterUData.mock.call('questions', { jd: enJd, parse: enParsed, company: 'Acme' });
  check('面试题引用完整经历而非章节标题', enQ.questions[0].title.includes('Acme Technologies') &&
    enQ.questions[0].title.includes('客户访谈') && !enQ.questions[0].title.includes('Responsibilities'));
  check('中文题目不中英混用', !/\b(turned|stakeholders|business rules|product|and|iteration)\b/.test(enQ.questions[0].title));
  check('经历被概括理解而非逐字复制', enExp.includes('我') && enExp.includes('客户访谈') &&
    !enExp.includes('Conducted 15 customer interviews to identify onboarding pain points'));
  check('英文经历无截断词句', !enExp.includes('…') && !enQ.questions[0].title.includes('…'));

  // 10) 缺失关键词完整展示，不截断、不拿章节标题凑数
  const headingJd = [
    'Job Description', 'About the Team', 'Responsibilities',
    '- Own product discovery and roadmap',
    'Requirements',
    '- 3+ years experience in SQL and data analysis',
    '- Strong communication and cross-functional collaboration skills'
  ].join('\n');
  q('[data-step="1"]').click();
  await wait(30);
  q('[data-group="jd"] [data-tab="text"]').click();
  q('#jd-text').value = headingJd;
  q('#jd-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#resume-text').value = 'Experienced product manager with SQL and Excel.';
  q('#resume-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#btn-analyze').click();
  await wait(1500);
  const missText = q('#missing-keywords').textContent;
  check('缺失关键词完整展示不截断', missText.includes('Strong communication and cross-functional collaboration skills') &&
    !missText.includes('…') && !missText.includes('Responsibilities'), missText.slice(0, 120));
}

// 独立 DOM：验证公司在线检索 → 公司画像 → 科普与企业认知题
async function runCompanyChecks() {
  const dom3 = new JSDOM(html, {
    runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true
  });
  const w = dom3.window, d = w.document;
  w.scrollTo = () => {};
  if (!w.navigator.clipboard) w.navigator.clipboard = { writeText: () => Promise.resolve() };
  ['providers.js', 'mock-data.js', 'app.js'].forEach((f) => {
    w.eval(fs.readFileSync(path.join(__dirname, 'assets', f), 'utf8'));
  });
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(400);
  const q = (s) => d.querySelector(s);
  const jsonRes = (obj) => ({ ok: true, json: () => Promise.resolve(obj) });
  w.fetch = (url) => {
    if (url.indexOf('zh.wikipedia.org/w/api.php') !== -1) {
      return Promise.resolve(jsonRes({ query: { search: [{ title: '字节跳动' }] } }));
    }
    if (url.indexOf('zh.wikipedia.org/api/rest_v1/page/summary') !== -1) {
      return Promise.resolve(jsonRes({
        title: '字节跳动',
        extract: '字节跳动是一家互联网科技公司，致力于通过技术连接用户与内容。公司业务覆盖短视频、企业服务与广告，并持续推动技术创新。',
        content_urls: { desktop: { page: 'https://zh.wikipedia.org/wiki/字节跳动' } }
      }));
    }
    if (url.indexOf('en.wikipedia.org') !== -1) return Promise.resolve(jsonRes({ query: { search: [] } }));
    if (url.indexOf('duckduckgo') !== -1) return Promise.resolve(jsonRes({ AbstractText: '' }));
    return Promise.reject(new Error('unexpected fetch'));
  };

  q('#jd-text').value = w.InterUData.samples.jd;
  q('#jd-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#resume-text').value = w.InterUData.samples.resume;
  q('#resume-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#company-name').value = '字节跳动';
  q('#company-name').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#btn-search-company').click();
  await wait(250);

  const profile = q('#company-profile').textContent;
  check('公司检索生成画像', profile.includes('业务') && profile.includes('愿景') && profile.includes('偏好特质'));
  check('公司画像标注来源', profile.includes('维基百科（中文）'));
  check('公司画像标注推断性质', profile.includes('不是公司官方表述'));
  check('公司资料写入补充框', q('#company-info').value.includes('互联网科技公司'));
  check('科普页出现公司速览卡', !q('#company-insight-card').classList.contains('hidden'));

  q('#btn-analyze').click();
  await wait(1400);
  q('[data-mode="unfamiliar"]').click();
  await wait(750);
  const briefing = q('#briefing-content').textContent;
  check('科普含公司业务与愿景', briefing.includes('公司业务与愿景') && briefing.includes('字节跳动'));
  check('科普含偏好候选人特质', briefing.includes('这家公司偏好的候选人特质'));
  check('科普标注推断边界', briefing.includes('不是公司官方表述'));
  q('#btn-to-interview').click();
  await wait(750);
  for (let i = 0; i < 3; i++) { q('#btn-skip-question').click(); await wait(60); }
  check('企业认知题引用公司业务', q('#q-type').textContent === '企业认知题' &&
    q('#q-title').textContent.includes('字节跳动') && q('#q-title').textContent.includes('短视频'),
    q('#q-title').textContent.slice(0, 70));
}

// 独立 DOM：麦克风权限被拒绝时必须给出可操作的解决入口
async function runVoiceErrorChecks() {
  const dom4 = new JSDOM(html, {
    runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true
  });
  const w = dom4.window, d = w.document;
  w.scrollTo = () => {};
  w.confirm = () => true;
  if (!w.navigator.clipboard) w.navigator.clipboard = { writeText: () => Promise.resolve() };
  try { Object.defineProperty(w, 'isSecureContext', { value: true, configurable: true }); } catch (e) {}
  w.SpeechRecognition = function () {
    this.start = function () { if (this.onerror) this.onerror({ error: 'not-allowed' }); };
    this.stop = function () {};
  };
  ['providers.js', 'mock-data.js', 'app.js'].forEach((f) => {
    w.eval(fs.readFileSync(path.join(__dirname, 'assets', f), 'utf8'));
  });
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(300);
  const q = (s) => d.querySelector(s);
  q('#btn-sample').click();
  q('#btn-analyze').click();
  await wait(1500);
  q('[data-mode="familiar"]').click();
  q('#btn-to-interview').click();
  await wait(800);
  q('#btn-voice').click();
  await wait(30);
  check('麦克风被拒给出解决步骤', q('#voice-help-title').textContent.includes('麦克风权限') &&
    q('#voice-help-body').textContent.includes('网站设置') && !!q('#btn-voice-retry'));
  q('#btn-voice-close').click();
  check('语音帮助可关闭', q('#voice-help-modal').classList.contains('hidden'));
}

async function run() {
  await wait(400); // 等脚本加载 + init

  check('应用初始化', !!window.InterUData && !!window.InterUProviders);
  check('默认 Mock 模式', $('#model-pill-text').textContent.includes('Mock'));
  check('年份不算量化结果', window.InterUData.meaningfulQuant('2025 年入职，转化率提升 15%，覆盖 12 位用户')
    .join('|') === '15%|12位', window.InterUData.meaningfulQuant('2025 年入职，转化率提升 15%，覆盖 12 位用户').join('|'));
  check('演练范围按 JD 频次排序', window.InterUData.focusAreas({
    jd: '负责数据分析与 SQL 报表，跨部门协作推进数据分析',
    requirements: ['负责数据分析与 SQL 报表', '跨部门协作推进数据分析'],
    score: { dimensions: [{ name: '量化成果', score: 40 }] }
  })[0].label === '数据分析与实验');

  // 1. 载入样例
  $('#btn-sample').click();
  await wait(50);
  check('样例载入 JD', $('#jd-text').value.length > 100);
  check('样例载入简历', $('#resume-text').value.length > 100);
  check('样例载入公司名', $('#company-name').value.length > 0, $('#company-name').value);
  check('分析按钮可用', !$('#btn-analyze').disabled);

  // 2. 解析与匹配
  $('#btn-analyze').click();
  await wait(1600);
  check('进入阶段2', $('#view-2').classList.contains('active'));
  check('解析结果展示', !$('#parse-result').classList.contains('hidden'));
  check('解析页只展示 ATS 通过率', $('#ats-preview').textContent.includes('ATS 通过率') &&
    /\d+\s*\/\s*100/.test($('#ats-preview').textContent));
  check('解析页不再铺开提取细节', !$('#experiences-list') && !$('#requirements-list'));
  check('解析页可直接设置 API Key', !!$('#btn-inline-api') && !!$('#inline-api'));
  $('#btn-inline-api').click();
  check('就地配置面板打开', !$('#inline-api').classList.contains('hidden'));
  $('#btn-inline-save').click();
  await wait(30);
  check('空 Key 阻止保存并给出提示', !$('#inline-api').classList.contains('hidden') &&
    $('#toast').textContent.includes('API Key'));
  $('#btn-inline-cancel').click();
  check('就地配置可取消', $('#inline-api').classList.contains('hidden'));
  const parsed = await window.InterUData.mock.call('parse', {
    jd: $('#jd-text').value, resume: $('#resume-text').value
  });
  check('完整经历段被识别', parsed.experiences.length >= 3 && parsed.experiences.some((e) => e.includes('：')),
    parsed.experiences.length + ' 段');
  check('岗位要求生成', parsed.requirements.length >= 4, parsed.requirements.length + ' 条');

  // 3. ATS 明细折叠在解析页，不再单独占一个阶段
  check('独立匹配度阶段已移除', !$('#score-hero') && !$('#btn-to-score') && !$('#btn-skip-advice'));
  check('解析页已渲染评分明细', $('#score-breakdown').children.length === 4);
  check('雷达图渲染', $('#radar-chart').querySelector('svg') !== null);
  check('雷达图含四个维度标签', ($('#radar-chart').textContent.match(/\d+/g) || []).length >= 4);
  check('缺失关键词高亮', $('#missing-keywords').querySelectorAll('.missing-chip').length >= 3,
    $('#missing-keywords').querySelectorAll('.missing-chip').length + ' 个');
  check('解析页直接报 ATS 通过率', $('#ats-preview').textContent.includes('ATS 通过率'));
  await wait(700);
  if (!$('#advice-card').classList.contains('hidden')) {
    check('低分建议条目生成', $('#advice-list').children.length >= 3,
      $('#advice-list').children.length + ' 条');
  } else {
    check('达标时隐藏建议卡', true);
  }

  // 4. 熟悉度科普
  $('#btn-to-mode').click();
  await wait(50);
  check('进入阶段3', $('#view-3').classList.contains('active'));
  $('[data-mode="unfamiliar"]').click();
  await wait(900);
  check('科普内容生成', $('#briefing-content').textContent.length > 100);
  check('科普点名目标公司', $('#briefing-content').textContent.includes('云舟科技'));
  check('简单选择题已移除', !$('#mini-quiz') && !$('.quiz-option'));
  check('面试级岗位认知题生成', $('#mini-probe').textContent.includes('最核心的两项考察点') &&
    !!$('#probe-answer'));
  $('#probe-answer').value = '我认为这个岗位最核心的是需求调研与跨部门推动，因为 JD 明确要求访谈客户并协同研发落地；我在课程预约模块访谈过12位用户并推动上线，缺的是 B 端客户访谈经验。';
  $('#probe-answer').dispatchEvent(new window.Event('input', { bubbles: true }));
  check('认知题提交按钮激活', !$('#btn-probe-submit').disabled);
  $('#btn-probe-submit').click();
  await wait(900);
  check('认知题按面试维度给反馈', $('#probe-feedback').textContent.includes('本题得分'));

  // 5. 模拟面试
  $('#btn-to-interview').click();
  await wait(900);
  check('进入阶段4', $('#view-4').classList.contains('active'));
  check('题目生成', $('#q-title').textContent.length > 10,
    $('#q-progress').textContent);
  check('题目类型标注', $('#q-type').textContent !== '加载中');
  check('语音输入按钮存在', !!$('#btn-voice'));
  $('#btn-voice').click();
  check('语音环境不支持时给出解决入口', !$('#voice-help-modal').classList.contains('hidden') &&
    $('#voice-help-body').textContent.includes('Chrome') && !!$('#btn-voice-retry'));
  $('#btn-voice-typing').click();
  check('语音帮助可切换到键盘输入', $('#voice-help-modal').classList.contains('hidden'));
  const entQ = await window.InterUData.mock.call('questions', { company: '云舟科技' });
  check('企业认知题指向目标公司',
    entQ.questions.some((q) => q.type === '企业认知题' && q.title.includes('云舟科技')));

  // 作答
  $('#answer-text').value = '当时我在项目中负责课程预约模块，背景是用户预约流程流失严重。我的任务是梳理需求，于是我访谈了12位用户并用Axure输出原型，最终转化率提升15%。';
  $('#answer-text').dispatchEvent(new window.Event('input', { bubbles: true }));
  check('提交按钮激活', !$('#btn-submit-answer').disabled);
  $('#btn-submit-answer').click();
  await wait(900);

  // 6. 反馈
  check('进入阶段5', $('#view-5').classList.contains('active'));
  check('评分徽章渲染', /\d+/.test($('#feedback-score').textContent),
    '分数=' + $('#feedback-score').textContent);
  check('四维评分渲染', $('#feedback-body').querySelectorAll('.dim-row').length === 4);
  check('优点与改进渲染', $('#feedback-body').textContent.includes('做得好的地方') &&
    $('#feedback-body').textContent.includes('可以改进的地方'));
  check('反馈里不再重复追问练习', !$('#feedback-body').textContent.includes('追问练习'));
  check('模型对比模块已移除', !$('#compare-card') && !$('#enable-compare'));

  // 6a2. AI 建议回答
  await wait(700);
  check('AI 建议卡可见', !$('#suggest-card').classList.contains('hidden'));
  check('STAR 分点渲染', $('#suggest-body').querySelectorAll('.star-row').length === 4);
  check('参考回答基于真实经历', $('#suggest-body').textContent.includes('15%') &&
    $('#suggest-body').textContent.includes('我'));
  check('参考回答不是占位模板', !$('#suggest-body').textContent.includes('《') &&
    $('#suggest-body').querySelectorAll('mark').length === 0 &&
    !$('#suggest-body').textContent.includes('你简历里的某个项目'));
  check('年份不作为量化结果', !$('#suggest-body').textContent.includes('2025'));
  check('薄弱点渲染', $('#suggest-body').textContent.includes('建议改成'));

  // 6b. 回答与简历对账
  await wait(700);
  check('对账卡标题清晰', $('#verify-card').textContent.includes('回答与简历对账'));
  check('对账卡可见', !$('#verify-card').classList.contains('hidden'));
  check('校验结论渲染', $('#verify-body').textContent.includes('结论'));
  check('声明条目渲染', $('#verify-body').querySelectorAll('.claim-row').length >= 1,
    $('#verify-body').querySelectorAll('.claim-row').length + ' 条');
  check('不再出现「提到 2」乱判', !$('#verify-body').textContent.includes('提到「2」'));
  check('年份不生成量化声明', !$('#verify-body').textContent.includes('2025'));
  check('风险标签更新', ['低风险', '中风险', '高风险'].includes($('#verify-risk').textContent),
    $('#verify-risk').textContent);

  // 6c. 连环追问三层
  await wait(700);
  check('追问卡可见', !$('#challenge-card').classList.contains('hidden'));
  check('第一层追问渲染', $('#challenge-body').textContent.includes('追问 1') &&
    !!$('#followup-answer'));
  for (let level = 1; level <= 3; level++) {
    $('#followup-answer').value = '具体做法是：我先看数据定位问题，访谈用户确认原因，然后和研发讨论方案，最终上线后转化率提升15%，其中我负责的是需求梳理和原型。';
    $('#followup-answer').dispatchEvent(new window.Event('input', { bubbles: true }));
    $('#btn-followup-submit').click();
    await wait(800);
    check('追问' + level + '反馈渲染', $('#challenge-body').textContent.includes('追问反馈'),
      $('#challenge-progress').textContent);
    if (level < 3) {
      $('#btn-next-followup').click();
      await wait(40);
    }
  }
  $('#btn-finish-followup').click();
  await wait(50);
  check('追问链总结渲染', $('#challenge-body').textContent.includes('追问链完成'));

  // 下一题
  $('#btn-next-question').click();
  await wait(50);
  check('进入下一题', $('#view-4').classList.contains('active') &&
    $('#q-progress').textContent.includes('2 /'));

  // 完成剩余 4 道题，进入演练总结
  for (let q = 2; q <= 5; q++) {
    $('#answer-text').value = '我在项目中负责需求梳理，访谈用户后确定了优先级，用Axure输出原型并推动上线，转化率提升15%，其中我负责的是需求分析和原型设计。';
    $('#answer-text').dispatchEvent(new window.Event('input', { bubbles: true }));
    $('#btn-submit-answer').click();
    await wait(750);
    $('#btn-next-question').click();
    await wait(40);
  }
  check('演练完成进入总结', $('#feedback-title').textContent === '演练完成');
  check('生成报告按钮出现', !$('#btn-generate-report').classList.contains('hidden'));

  // 生成完整报告
  $('#btn-generate-report').click();
  await wait(900);
  check('进入报告视图', $('#view-report').classList.contains('active'));
  var reportHtml = $('#report-content').textContent;
  check('报告封面渲染', reportHtml.includes('面试模拟报告') && reportHtml.includes('生成时间'));
  check('报告含平均得分', reportHtml.includes('平均得分'));
  check('报告含能力画像', reportHtml.includes('反复出现的能力优势') && reportHtml.includes('需要优先解决的短板'));
  check('报告含岗位覆盖度', reportHtml.includes('岗位要求覆盖度'));
  check('报告含逐题复盘', reportHtml.includes('逐题复盘') && $('#report-content').querySelectorAll('.review-item').length === 5,
    $('#report-content').querySelectorAll('.review-item').length + ' 题');
  check('报告含改进计划', reportHtml.includes('可执行改进计划') && $('#report-content').querySelectorAll('.action-item').length >= 4,
    $('#report-content').querySelectorAll('.action-item').length + ' 条');
  check('报告含可靠性标注', reportHtml.includes('关于这份报告的可靠性'));
  check('报告含逐题原始回答', reportHtml.includes('你的回答'));

  // 下载报告：拦截 Blob URL 与点击
  var downloadName = '';
  var origCreate = window.URL.createObjectURL;
  var origClick = window.HTMLAnchorElement.prototype.click;
  window.URL.createObjectURL = function () { return 'blob:mock'; };
  window.HTMLAnchorElement.prototype.click = function () { downloadName = this.download; };
  $('#btn-download-report').click();
  await wait(50);
  window.URL.createObjectURL = origCreate;
  window.HTMLAnchorElement.prototype.click = origClick;
  check('报告下载文件名正确', downloadName.includes('InterU-面试模拟报告') && downloadName.endsWith('.html'),
    downloadName);

  // 返回演练结果
  $('#btn-back-from-report').click();
  await wait(30);
  check('从报告返回总结', $('#view-5').classList.contains('active'));

  // 回退：顶栏、阶段按钮、步骤条
  check('顶栏上一步可用', !$('#btn-back-step').disabled);
  $('#btn-back-step').click();
  await wait(30);
  check('从总结回退到面试', $('#view-4').classList.contains('active'));
  check('回退后停在最后一题', $('#q-progress').textContent.includes('5 /'));
  check('回退后答题框清空', $('#answer-text').value === '');
  $('#btn-back-4').click();
  await wait(30);
  check('面试页上一步回到科普', $('#view-3').classList.contains('active'));
  $('[data-step="1"]').click();
  await wait(30);
  check('步骤条可跳回起点', $('#view-1').classList.contains('active') && $('#btn-back-step').disabled);

  // 主题切换
  $('#btn-theme').click();
  await wait(20);
  check('深色主题切换', document.body.getAttribute('data-theme') === 'dark');

  // 设置弹窗
  $('#btn-settings').click();
  check('设置弹窗打开', !$('#settings-modal').classList.contains('hidden'));
  $('#btn-close-settings').click();
  check('设置弹窗关闭', $('#settings-modal').classList.contains('hidden'));

  await runMaterialChecks();
  await runCompanyChecks();
  await runVoiceErrorChecks();
  await runLanguageChecks();

  const failed = results.filter((r) => !r.ok);
  console.log('\n总计 ' + results.length + ' 项，通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  process.exit(failed.length ? 1 : 0);
}


// 独立 DOM：语言关卡、70 分通过线与英文模式全流程
async function runLanguageChecks() {
  const dom3 = new JSDOM(html, {
    runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true
  });
  const w = dom3.window, d = w.document;
  w.scrollTo = () => {};
  w.confirm = () => true;
  ['providers.js', 'mock-data.js', 'app.js'].forEach((f) => {
    w.eval(fs.readFileSync(path.join(__dirname, 'assets', f), 'utf8'));
  });
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(300);
  const q = (s) => d.querySelector(s);

  check('语言关卡与顶栏切换存在', !!q('#language-gate') && !!q('[data-lang="zh"]') &&
    !!q('[data-lang="en"]') && !!q('#btn-lang'));
  check('默认中文模式', q('#btn-lang').textContent === '中' &&
    q('#lang-current').textContent.includes('中文'));
  check('语言选项默认选中中文', q('[data-lang="zh"]').classList.contains('active'));

  q('#btn-sample').click();
  q('#btn-analyze').click();
  await wait(1600);
  const ats = q('#ats-preview').textContent;
  check('通过线提高到 70', !ats.includes('≥60') && !ats.includes('<60') &&
    (ats.includes('70') || ats.includes('85')), ats.slice(0, 90));
  check('未达稳妥线自动展开明细与缺口', q('#ats-details').open === true);
  check('未达稳妥线给出优化建议', !q('#advice-card').classList.contains('hidden'));
  await wait(700);
  check('优化建议条目生成', q('#advice-list').children.length >= 3);
  check('低分/擦边提示继续优化', /70|浮动/.test(q('#ats-summary').textContent));

  q('[data-lang="en"]').click();
  await wait(40);
  check('切换后界面为英文', q('#view-1 h1').textContent === 'Input materials' &&
    q('#btn-lang').textContent === 'EN');
  check('语言偏好持久化', w.localStorage.getItem('interu.lang') === 'en');
  check('切换后回到材料页', q('#view-1').classList.contains('active'));
  check('语言选项高亮同步', q('[data-lang="en"]').classList.contains('active'));

  q('#btn-analyze').click();
  await wait(1600);
  check('英文模式 ATS 文案', q('#ats-preview').textContent.includes('ATS pass rate'));
  check('英文模式评分明细', q('#score-breakdown').textContent.includes('Weight'));
  q('#btn-to-mode').click();
  await wait(30);
  q('[data-mode="familiar"]').click();
  await wait(30);
  check('英文考察范围按重要度归纳', q('#briefing-content').textContent.includes('ranked by importance') &&
    q('#briefing-content').querySelectorAll('.focus-list li').length >= 2);
  q('#btn-to-interview').click();
  await wait(900);
  const title = q('#q-title').textContent;
  check('英文模式题目为纯英文', /[A-Za-z]/.test(title) && !/[\u4e00-\u9fa5]/.test(title), title.slice(0, 80));
  check('英文模式题目提示为英文', !/[\u4e00-\u9fa5]/.test(q('#q-hint').textContent));
  check('英文模式题目进度英文', q('#q-progress').textContent.includes('Question'));

  q('#answer-text').value = 'At the time I owned the reporting module. My task was to cut reporting time. First I pulled data in SQL; then I automated the pipeline; finally the metric improved by 15%.';
  q('#answer-text').dispatchEvent(new w.Event('input', { bubbles: true }));
  q('#btn-submit-answer').click();
  await wait(1600);
  check('英文反馈为纯英文', q('#feedback-title').textContent.includes('Feedback') &&
    !/[\u4e00-\u9fa5]/.test(q('#feedback-body').textContent));
  await wait(700);
  check('英文 STAR 分点', q('#suggest-body').querySelectorAll('.star-row').length === 4 &&
    q('#suggest-body').textContent.includes('Context'));
  check('英文参考回答不含中文', !/[\u4e00-\u9fa5]/.test(q('#suggest-body').textContent));

  q('#btn-lang').click();
  await wait(40);
  check('可切回中文', q('#view-1 h1').textContent === '输入材料' &&
    w.localStorage.getItem('interu.lang') === 'zh');
}

run().catch((e) => { console.error('测试异常:', e); process.exit(1); });
