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

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const results = [];
function check(name, cond, extra) {
  results.push({ name, ok: !!cond, extra: extra || '' });
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (extra ? ' | ' + extra : ''));
}

async function run() {
  await wait(400); // 等脚本加载 + init

  check('应用初始化', !!window.InterUData && !!window.InterUProviders);
  check('默认 Mock 模式', $('#model-pill-text').textContent.includes('Mock'));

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
  check('经历卡片生成', $('#experiences-list').children.length >= 3,
    $('#experiences-list').children.length + ' 条');
  check('岗位要求生成', $('#requirements-list').children.length >= 4,
    $('#requirements-list').children.length + ' 条');

  // 3. ATS 判定
  $('#btn-to-score').click();
  await wait(900);
  check('进入阶段3', $('#view-3').classList.contains('active'));
  check('评分环渲染', $('#score-hero').textContent.includes('ATS 匹配分'));
  check('评分明细 4 项', $('#score-breakdown').children.length === 4);
  check('低分触发建议卡', !$('#advice-card').classList.contains('hidden'));
  check('建议条目生成', $('#advice-list').children.length >= 3,
    $('#advice-list').children.length + ' 条');
  check('雷达图渲染', $('#radar-chart').querySelector('svg') !== null);
  check('雷达图含四个维度标签', ($('#radar-chart').textContent.match(/\d+/g) || []).length >= 4);
  check('缺失关键词高亮', $('#missing-keywords').querySelectorAll('.missing-chip').length >= 3,
    $('#missing-keywords').querySelectorAll('.missing-chip').length + ' 个');

  // 4. 熟悉度科普
  $('#btn-skip-advice').click();
  await wait(50);
  check('进入阶段4', $('#view-4').classList.contains('active'));
  $('[data-mode="unfamiliar"]').click();
  await wait(900);
  check('科普内容生成', $('#briefing-content').textContent.length > 100);
  check('科普点名目标公司', $('#briefing-content').textContent.includes('云舟科技'));
  check('快速检验题生成', $('#mini-quiz').children.length > 0);
  $('.quiz-option').click();
  await wait(20);
  check('检验题反馈显示', !$('#quiz-feedback').classList.contains('hidden'));

  // 5. 模拟面试
  $('#btn-to-interview').click();
  await wait(900);
  check('进入阶段5', $('#view-5').classList.contains('active'));
  check('题目生成', $('#q-title').textContent.length > 10,
    $('#q-progress').textContent);
  check('题目类型标注', $('#q-type').textContent !== '加载中');
  check('语音输入按钮存在', !!$('#btn-voice'));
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
  check('进入阶段6', $('#view-6').classList.contains('active'));
  check('评分徽章渲染', /\d+/.test($('#feedback-score').textContent),
    '分数=' + $('#feedback-score').textContent);
  check('四维评分渲染', $('#feedback-body').querySelectorAll('.dim-row').length === 4);
  check('优点与改进渲染', $('#feedback-body').textContent.includes('做得好的地方') &&
    $('#feedback-body').textContent.includes('可以改进的地方'));
  check('追问生成', $('#feedback-body').textContent.includes('追问练习'));

  // 6a2. AI 建议回答
  await wait(700);
  check('AI 建议卡可见', !$('#suggest-card').classList.contains('hidden'));
  check('参考回答渲染', $('#suggest-body').textContent.includes('背景') &&
    $('#suggest-body').textContent.includes('行动'));
  check('占位高亮渲染', $('#suggest-body').querySelectorAll('mark').length >= 1,
    $('#suggest-body').querySelectorAll('mark').length + ' 处');
  check('薄弱点渲染', $('#suggest-body').textContent.includes('建议改成'));

  // 6b. 经历一致性校验
  await wait(700);
  check('一致性校验卡可见', !$('#verify-card').classList.contains('hidden'));
  check('校验结论渲染', $('#verify-body').textContent.includes('结论'));
  check('声明条目渲染', $('#verify-body').querySelectorAll('.claim-row').length >= 1,
    $('#verify-body').querySelectorAll('.claim-row').length + ' 条');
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
  check('进入下一题', $('#view-5').classList.contains('active') &&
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
  check('从报告返回总结', $('#view-6').classList.contains('active'));

  // 主题切换
  $('#btn-theme').click();
  await wait(20);
  check('深色主题切换', document.body.getAttribute('data-theme') === 'dark');

  // 设置弹窗
  $('#btn-settings').click();
  check('设置弹窗打开', !$('#settings-modal').classList.contains('hidden'));
  $('#btn-close-settings').click();
  check('设置弹窗关闭', $('#settings-modal').classList.contains('hidden'));

  const failed = results.filter((r) => !r.ok);
  console.log('\n总计 ' + results.length + ' 项，通过 ' + (results.length - failed.length) + ' 项，失败 ' + failed.length + ' 项');
  process.exit(failed.length ? 1 : 0);
}

run().catch((e) => { console.error('测试异常:', e); process.exit(1); });
