/*
 * Inter U · 应用主逻辑
 * 状态流：输入 → 解析匹配 → ATS 判定 → 熟悉度科普 → 模拟面试 → 反馈迭代
 * 每个 AI 任务都通过 callTask 分发：Mock 走本地引擎，真实模型走 Provider 适配层。
 */
(function () {
  'use strict';

  var D = window.InterUData;
  var P = window.InterUProviders;

  var state = {
    step: 1,
    jd: '',
    resume: '',
    company: '',
    companyInfo: '',
    companyResearch: { status: 'idle', source: '', business: '', vision: '', traits: [], raw: '' },
    interviewStale: false,
    sources: { jd: '', resume: '' },
    config: { provider: 'mock', model: '', apiKey: '' },
    compare: { enabled: false, provider: 'openai', model: '', apiKey: '' },
    parse: null,
    score: null,
    advice: null,
    briefing: null,
    mode: 'familiar',
    questions: [],
    qIndex: 0,
    answers: [],
    feedback: null,
    compareResult: null,
    verify: null,
    suggestion: null,
    followups: [],
    followupIndex: 0,
    followupResults: [],
    report: null
  };

  var $ = function (s, root) { return (root || document).querySelector(s); };
  var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function persist() {
    try {
      localStorage.setItem('interu.config', JSON.stringify(state.config));
      localStorage.setItem('interu.compare', JSON.stringify(state.compare));
      localStorage.setItem('interu.theme', document.body.getAttribute('data-theme') || 'light');
    } catch (e) {}
  }

  function restore() {
    try {
      var c = JSON.parse(localStorage.getItem('interu.config'));
      if (c && c.provider) state.config = c;
      var cp = JSON.parse(localStorage.getItem('interu.compare'));
      if (cp) state.compare = cp;
      var t = localStorage.getItem('interu.theme');
      if (t) document.body.setAttribute('data-theme', t);
    } catch (e) {}
  }

  function updateModelPill() {
    var cfg = state.config;
    var text, cls;
    if (cfg.provider === 'mock') {
      text = 'Mock 演示模式';
      cls = 'mock';
    } else {
      text = (P.labels[cfg.provider] || cfg.provider) + (cfg.model ? ' · ' + cfg.model : '');
      cls = cfg.apiKey ? 'online' : '';
    }
    $('#model-pill-text').textContent = text;
    $('#status-dot').className = 'status-dot ' + cls;
  }

  // 统一任务分发：所有 AI 调用都经过这里
  function callTask(task, ctx) {
    if (state.config.provider === 'mock') {
      return D.mock.call(task, ctx);
    }
    var prompt = D.prompts[task](ctx);
    return P.call(state.config, prompt).then(function (result) {
      // 轻量结构校验，模型偶发漏字段时给出明确错误
      var required = {
        parse: ['experiences', 'requirements'],
        score: ['dimensions', 'summary'],
        advice: ['items'],
        briefing: ['content', 'probe'],
        questions: ['questions'],
        feedback: ['score', 'dimensions', 'improvements'],
        verify: ['risk', 'claims', 'summary'],
        suggest: ['reference', 'weakSpots'],
        followups: ['questions'],
        report: ['headline', 'profile', 'coverage', 'actions']
      }[task];
      if (required) {
        for (var i = 0; i < required.length; i++) {
          if (!(required[i] in result)) throw new Error('模型返回结果缺少字段：' + required[i]);
        }
      }
      if (task === 'verify' && !Array.isArray(result.claims)) result.claims = [];
      if (task === 'followups' && !Array.isArray(result.questions)) result.questions = [];
      return result;
    });
  }

  function goStep(n) {
    state.step = n;
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    var target = $('#view-' + n);
    if (!target) return;
    target.classList.add('active');
    $$('.step-item').forEach(function (item) {
      var s = Number(item.getAttribute('data-step'));
      item.classList.toggle('active', s === n);
      item.classList.toggle('done', typeof n === 'number' && s < n);
    });
    var back = $('#btn-back-step');
    if (back) back.disabled = !(typeof n === 'number' && n > 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // 记录当前题的作答；回退重答时覆盖而不是追加，避免报告里出现重复题目
  function recordAnswer(record) {
    if (state.answers[state.qIndex]) state.answers[state.qIndex] = record;
    else state.answers.push(record);
  }

  // 回退到指定阶段（默认上一步）：保留已生成的解析、题目与作答记录，只重置当前题的答题框
  function goBackStep(target) {
    if (typeof state.step !== 'number' || state.step <= 1) return;
    var from = state.step;
    var to = typeof target === 'number' ? Math.min(target, from - 1) : from - 1;
    if (to < 1) return;
    stopVoice();
    goStep(to);
    if (to === 5 && state.questions.length) {
      if (state.qIndex >= state.questions.length) state.qIndex = state.questions.length - 1;
      renderQuestion();
    }
    if (to === 4) {
      $('#mode-card').classList.add('hidden');
      $('#briefing-card').classList.remove('hidden');
    }
    if (to === 3 && state.score) renderScore();
  }

  function refreshInputState() {
    $('#jd-counter').textContent = state.jd.length + ' 字';
    $('#resume-counter').textContent = state.resume.length + ' 字';
    var ok = state.jd.length > 20 && state.resume.length > 20;
    $('#btn-analyze').disabled = !ok;
    var src = state.sources.resume ? '，简历来源：' + state.sources.resume : '';
    $('#input-note').textContent = ok
      ? '材料已就绪（JD ' + state.jd.length + ' 字 / 简历 ' + state.resume.length + ' 字' + src + '）'
      : '至少需要 JD 和简历各一份材料（每份 20 字以上）';
    $('#input-note').parentNode.classList.toggle('note-warn', !ok);
  }

  // ---------- 文件解析（全部在浏览器本地完成，文件不上传） ----------
  var pdfLibPromise = null;

  function readArrayBuffer(file) {
    if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('文件读取失败')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function loadPdfLib() {
    if (window.pdfjsLib && typeof window.pdfjsLib.getDocument === 'function') {
      return Promise.resolve(window.pdfjsLib);
    }
    if (pdfLibPromise) return pdfLibPromise;
    pdfLibPromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'assets/vendor/pdf.min.js';
      script.onload = function () {
        if (!window.pdfjsLib) { reject(new Error('PDF 解析组件未正确加载')); return; }
        if (window.pdfjsLib.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'assets/vendor/pdf.worker.min.js';
        }
        resolve(window.pdfjsLib);
      };
      script.onerror = function () { reject(new Error('PDF 解析组件加载失败，请把简历另存为 TXT / MD')); };
      document.head.appendChild(script);
    }).catch(function (err) { pdfLibPromise = null; throw err; });
    return pdfLibPromise;
  }

  function extractPdf(file) {
    return loadPdfLib().then(function (lib) {
      return readArrayBuffer(file).then(function (buffer) {
        return lib.getDocument({ data: new Uint8Array(buffer) }).promise;
      });
    }).then(function (pdf) {
      var pages = [];
      var chain = Promise.resolve();
      for (var n = 1; n <= pdf.numPages; n++) {
        (function (pageNo) {
          chain = chain.then(function () {
            return pdf.getPage(pageNo).then(function (page) { return page.getTextContent(); })
              .then(function (content) {
                var lines = [], current = '', lastY = null;
                (content.items || []).forEach(function (item) {
                  var y = item.transform ? Math.round(item.transform[5]) : null;
                  if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
                    if (current.trim()) lines.push(current.trim());
                    current = '';
                  }
                  current += (item.str || '');
                  lastY = y;
                });
                if (current.trim()) lines.push(current.trim());
                pages.push(lines.join('\n'));
              });
          });
        })(n);
      }
      return chain.then(function () {
        var text = pages.join('\n\n').trim().slice(0, 30000);
        if (text.length < 20) throw new Error('这份 PDF 没有可提取的文字（可能是扫描件或图片），请改用粘贴文本');
        return text;
      });
    });
  }

  function inflateRaw(bytes, method) {
    if (method === 0) return Promise.resolve(bytes);
    if (typeof DecompressionStream !== 'function') {
      return Promise.reject(new Error('当前浏览器不支持解析 DOCX，请用 Chrome / Edge，或另存为 TXT'));
    }
    var stream = new DecompressionStream('deflate-raw');
    var writer = stream.writable.getWriter();
    var reader = stream.readable.getReader();
    var chunks = [], total = 0;
    function pump() {
      return reader.read().then(function (result) {
        if (result.done) return;
        chunks.push(result.value);
        total += result.value.length;
        return pump();
      });
    }
    return writer.write(bytes).then(function () { return writer.close(); })
      .then(pump).then(function () {
        var out = new Uint8Array(total), offset = 0;
        chunks.forEach(function (chunk) { out.set(chunk, offset); offset += chunk.length; });
        return out;
      });
  }

  function xmlToText(xml) {
    return xml
      .replace(/<w:tab[^>]*\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&#(\d+);/g, function (_, code) { return String.fromCharCode(Number(code)); })
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
      .trim().slice(0, 30000);
  }

  function extractDocx(file) {
    return readArrayBuffer(file).then(function (buffer) {
      var view = new DataView(buffer);
      var eocd = -1;
      var floor = Math.max(0, view.byteLength - 66000);
      for (var i = view.byteLength - 22; i >= floor; i--) {
        if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error('DOCX 文件结构无法识别');
      var count = view.getUint16(eocd + 10, true);
      var cursor = view.getUint32(eocd + 16, true);
      var entry = null;
      for (var j = 0; j < count; j++) {
        if (view.getUint32(cursor, true) !== 0x02014b50) break;
        var method = view.getUint16(cursor + 10, true);
        var size = view.getUint32(cursor + 20, true);
        var nameLen = view.getUint16(cursor + 28, true);
        var extraLen = view.getUint16(cursor + 30, true);
        var commentLen = view.getUint16(cursor + 32, true);
        var localOffset = view.getUint32(cursor + 42, true);
        var name = new TextDecoder().decode(new Uint8Array(buffer, cursor + 46, nameLen));
        if (name === 'word/document.xml') { entry = { method: method, size: size, offset: localOffset }; break; }
        cursor += 46 + nameLen + extraLen + commentLen;
      }
      if (!entry) throw new Error('未找到 DOCX 正文；旧版 .doc 请先另存为 .docx 或 TXT');
      var localNameLen = view.getUint16(entry.offset + 26, true);
      var localExtraLen = view.getUint16(entry.offset + 28, true);
      var start = entry.offset + 30 + localNameLen + localExtraLen;
      var payload = new Uint8Array(buffer, start, entry.size);
      return inflateRaw(payload, entry.method);
    }).then(function (bytes) {
      var xml = new TextDecoder('utf-8').decode(bytes);
      var text = xmlToText(xml);
      if (text.length < 20) throw new Error('DOCX 正文过少，请把简历内容直接粘贴到文本框');
      return text;
    });
  }

  // ---------- 公司在线检索：浏览器直连公开数据源，不经过任何中间服务 ----------
  var TRAIT_RULES = [
    { re: /(企业服务|SaaS|B\s*端|To\s*B|CRM|ERP|客户管理)/i, trait: '理解企业业务流程，能接受较长决策链，重视跨部门协作' },
    { re: /(电商|零售|消费|用户增长|C\s*端|内容社区)/i, trait: '对转化与用户体验敏感，能快速做实验并复盘数据' },
    { re: /(人工智能|AI|大模型|算法|机器学习|智能)/i, trait: '学习速度快，能与算法/工程团队沟通，重视评估口径' },
    { re: /(云计算|开发者|平台|技术服务|基础设施)/i, trait: '具备技术语境下的沟通能力，能把复杂需求讲清楚' },
    { re: /(创业|初创|早期|从\s*0\s*到\s*1|快速迭代)/i, trait: '适应变化、主动补位，能接受资源有限下的推进方式' },
    { re: /(国际化|海外|全球|跨境)/i, trait: '跨文化沟通与英文资料阅读能力' },
    { re: /(数据|分析|指标|AB\s*实验|A\/B)/i, trait: '用数据说话，能定义指标并解释计算口径' }
  ];

  function clip(str, n) {
    var s = String(str || '').trim();
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function unique(arr) {
    var out = [];
    arr.forEach(function (x) { if (x && out.indexOf(x) === -1) out.push(x); });
    return out;
  }
  function deriveTraits(text) {
    var picked = [];
    TRAIT_RULES.forEach(function (rule) {
      if (rule.re.test(text || '') && picked.length < 5) picked.push(rule.trait);
    });
    if (!picked.length) picked.push('能把真实经历与目标岗位要求一一对应');
    picked.push('对公开资料保持求证习惯，不把推断当成公司官方表述');
    return unique(picked).slice(0, 6);
  }
  function buildCompanyProfile(name, source, raw, url) {
    var parts = String(raw || '').replace(/([。！？!?])/g, '$1\n').split('\n')
      .map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 8; });
    var business = clip(parts.slice(0, 3).join(' '), 260) || '公开资料未提供清晰的业务描述';
    var visionLine = '';
    for (var i = 0; i < parts.length; i++) {
      if (/愿景|使命|致力于|目标是|旨在|成为|mission|vision|aims to/i.test(parts[i])) { visionLine = parts[i]; break; }
    }
    var vision = visionLine ? clip(visionLine, 180)
      : '公开资料未明确披露；建议面试前查看官网「关于我们」或财报/年报';
    return {
      status: 'found',
      source: source + (url ? ' · ' + url : ''),
      business: business,
      vision: vision,
      traits: deriveTraits(String(raw || '') + '\n' + (state.jd || '')),
      raw: String(raw || '').slice(0, 4000)
    };
  }

  function renderCompanyProfile() {
    var r = state.companyResearch || {};
    var targets = [$('#company-profile'), $('#company-insight-body')];
    targets.forEach(function (box) {
      if (!box) return;
      if (r.status !== 'found') { box.classList.add('hidden'); box.innerHTML = ''; return; }
      box.classList.remove('hidden');
      box.className = 'company-profile';
      box.innerHTML = '<h4>' + esc(state.company || '目标公司') + ' · 公司画像</h4>' +
        '<div class="cp-row"><span class="cp-key">业务</span><span class="cp-val">' + esc(r.business) + '</span></div>' +
        '<div class="cp-row"><span class="cp-key">愿景</span><span class="cp-val">' + esc(r.vision) + '</span></div>' +
        '<div class="cp-row"><span class="cp-key">偏好特质</span><span class="cp-val"><ul>' +
        (r.traits || []).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></span></div>' +
        '<div class="cp-source">来源：' + esc(r.source || '用户提供的材料') + '</div>' +
        '<div class="cp-note">业务来自公开摘要；偏好特质是基于公开资料与 JD 的推断，不是公司官方表述，面试时请当作准备方向而非定论。</div>';
    });
    var insight = $('#company-insight-card');
    if (insight) insight.classList.toggle('hidden', r.status !== 'found');
  }

  function resetCompanyResearch() {
    state.companyResearch = { status: 'idle', source: '', business: '', vision: '', traits: [], raw: '' };
    renderCompanyProfile();
    var status = $('#company-research-status');
    if (status) status.textContent = '检索业务、愿景与偏好候选人特质；找不到公开资料时请粘贴官网介绍。所有检索都在你的浏览器里发起。';
  }

  function stripHtml(raw) {
    var doc = new DOMParser().parseFromString(raw, 'text/html');
    ['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'header'].forEach(function (tag) {
      $$('' + tag, doc).forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
    });
    return (doc.body ? doc.body.textContent : raw).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }
  function fetchJson(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('浏览器不支持网络请求'));
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function wikiSearch(lang, query) {
    var url = 'https://' + lang + '.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
      encodeURIComponent(query) + '&format=json&origin=*&srlimit=5';
    return fetchJson(url).then(function (data) {
      return ((data.query && data.query.search) || []).map(function (x) { return x.title; });
    });
  }
  function wikiSummary(lang, title) {
    var url = 'https://' + lang + '.wikipedia.org/api/rest_v1/page/summary/' +
      encodeURIComponent(String(title).replace(/ /g, '_'));
    return fetchJson(url).then(function (d) {
      if (!d || !d.extract) return null;
      var urls = d.content_urls && d.content_urls.desktop;
      return { title: d.title || title, text: d.extract, url: urls ? urls.page : '' };
    }).catch(function () { return null; });
  }
  function pickTitle(titles, query) {
    var norm = function (s) { return String(s || '').replace(/[（(].*$/, '').trim().toLowerCase(); };
    var q = norm(query);
    var i;
    for (i = 0; i < titles.length; i++) if (norm(titles[i]) === q) return titles[i];
    for (i = 0; i < titles.length; i++) if (norm(titles[i]).indexOf(q) === 0) return titles[i];
    for (i = 0; i < titles.length; i++) if (q.indexOf(norm(titles[i])) === 0) return titles[i];
    return titles[0] || '';
  }
  function ddgAbstract(query) {
    var url = 'https://api.duckduckgo.com/?q=' + encodeURIComponent(query) +
      '&format=json&no_html=1&skip_disambig=1';
    return fetchJson(url).then(function (d) {
      var text = d.AbstractText || d.Abstract || '';
      return text ? { title: d.Heading || query, text: text, url: d.AbstractURL || '' } : null;
    }).catch(function () { return null; });
  }

  function searchCompany() {
    var name = (state.company || '').trim();
    var status = $('#company-research-status');
    var btn = $('#btn-search-company');
    if (name.length < 2) { status.textContent = '请先填写目标公司名称'; return; }
    btn.disabled = true;
    btn.textContent = '检索中…';
    status.classList.add('research-loading');
    status.textContent = '正在检索公开资料（维基百科 / DuckDuckGo）…';
    var clean = name.replace(/[（(].*$/, '').trim();
    var chosen = null, source = '';

    wikiSearch('zh', clean)
      .then(function (titles) {
        var title = pickTitle(titles || [], clean);
        return title ? wikiSummary('zh', title) : null;
      })
      .then(function (r) {
        if (r && r.text && r.text.length > 30) { chosen = r; source = '维基百科（中文）'; return null; }
        return wikiSearch('en', clean);
      })
      .then(function (titles) {
        if (chosen) return null;
        var title = pickTitle(titles || [], clean);
        return title ? wikiSummary('en', title) : null;
      })
      .then(function (r) {
        if (chosen) return;
        if (r && r.text && r.text.length > 30) { chosen = r; source = '维基百科（英文）'; return; }
        return ddgAbstract(clean).then(function (d) {
          if (d && d.text && d.text.length > 30) { chosen = d; source = 'DuckDuckGo 摘要'; }
        });
      })
      .then(function () {
        var manual = ($('#company-info') && $('#company-info').value.trim()) || '';
        if (chosen) {
          state.companyInfo = unique([manual, chosen.text]).join('\n\n').slice(0, 4000);
          if ($('#company-info')) $('#company-info').value = state.companyInfo;
          state.companyResearch = buildCompanyProfile(name, source, chosen.text, chosen.url);
          status.textContent = '已从 ' + source + ' 获取 ' + chosen.text.length + ' 字，公司画像见下方';
          toast('公司资料已获取，请核对画像');
        } else {
          state.companyResearch = { status: 'notfound', source: '', business: '', vision: '', traits: [], raw: '' };
          status.textContent = '未找到公开资料。请粘贴公司官网介绍，或填官网链接后点「抓取」。';
          toast('未找到公开资料，请手动补充');
        }
        state.interviewStale = true;
        renderCompanyProfile();
        btn.disabled = false;
        btn.textContent = '在线检索公司';
        status.classList.remove('research-loading');
      })
      .catch(function (e) {
        status.textContent = '检索失败：' + (e.message || '网络不可达') + '。请粘贴公司官网介绍后继续。';
        btn.disabled = false;
        btn.textContent = '在线检索公司';
        status.classList.remove('research-loading');
      });
  }

  function fetchCompanySite() {
    var url = ($('#company-site') && $('#company-site').value.trim()) || '';
    var status = $('#company-research-status');
    if (!/^https?:\/\//i.test(url)) { status.textContent = '请填写以 http(s):// 开头的官网或介绍页链接'; return; }
    status.textContent = '正在抓取公司页面…';
    if (typeof fetch !== 'function') { status.textContent = '浏览器不支持直接抓取，请复制官网介绍粘贴到下方。'; return; }
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    }).then(function (raw) {
      var text = stripHtml(raw).slice(0, 5000);
      if (text.length < 40) throw new Error('页面正文过短，可能由脚本动态渲染');
      var manual = ($('#company-info') && $('#company-info').value.trim()) || '';
      state.companyInfo = unique([manual, text]).join('\n\n').slice(0, 5000);
      if ($('#company-info')) $('#company-info').value = state.companyInfo;
      state.companyResearch = buildCompanyProfile(state.company || '目标公司', '公司官网 / 介绍页 · ' + url, text, url);
      state.interviewStale = true;
      renderCompanyProfile();
      status.textContent = '已抓取 ' + text.length + ' 字，公司画像见下方；可继续编辑框内内容。';
      toast('公司页面已抓取');
    }).catch(function (e) {
      status.textContent = '抓取失败（' + (e.message || '跨域被拒绝') + '）。请复制官网介绍粘贴到下方。';
    });
  }

  // ---------- 阶段 1：输入 ----------
  function setSource(kind, label) { state.sources[kind] = label; }
  function activeTab(group) {
    var t = $('.input-tabs[data-group="' + group + '"] .input-tab.active');
    return t ? t.getAttribute('data-tab') : '';
  }
  function switchTab(group, name) {
    var t = $('.input-tabs[data-group="' + group + '"] .input-tab[data-tab="' + name + '"]');
    if (t) t.click();
  }

  function bindInput() {
    $$('.input-tabs').forEach(function (tabs) {
      var group = tabs.getAttribute('data-group');
      $$('.input-tab', tabs).forEach(function (tab) {
        tab.addEventListener('click', function () {
          $$('.input-tab', tabs).forEach(function (t) { t.classList.remove('active'); });
          tab.classList.add('active');
          $$('.input-pane[data-pane^="' + group + '-"]').forEach(function (p) { p.classList.remove('active'); });
          var pane = $('.input-pane[data-pane="' + group + '-' + tab.getAttribute('data-tab') + '"]');
          if (pane) pane.classList.add('active');
        });
      });
    });

    $('#jd-text').addEventListener('input', function () {
      state.jd = this.value; setSource('jd', '粘贴文本'); refreshInputState();
    });
    $('#resume-text').addEventListener('input', function () {
      state.resume = this.value; setSource('resume', '粘贴文本'); refreshInputState();
    });
    $('#company-name').addEventListener('input', function () {
      state.company = this.value.trim();
      state.interviewStale = true;
      resetCompanyResearch();
    });
    $('#company-info').addEventListener('input', function () {
      state.companyInfo = this.value.trim();
      state.interviewStale = true;
    });
    $('#btn-search-company').addEventListener('click', searchCompany);
    $('#btn-fetch-company').addEventListener('click', fetchCompanySite);

    var fileToken = 0;
    function applyResumeText(text, label, note, token) {
      if (token !== fileToken) return;
      if (text.length < 20) {
        note.textContent = '提取到的正文过少（' + text.length + ' 字），请把简历内容直接粘贴到文本框。';
        note.classList.add('file-warn');
        return;
      }
      state.resume = text;
      $('#resume-text').value = text;
      setSource('resume', label);
      refreshInputState();
      note.classList.remove('file-warn');
      note.textContent = '已读取：' + label + '（' + text.length + ' 字），可在「粘贴文本」里核对或删减';
      switchTab('resume', 'text');
      toast('已提取 ' + text.length + ' 字，请核对正文');
    }
    function fileError(note, token, err) {
      if (token !== fileToken) return;
      note.textContent = '解析失败：' + (err && err.message ? err.message : '未知错误') + '。请改用粘贴文本。';
      note.classList.add('file-warn');
      toast('简历文件解析失败，请改用粘贴文本');
    }

    $('#resume-file-input').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var note = $('#resume-file-name');
      var name = file.name;
      var token = ++fileToken;
      note.classList.remove('file-warn');
      if (/\.doc$/i.test(name)) {
        note.textContent = '旧版 .doc 无法解析，请先另存为 .docx 或 TXT 后上传。';
        note.classList.add('file-warn');
        this.value = '';
        return;
      }
      if (/\.pdf$/i.test(name)) {
        note.textContent = '正在本地解析 PDF…（文件不会上传）';
        extractPdf(file)
          .then(function (text) { applyResumeText(text, name, note, token); })
          .catch(function (err) { fileError(note, token, err); });
        return;
      }
      if (/\.docx$/i.test(name)) {
        note.textContent = '正在本地解析 DOCX…（文件不会上传）';
        extractDocx(file)
          .then(function (text) { applyResumeText(text, name, note, token); })
          .catch(function (err) { fileError(note, token, err); });
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '');
        var garbage = (text.match(/[\u0000-\u0008\uFFFD]/g) || []).length;
        if (garbage > 10 || text.replace(/[^\u4e00-\u9fa5A-Za-z0-9\s，。、；：%]/g, '').length < 20) {
          note.textContent = '文件内容看起来不是纯文本，未采用。请改用 TXT / MD 或粘贴正文。';
          note.classList.add('file-warn');
          return;
        }
        applyResumeText(text, name, note, token);
      };
      reader.onerror = function () { fileError(note, token, new Error('文件读取失败')); };
      reader.readAsText(file, 'UTF-8');
    });

    // 岗位链接：尝试抓取正文，成功后自动切回「粘贴文本」让用户核对
    function fetchLink() {
      var url = $('#jd-link').value.trim();
      var status = $('#jd-link-status');
      var btn = $('#btn-fetch-link');
      if (!/^https?:\/\//i.test(url)) { status.textContent = '请填写以 http(s):// 开头的完整链接'; return; }
      if (typeof fetch !== 'function') { status.textContent = '当前浏览器不支持直接抓取，请把 JD 正文复制到「粘贴文本」。'; return; }
      btn.disabled = true; btn.textContent = '抓取中…';
      status.textContent = '正在读取页面…';
      fetch(url).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (raw) {
        var doc = new DOMParser().parseFromString(raw, 'text/html');
        ['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'header'].forEach(function (tag) {
          $$('' + tag, doc).forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
        });
        var text = (doc.body ? doc.body.textContent : raw).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        if (text.length < 40) throw new Error('页面正文过短，可能由脚本动态渲染');
        state.jd = text.slice(0, 12000);
        $('#jd-text').value = state.jd;
        setSource('jd', url);
        switchTab('jd', 'text');
        refreshInputState();
        status.textContent = '已抓取 ' + state.jd.length + ' 字，请在「粘贴文本」里核对删减后再解析。';
        toast('已抓取页面正文，请核对后再解析');
      }).catch(function (e) {
        status.textContent = '抓取失败（' + (e.message || '跨域被拒绝') + '）。请把 JD 正文复制到「粘贴文本」，链接本身不会被解析。';
        toast('该站点不允许跨域读取，请粘贴正文');
      }).then(function () {
        btn.disabled = false; btn.textContent = '抓取页面正文';
      });
    }
    $('#btn-fetch-link').addEventListener('click', fetchLink);
    $('#jd-link').addEventListener('input', function () {
      $('#jd-link-status').textContent = this.value ? '填好后点「抓取页面正文」' : '抓取成功会自动填入「粘贴文本」';
    });

    $('#btn-analyze').addEventListener('click', analyze);
    function loadSample() {
      state.jd = D.samples.jd;
      state.resume = D.samples.resume;
      state.company = D.samples.company;
      $('#jd-text').value = state.jd;
      $('#resume-text').value = state.resume;
      $('#company-name').value = state.company;
      state.companyInfo = '';
      $('#company-info').value = '';
      resetCompanyResearch();
      state.interviewStale = true;
      setSource('jd', '内置样例 JD');
      setSource('resume', '内置样例简历');
      refreshInputState();
      toast('已载入样例：B 端产品经理 × 张同学');
    }
    $('#btn-sample').addEventListener('click', loadSample);
    $('#btn-hero-sample').addEventListener('click', function () {
      loadSample();
      $('#jd-text').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  // ---------- 阶段 2：解析与匹配 ----------
  function analyze() {
    state.interviewStale = true;
    // 停留在链接 tab 且未抓取成功时，不拿旧材料（尤其是样例）去解析
    if (activeTab('jd') === 'link' && $('#jd-link').value.trim()) {
      $('#jd-link-status').textContent = '请先点「抓取页面正文」；抓取失败时把 JD 正文复制到「粘贴文本」。';
      toast('链接还没抓到正文，请先抓取或粘贴文本');
      return;
    }
    goStep(2);
    $('#parse-result').classList.add('hidden');
    $('#parse-loading').classList.remove('hidden');
    $('#parse-progress').style.width = '12%';
    $('#parse-loading-title').textContent = '正在解析材料…';
    $('#parse-loading-sub').textContent = '提取经历要点与岗位关键词';

    var t1 = setInterval(function () {
      var w = parseInt($('#parse-progress').style.width, 10);
      if (w < 70) $('#parse-progress').style.width = (w + 7) + '%';
    }, 260);

    callTask('parse', { jd: state.jd, resume: state.resume, company: state.company })
      .then(function (result) {
        state.parse = result;
        $('#parse-loading-title').textContent = '正在计算 ATS 匹配分…';
        $('#parse-loading-sub').textContent = '四个维度加权，生成可解释的评分明细';
        $('#parse-progress').style.width = '78%';
        return callTask('score', { jd: state.jd, resume: state.resume, parse: result });
      })
      .then(function (score) {
        state.score = score;
        clearInterval(t1);
        $('#parse-progress').style.width = '100%';
        setTimeout(renderParseResult, 260);
      })
      .catch(function (err) {
        clearInterval(t1);
        $('#parse-loading').innerHTML =
          '<h3>解析失败</h3><p>' + esc(err.message) + '</p>' +
          '<div class="action-bar" style="justify-content:center"><button class="btn btn-secondary" id="btn-parse-retry">返回修改</button></div>';
        $('#btn-parse-retry').addEventListener('click', function () { goStep(1); location.reload(); });
      });
  }

  function chips(items, cls) {
    return (items || []).map(function (x) { return '<span class="chip ' + (cls || '') + '">' + esc(x) + '</span>'; }).join('');
  }

  function renderDataSource() {
    var engine = state.config.provider === 'mock'
      ? '本地演示引擎 · 点击设置 API Key'
      : (P.labels[state.config.provider] || state.config.provider) + (state.config.model ? ' · ' + state.config.model : '') + ' · 点击更换';
    var isSample = state.sources.resume.indexOf('样例') !== -1;
    $('#data-source').innerHTML =
      '<span class="ds-label">本次解析实际使用的材料</span>' +
      '<span><strong>简历</strong>：' + esc(state.sources.resume || '粘贴文本') + '（' + state.resume.length + ' 字）</span>' +
      '<span><strong>JD</strong>：' + esc(state.sources.jd || '粘贴文本') + '（' + state.jd.length + ' 字）</span>' +
      '<button type="button" class="ds-engine-btn" id="btn-inline-api">' + esc(engine) + '</button>' +
      (isSample ? '<span class="ds-warn">当前是内置样例；换成你自己的简历，下面的内容会随之变化</span>' : '');
  }

  function totalScore() {
    var dims = state.score.dimensions;
    var weights = [0.4, 0.3, 0.2, 0.1];
    return Math.round(dims.reduce(function (sum, d, i) { return sum + (Number(d.score) || 0) * weights[i]; }, 0));
  }

  function renderParseResult() {
    $('#parse-loading').classList.add('hidden');
    $('#parse-result').classList.remove('hidden');
    renderDataSource();
    var score = totalScore();
    var pass = score >= 60;
    $('#ats-preview').innerHTML =
      '<div class="ats-big"><strong>' + score + '</strong><span>/ 100</span></div>' +
      '<div class="ats-copy"><h3>ATS 通过率 <span class="' + (pass ? 'ats-pass' : 'ats-fail') + '">' +
      (pass ? '达标（≥60）' : '未达标（<60）') + '</span></h3>' +
      '<p>' + esc(state.score.summary || '') + '</p>' +
      '<span class="ats-next">四维评分明细、缺失关键词与优化建议在下一步查看。</span></div>';
    $('#ats-summary').innerHTML = '<strong>解析完成。</strong>' + (pass
      ? '这份简历已通过基础 ATS 匹配线，可以继续准备面试。'
      : '这份简历暂未通过基础 ATS 匹配线，建议先按下一步的优化建议修改。');
  }

  // 就地配置 API Key：解析页即可接入，保存后立刻用新模型重跑同一份材料
  function openInlineApi() {
    var box = $('#inline-api');
    var p = state.config.provider === 'mock' ? 'deepseek' : state.config.provider;
    $('#inline-provider').value = p;
    $('#inline-api-key').value = state.config.apiKey || '';
    $('#inline-model').value = state.config.model || '';
    $('#inline-api-key').disabled = false;
    $('#inline-model').placeholder = '如 ' + (P.defaults[p] || '模型名称');
    box.classList.remove('hidden');
    $('#inline-api-key').focus();
  }

  function bindInlineApi() {
    $('#data-source').addEventListener('click', function (e) {
      if (e.target && e.target.id === 'btn-inline-api') openInlineApi();
    });
    $('#inline-provider').addEventListener('change', function () {
      $('#inline-api-key').disabled = this.value === 'mock';
      $('#inline-model').placeholder = '如 ' + (P.defaults[this.value] || '模型名称');
    });
    $('#btn-inline-cancel').addEventListener('click', function () {
      $('#inline-api').classList.add('hidden');
    });
    $('#btn-inline-save').addEventListener('click', function () {
      var p = $('#inline-provider').value;
      var key = $('#inline-api-key').value.trim();
      var model = $('#inline-model').value.trim();
      if (p !== 'mock' && !key) { toast('请填写 API Key，或选择 Mock 演示模式'); return; }
      state.config = { provider: p, model: model || (P.defaults[p] || ''), apiKey: p === 'mock' ? '' : key };
      persist();
      updateModelPill();
      $('#inline-api').classList.add('hidden');
      toast('已保存，正在用新模型重新解析…');
      analyze();
    });
  }

  // 四维雷达图：纯 SVG，无外部依赖
  function renderRadar(dims) {
    if (!dims || dims.length < 3) { $('#radar-chart').innerHTML = '<p class="hint">暂无评分数据</p>'; return; }
    var cx = 130, cy = 122, r = 82, n = dims.length;
    var grid = '';
    [0.25, 0.5, 0.75, 1].forEach(function (level) {
      var pts = dims.map(function (_, i) {
        var a = -Math.PI / 2 + (i * 2 * Math.PI / n);
        return (cx + Math.cos(a) * r * level).toFixed(1) + ',' + (cy + Math.sin(a) * r * level).toFixed(1);
      }).join(' ');
      grid += '<polygon points="' + pts + '" fill="none" stroke="var(--border)" stroke-width="1"/>';
    });
    var axes = dims.map(function (_, i) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI / n);
      return '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + Math.cos(a) * r).toFixed(1) + '" y2="' + (cy + Math.sin(a) * r).toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>';
    }).join('');
    var dataPts = dims.map(function (d, i) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI / n);
      var ratio = Math.max(0, Math.min(100, Number(d.score) || 0)) / 100;
      return (cx + Math.cos(a) * r * ratio).toFixed(1) + ',' + (cy + Math.sin(a) * r * ratio).toFixed(1);
    }).join(' ');
    var dots = dims.map(function (d, i) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI / n);
      var ratio = Math.max(0, Math.min(100, Number(d.score) || 0)) / 100;
      return '<circle cx="' + (cx + Math.cos(a) * r * ratio).toFixed(1) + '" cy="' + (cy + Math.sin(a) * r * ratio).toFixed(1) + '" r="3.5" fill="var(--primary)"/>';
    }).join('');
    var labels = dims.map(function (d, i) {
      var a = -Math.PI / 2 + (i * 2 * Math.PI / n);
      var lx = cx + Math.cos(a) * (r + 22), ly = cy + Math.sin(a) * (r + 20);
      var anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
      var short = d.name.replace('覆盖率', '').replace('相似度', '').replace('相关性', '');
      return '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" fill="var(--text-2)">' + esc(short) + '</text>' +
        '<text x="' + lx.toFixed(1) + '" y="' + (ly + 14).toFixed(1) + '" text-anchor="' + anchor + '" font-size="11" font-weight="600" fill="var(--primary)">' + (Number(d.score) || 0) + '</text>';
    }).join('');
    $('#radar-chart').innerHTML =
      '<svg viewBox="0 0 260 250" width="260" height="250" role="img" aria-label="四维能力雷达图">' +
      grid + axes +
      '<polygon points="' + dataPts + '" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="2" stroke-linejoin="round"/>' +
      dots + labels + '</svg>';
  }

  function renderMissingKeywords(keywords) {
    var box = $('#missing-keywords');
    if (!keywords.length) {
      box.innerHTML = '<div class="missing-empty">JD 中的关键要求均已在简历中体现，无需补充。</div>';
      return;
    }
    // 完整展示缺口：关键词不允许截断，长短语自动换行
    box.innerHTML = '<div class="missing-count">共 ' + keywords.length + ' 项待补齐</div>' +
      keywords.map(function (k) {
        return '<span class="missing-chip" title="' + esc(k) + '">' + esc(k) + '</span>';
      }).join('') +
      '<p class="missing-note">以上为 JD 中明确要求、简历里没有对应表述的完整关键词或短语。补充时必须有真实经历支撑，不要为了过 ATS 硬塞关键词。</p>';
  }

  // ---------- 阶段 3：匹配度判定 ----------
  function renderScore() {
    var total = totalScore();
    var colors = ['var(--primary)', 'var(--teal)', 'var(--purple)', 'var(--amber)'];
    var ringColor = total >= 60 ? 'var(--green)' : 'var(--amber)';
    $('#score-hero').innerHTML =
      '<div class="score-ring" style="background:conic-gradient(' + ringColor + ' ' + (total * 3.6) + 'deg, var(--surface-2) 0)">' +
      '<div class="score-ring-inner"><strong>' + total + '</strong><span>ATS 匹配分</span></div></div>' +
      '<div class="score-verdict" style="color:' + ringColor + '">' + (total >= 60 ? '匹配度达标' : '建议先优化简历') + '</div>' +
      '<div class="score-sub">' + esc(state.score.summary || '') + '</div>';

    $('#score-breakdown').innerHTML = state.score.dimensions.map(function (d, i) {
      return '<div class="score-row">' +
        '<div class="score-row-head"><strong>' + esc(d.name) + '</strong><span>权重 ' + [40, 30, 20, 10][i] + '% <em>' + esc(d.evidence || '') + '</em></span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + Number(d.score) + '%;background:' + colors[i] + '"></div></div>' +
        '</div>';
    }).join('');

    renderRadar(state.score.dimensions);
    renderMissingKeywords(state.score.missingKeywords || []);

    var low = total < 60;
    $('#advice-card').classList.toggle('hidden', !low);
    $('#score-actions').classList.toggle('hidden', low);
    if (low) {
      if (state.advice) renderAdvice();
      else $('#advice-list').innerHTML = '<p class="hint">正在生成优化建议…</p>';
    }
  }

  function renderAdvice() {
    $('#advice-list').innerHTML = state.advice.items.map(function (a, i) {
      return '<div class="advice-item"><span class="advice-num">' + (i + 1) + '</span><div>' +
        '<strong>' + esc(a.title) + '</strong><p>' + esc(a.detail) + '</p>' +
        '<code>' + esc(a.suggestion) + '</code></div></div>';
    }).join('');
  }

  // ---------- 阶段 4：熟悉度与科普 ----------
  function renderBriefing() {
    var html = state.briefing.content.split('\n').map(function (line) {
      if (!line.trim()) return '';
      if (/^【.+】/.test(line)) return '<h3>' + esc(line) + '</h3>';
      return '<p>' + esc(line) + '</p>';
    }).join('');
    $('#briefing-content').innerHTML = html;

    var probe = state.briefing.probe || '结合目标公司的业务和这份 JD，说出你判断这个岗位最核心的两项考察点，并用你简历里的一段经历证明其中一项。';
    $('#mini-probe').classList.remove('hidden');
    $('#mini-probe').innerHTML =
      '<div class="probe-kicker">面试级岗位认知题 · 开放式作答</div>' +
      '<div class="probe-question">' + esc(probe) + '</div>' +
      '<div class="probe-hint">不使用选择题。请像真实面试一样，用 2 分钟按「观点—依据—我的证据」作答；提交后按面试评分维度给出反馈。</div>' +
      '<textarea id="probe-answer" placeholder="先说你对岗位考察点的判断，再结合 JD / 公司资料说明依据，最后落到你自己的一段经历……"></textarea>' +
      '<div class="probe-actions"><button class="btn btn-primary" id="btn-probe-submit" type="button" disabled>提交作答并评分</button></div>' +
      '<div class="probe-feedback hidden" id="probe-feedback"></div>';
    $('#probe-answer').addEventListener('input', function () {
      $('#btn-probe-submit').disabled = this.value.trim().length < 10;
    });
    $('#btn-probe-submit').addEventListener('click', function () {
      var answer = $('#probe-answer').value.trim();
      if (answer.length < 10) return;
      var btn = this;
      btn.disabled = true;
      btn.textContent = '评估中…';
      var fb = $('#probe-feedback');
      fb.classList.remove('hidden');
      fb.innerHTML = '正在按面试评分维度评估你的回答…';
      callTask('feedback', { question: probe, answer: answer })
        .then(function (f) {
          var first = (f.improvements && f.improvements[0]) || '注意把观点落到具体证据上。';
          fb.innerHTML = '<strong>本题得分：' + (Number(f.score) || 0) + '</strong><p>' + esc(first) + '</p>' +
            '<p class="hint">这只是认知题的预演反馈；正式模拟面试会继续追问你回答里的细节。</p>';
          btn.disabled = false;
          btn.textContent = '重新作答并评分';
        })
        .catch(function (e) {
          fb.innerHTML = '评估失败：' + esc(e.message);
          btn.disabled = false;
          btn.textContent = '提交作答并评分';
        });
    });
  }

  // ---------- 阶段 5：模拟面试 ----------
  function renderQuestion() {
    stopVoice();
    var q = state.questions[state.qIndex];
    if (!q) { finishInterview(); return; }
    var typeClass = { 'JD定制题': 'tag-blue', '宝洁八大问': 'tag-purple', '企业认知题': 'tag-teal' }[q.type] || 'tag-amber';
    $('#q-type').className = 'tag ' + typeClass;
    $('#q-type').textContent = q.type;
    $('#q-progress').textContent = '第 ' + (state.qIndex + 1) + ' / ' + state.questions.length + ' 题';
    $('#q-title').textContent = q.title;
    $('#q-hint').textContent = q.hint || '';
    $('#q-timer').textContent = '建议作答时长：2–3 分钟';
    $('#answer-text').value = '';
    $('#answer-counter').textContent = '0 字';
    $('#btn-submit-answer').disabled = true;
  }

  // ---------- 阶段 6：反馈与迭代 ----------
  function renderFeedback() {
    var f = state.feedback;
    var q = state.questions[state.qIndex];
    $('#feedback-title').textContent = '第 ' + (state.qIndex + 1) + ' 题 · 反馈';
    $('#feedback-question').textContent = q.title;
    var badge = $('#feedback-score');
    badge.textContent = f.score;
    badge.style.background = f.score >= 70 ? 'var(--green-soft)' : f.score >= 55 ? 'var(--amber-soft)' : 'var(--red-soft)';
    badge.style.color = f.score >= 70 ? 'var(--green)' : f.score >= 55 ? 'var(--amber)' : 'var(--red)';

    var dimColors = ['var(--primary)', 'var(--teal)', 'var(--purple)', 'var(--amber)'];
    $('#feedback-body').innerHTML =
      f.dimensions.map(function (d, i) {
        return '<div class="dim-row"><span class="dim-name">' + esc(d.name) + '</span>' +
          '<div class="dim-bar"><div class="bar-track"><div class="bar-fill" style="width:' + Number(d.score) + '%;background:' + dimColors[i] + '"></div></div></div>' +
          '<span class="dim-score">' + d.score + '</span></div>';
      }).join('') +
      '<div class="feedback-section"><h4>做得好的地方</h4><ul>' + f.strengths.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="feedback-section"><h4>可以改进的地方</h4><ul>' + f.improvements.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '<div class="followup"><strong>追问练习</strong><p>' + esc(f.followup) + '</p></div>';

    renderSuggestion();
    renderCompare();
    $('#btn-next-question').textContent = state.qIndex >= state.questions.length - 1 ? '查看总结' : '下一题';
  }

  function renderSuggestion() {
    var box = $('#suggest-body');
    if (!state.suggestion) {
      box.innerHTML = '<p class="suggest-loading">正在根据你的回答生成参考示范…</p>';
      return;
    }
    var s = state.suggestion;
    // 把《》里的占位内容高亮，提示用户替换成自己的真实经历
    var reference = esc(s.reference || '').replace(/《([^》]+)》/g, function (_, inner) {
      return '<mark>《' + inner + '》</mark>';
    });
    var spots = (s.weakSpots || []).map(function (w) {
      return '<div class="weakspot-row">' +
        '<div class="weakspot-original"><strong>你原来的表述</strong>' + esc(w.original) +
        '<div class="weakspot-problem">' + esc(w.problem) + '</div></div>' +
        '<div class="weakspot-rewrite"><strong>建议改成</strong>' + esc(w.rewrite) + '</div></div>';
    }).join('');
    box.innerHTML =
      '<div class="suggest-reference">' + reference + '</div>' +
      '<p class="suggest-note">' + esc(s.note || '《》标出的地方请替换成你的真实经历。') + '</p>' +
      '<div class="suggest-weakspots"><h4 style="font-size:13px;margin-bottom:4px">你回答里需要改进的地方</h4>' + spots + '</div>';
  }

  var STATUS_LABEL = {
    supported: '有依据',
    exaggerated: '可能夸大',
    fabricated: '与简历矛盾',
    unverifiable: '无法核实'
  };

  function renderVerify() {
    var risk = $('#verify-risk');
    var body = $('#verify-body');
    if (!state.verify) {
      risk.className = 'tag tag-blue';
      risk.textContent = '核对中';
      body.innerHTML = '<p class="hint">正在把回答中的事实声明与简历逐条对账…</p>';
      return;
    }
    var v = state.verify;
    var riskTag = { low: ['tag-green', '低风险'], medium: ['tag-amber', '中风险'], high: ['tag-red', '高风险'] }[v.risk] || ['tag-amber', '中风险'];
    risk.className = 'tag ' + riskTag[0];
    risk.textContent = riskTag[1];
    body.innerHTML = (v.claims || []).map(function (c) {
      return '<div class="claim-row">' +
        '<span class="claim-status ' + esc(c.status) + '">' + esc(STATUS_LABEL[c.status] || c.status) + '</span>' +
        '<div><strong>' + esc(c.text) + '</strong>' +
        '<p>' + esc(c.detail || '') + '</p>' +
        '<p class="evidence">简历依据：' + esc(c.evidence || '未找到') + '</p></div></div>';
    }).join('') + '<div class="verify-summary"><strong>结论：</strong>' + esc(v.summary) + '</div>';
  }

  function renderChallenge() {
    var progress = $('#challenge-progress');
    var body = $('#challenge-body');
    if (!state.followups.length) {
      progress.textContent = '0 / 0';
      body.innerHTML = '<p class="hint">正在生成追问…</p>';
      return;
    }
    progress.textContent = Math.min(state.followupIndex + 1, state.followups.length) + ' / ' + state.followups.length;

    if (state.followupIndex >= state.followups.length) {
      var scores = state.followupResults.map(function (r) { return r.score || 0; });
      var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / (scores.length || 1));
      body.innerHTML = '<div class="challenge-done"><strong>追问链完成</strong>' +
        '三层追问平均得分 ' + avg + ' 分。' +
        (avg < 60 ? '追问暴露了细节准备不足，建议回到简历把关键项目的数据和取舍再过一遍。' : '细节经得起深挖，可以进入下一道题。') +
        '</div>';
      return;
    }

    var q = state.followups[state.followupIndex];
    var result = state.followupResults[state.followupIndex];
    var html = '<div class="challenge-current">' +
      '<span class="challenge-level">追问 ' + q.level + ' · ' + esc(q.intent) + '</span>' +
      '<div class="challenge-question">' + esc(q.text) + '</div></div>';

    if (result) {
      html += '<div class="challenge-eval">' +
        '<div class="challenge-eval-head"><span class="challenge-eval-score">' + result.score + '</span><strong>追问反馈</strong></div>' +
        '<p>' + esc(result.comment) + '</p></div>' +
        '<div class="action-bar">' +
        (state.followupIndex < state.followups.length - 1
          ? '<button class="btn btn-primary" id="btn-next-followup" type="button">下一层追问</button>'
          : '<button class="btn btn-primary" id="btn-finish-followup" type="button">查看追问总结</button>') +
        '</div>';
    } else {
      html += '<textarea id="followup-answer" placeholder="像真实面试一样回答这道追问，越具体越好……"></textarea>' +
        '<div class="action-bar"><span class="action-note">这一问专门检验细节，含糊会被继续追问</span>' +
        '<button class="btn btn-primary" id="btn-followup-submit" type="button" disabled>回答追问</button></div>';
    }
    body.innerHTML = html;
    bindChallengeEvents();
  }

  function bindChallengeEvents() {
    var input = $('#followup-answer');
    if (input) {
      input.addEventListener('input', function () {
        $('#btn-followup-submit').disabled = this.value.trim().length < 8;
      });
    }
    var submit = $('#btn-followup-submit');
    if (submit) submit.addEventListener('click', submitFollowup);
    var next = $('#btn-next-followup');
    if (next) next.addEventListener('click', function () {
      state.followupIndex++;
      renderChallenge();
    });
    var done = $('#btn-finish-followup');
    if (done) done.addEventListener('click', function () {
      state.followupIndex++;
      renderChallenge();
    });
  }

  function submitFollowup() {
    var input = $('#followup-answer');
    var answer = input.value.trim();
    if (answer.length < 8) return;
    var q = state.followups[state.followupIndex];
    var btn = $('#btn-followup-submit');
    btn.disabled = true;
    btn.textContent = '评估中…';
    callTask('feedback', { question: q.text, answer: answer })
      .then(function (f) {
        var score = Number(f.score) || 0;
        state.followupResults[state.followupIndex] = {
          score: score,
          comment: (f.improvements && f.improvements[0]) || (f.strengths && f.strengths[0]) || '回答已记录。'
        };
        var currentAnswer = state.answers[state.qIndex];
        if (currentAnswer) {
          currentAnswer.followupAnswers[state.followupIndex] = input.value.trim();
          currentAnswer.followupScores[state.followupIndex] = score;
        }
        renderChallenge();
      })
      .catch(function (e) {
        toast(e.message);
        btn.disabled = false;
        btn.textContent = '回答追问';
      });
  }

  function renderCompare() {
    var box = $('#compare-body');
    if (!state.compare.enabled || !state.compare.apiKey) {
      box.innerHTML = '<div class="compare-empty">在设置中启用「模型对比」并填入第二个模型的 Key，即可并排查看不同模型的评分差异。</div>';
      return;
    }
    if (!state.compareResult) {
      box.innerHTML = '<div class="compare-empty">正在获取第二个模型的评分…</div>';
      return;
    }
    var c = state.compareResult;
    box.innerHTML = '<div class="compare-model-name">' + esc(P.labels[state.compare.provider] || state.compare.provider) + '</div>' +
      '<div class="compare-score">' + esc(c.score) + '</div>' +
      '<div class="compare-diff">' + esc((c.improvements && c.improvements[0]) || '暂无对比说明') + '</div>' +
      '<p class="hint">与主模型相差 ' + (Number(c.score) - Number(state.feedback.score) >= 0 ? '+' : '') +
      (Number(c.score) - Number(state.feedback.score)) + ' 分。不同模型的打分尺度不同，重点看改进方向的差异。</p>';
  }

  function finishInterview() {
    goStep(6);
    var avg = state.answers.reduce(function (s, a) { return s + (a.score || 0); }, 0) / (state.answers.length || 1);
    $('#feedback-title').textContent = '演练完成';
    $('#feedback-question').textContent = '共完成 ' + state.answers.length + ' 道题，平均得分 ' + Math.round(avg) + ' 分。';
    $('#feedback-score').textContent = Math.round(avg);
    $('#feedback-score').style.background = 'var(--primary-soft)';
    $('#feedback-score').style.color = 'var(--primary)';
    $('#feedback-body').innerHTML = '<div class="feedback-section"><h4>整体建议</h4><ul>' +
      '<li>你的回答已经覆盖岗位核心场景，下一步重点是让每个例子都有清晰的结果数字。</li>' +
      '<li>把 C 端经历翻译成 B 端语言：强调流程、角色、权限和可配置性。</li>' +
      '<li>针对宝洁八大问，提前准备 3 个可以跨问题复用的真实故事。</li>' +
      '</ul></div>' +
      '<div class="followup"><strong>下一步</strong><p>可以点击「重新开始」换一份 JD 练习，或在设置里切换模型对比不同反馈风格。</p></div>';
    renderCompare();
    $('#verify-card').classList.add('hidden');
    $('#challenge-card').classList.add('hidden');
    $('#suggest-card').classList.add('hidden');
    $('#btn-next-question').classList.add('hidden');
    $('#btn-generate-report').classList.remove('hidden');
  }

  // ---------- 设置弹窗 ----------
  function openSettings() {
    $('#api-key').value = state.config.apiKey || '';
    $('#model-name').value = state.config.model || '';
    $$('#provider-grid .provider-option').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-provider') === state.config.provider);
    });
    $('#enable-compare').checked = state.compare.enabled;
    $('#compare-settings').classList.toggle('hidden', !state.compare.enabled);
    $('#compare-key').value = state.compare.apiKey || '';
    $('#compare-model').value = state.compare.model || '';
    $$('#compare-provider-grid .provider-option').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-provider') === state.compare.provider);
    });
    $('#settings-modal').classList.remove('hidden');
  }

  function bindSettings() {
    $('#btn-settings').addEventListener('click', openSettings);
    $('#btn-close-settings').addEventListener('click', function () { $('#settings-modal').classList.add('hidden'); });
    $('#btn-cancel-settings').addEventListener('click', function () { $('#settings-modal').classList.add('hidden'); });
    $('#settings-modal').addEventListener('click', function (e) {
      if (e.target === this) this.classList.add('hidden');
    });

    $$('#provider-grid .provider-option').forEach(function (el) {
      el.addEventListener('click', function () {
        $$('#provider-grid .provider-option').forEach(function (x) { x.classList.remove('active'); });
        el.classList.add('active');
        var p = el.getAttribute('data-provider');
        $('#model-name').placeholder = p === 'mock' ? '无需填写' : '如 ' + (P.defaults[p] || 'gpt-4o-mini');
        $('#api-key').disabled = p === 'mock';
      });
    });
    $$('#compare-provider-grid .provider-option').forEach(function (el) {
      el.addEventListener('click', function () {
        $$('#compare-provider-grid .provider-option').forEach(function (x) { x.classList.remove('active'); });
        el.classList.add('active');
      });
    });
    $('#enable-compare').addEventListener('change', function () {
      $('#compare-settings').classList.toggle('hidden', !this.checked);
    });

    $('#btn-save-settings').addEventListener('click', function () {
      var p = $('#provider-grid .provider-option.active').getAttribute('data-provider');
      state.config = {
        provider: p,
        model: $('#model-name').value.trim() || (P.defaults[p] || ''),
        apiKey: $('#api-key').value.trim()
      };
      state.compare = {
        enabled: $('#enable-compare').checked,
        provider: $('#compare-provider-grid .provider-option.active').getAttribute('data-provider'),
        model: $('#compare-model').value.trim(),
        apiKey: $('#compare-key').value.trim()
      };
      if (state.config.provider !== 'mock' && !state.config.apiKey) {
        toast('请填写 API Key，或选择 Mock 模式');
        return;
      }
      persist();
      updateModelPill();
      $('#settings-modal').classList.add('hidden');
      toast('设置已保存到本地浏览器');
    });

    $('#btn-clear-keys').addEventListener('click', function () {
      if (!confirm('将清除本机保存的 API Key、主题偏好和设置，确定继续？')) return;
      ['interu.config', 'interu.compare', 'interu.theme'].forEach(function (k) { localStorage.removeItem(k); });
      state.config = { provider: 'mock', model: '', apiKey: '' };
      state.compare = { enabled: false, provider: 'openai', model: '', apiKey: '' };
      updateModelPill();
      $('#settings-modal').classList.add('hidden');
      toast('本地数据已清除');
    });
  }

  // ---------- 语音输入（Web Speech API）----------
  var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var recognition = null;
  var voiceBaseText = '';
  var voiceActive = false;

  function setVoiceUI(active) {
    var btn = $('#btn-voice');
    voiceActive = active;
    btn.classList.toggle('recording', active);
    $('#voice-label').textContent = active ? '停止录音' : '语音输入';
  }

  function stopVoice() {
    if (recognition && voiceActive) {
      try { recognition.stop(); } catch (e) {}
    }
    setVoiceUI(false);
  }

  var voiceIssue = null;

  function voiceProblem() {
    if (!SpeechRecognition) return { key: 'unsupported' };
    if (window.isSecureContext === false) return { key: 'insecure' };
    return voiceIssue;
  }

  var VOICE_HELP = {
    unsupported: {
      title: '当前浏览器不支持语音输入',
      sub: '这不是你的操作问题，按下面任一方式处理后即可使用',
      alert: '浏览器没有提供 Web Speech 语音识别接口。',
      steps: [
        '改用最新版 <strong>Chrome 或 Edge</strong> 打开本页（Safari / Firefox 的中文连续识别支持不稳定）。',
        '确认地址是 <code>https://</code>；本地打开请用 <code>http://localhost</code>，不要用 <code>file://</code>。',
        '更新浏览器后刷新页面，再点「重试语音」；不方便换浏览器时直接点「改用键盘输入」。'
      ]
    },
    insecure: {
      title: '当前页面不是安全上下文',
      sub: '浏览器只在 HTTPS 或 localhost 下开放麦克风',
      alert: '检测到页面并非 https / localhost，语音识别被浏览器拦截。',
      steps: [
        '在线使用时确认地址以 <code>https://</code> 开头（GitHub Pages 与 WorkBuddy 链接都是 HTTPS）。',
        '本地开发请用 <code>http://localhost</code> 启动静态服务，不要双击打开本地 html 文件。',
        '改好地址后点「重试语音」，或直接用键盘作答。'
      ]
    },
    denied: {
      title: '麦克风权限被拒绝',
      sub: '允许本页使用麦克风后即可继续',
      alert: '浏览器拒绝了麦克风访问请求（not-allowed）。',
      steps: [
        '点击地址栏左侧的锁形图标 → 麦克风 → 改为「允许」，然后刷新页面。',
        'Chrome / Edge：设置 → 隐私和安全 → 网站设置 → 麦克风 → 允许当前站点。',
        'Windows：设置 → 隐私和安全性 → 麦克风 → 允许浏览器和设备访问麦克风。',
        '确认系统没有把浏览器静音或禁用输入设备，再点「重试语音」。'
      ]
    },
    hardware: {
      title: '没有检测到可用的麦克风',
      sub: '先让系统认到输入设备，再回来重试',
      alert: '浏览器找不到录音设备（audio-capture）。',
      steps: [
        '插上麦克风 / 耳机，或在系统声音设置里启用内置麦克风。',
        '确认没有别的程序独占麦克风（会议软件、录音软件）。',
        '设备就绪后点「重试语音」，也可以先用键盘完成这次作答。'
      ]
    },
    network: {
      title: '语音识别服务暂时不可达',
      sub: '浏览器的在线识别服务需要网络',
      alert: '识别服务网络错误（network）。',
      steps: [
        '检查网络与代理设置，确认可以访问外网。',
        '稍等几秒后点「重试语音」，或切换网络再试。',
        '网络不方便时直接点「改用键盘输入」，不影响其他功能。'
      ]
    },
    generic: {
      title: '语音输入遇到问题',
      sub: '按下面的顺序排查，通常一次就能解决',
      alert: '语音识别未能启动。',
      steps: [
        '靠近麦克风，确认没有静音，再点「重试语音」。',
        '换用最新版 Chrome / Edge，并通过 HTTPS 或 localhost 打开本页。',
        '仍不行时点「改用键盘输入」，答案照常提交与评分。'
      ]
    }
  };

  function showVoiceHelp(issue) {
    var info = VOICE_HELP[issue.key] || VOICE_HELP.generic;
    $('#voice-help-title').textContent = info.title;
    $('#voice-help-sub').textContent = info.sub;
    $('#voice-help-body').innerHTML =
      '<div class="voice-alert">' + esc(info.alert) + '</div>' +
      '<h4>解决步骤</h4><ol>' + info.steps.map(function (s) { return '<li>' + s + '</li>'; }).join('') + '</ol>';
    $('#voice-help-modal').classList.remove('hidden');
  }

  function closeVoiceHelp() { $('#voice-help-modal').classList.add('hidden'); }

  function startVoice() {
    recognition = new SpeechRecognition();
    recognition.lang = 'zh-CN';
    recognition.continuous = true;
    recognition.interimResults = true;
    voiceBaseText = $('#answer-text').value;
    var finalized = '';
    recognition.onresult = function (event) {
      var interim = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var seg = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalized += seg;
        else interim += seg;
      }
      $('#answer-text').value = voiceBaseText + (voiceBaseText ? ' ' : '') + finalized + interim;
      $('#answer-text').dispatchEvent(new Event('input'));
    };
    recognition.onerror = function (e) {
      setVoiceUI(false);
      if (e.error === 'aborted') return;
      var key = (e.error === 'not-allowed' || e.error === 'service-not-allowed') ? 'denied'
        : e.error === 'audio-capture' ? 'hardware'
          : e.error === 'network' ? 'network'
            : e.error === 'no-speech' ? 'generic' : 'generic';
      voiceIssue = { key: key };
      showVoiceHelp(voiceIssue);
    };
    recognition.onend = function () { setVoiceUI(false); };
    try {
      // 某些浏览器会在 start() 内同步回调 onerror，先进入录音态再启动
      voiceIssue = null;
      setVoiceUI(true);
      toast('正在聆听，再次点击停止');
      recognition.start();
    } catch (e) {
      setVoiceUI(false);
      voiceIssue = { key: 'generic' };
      showVoiceHelp(voiceIssue);
    }
  }

  function bindVoice() {
    var btn = $('#btn-voice');
    btn.title = '语音输入：环境不支持时会给出解决步骤';
    btn.addEventListener('click', function () {
      var problem = voiceProblem();
      if (problem) { showVoiceHelp(problem); return; }
      if (voiceActive) { stopVoice(); return; }
      startVoice();
    });
    $('#btn-voice-close').addEventListener('click', closeVoiceHelp);
    $('#voice-help-modal').addEventListener('click', function (e) {
      if (e.target === this) closeVoiceHelp();
    });
    $('#btn-voice-typing').addEventListener('click', function () {
      closeVoiceHelp();
      stopVoice();
      $('#answer-text').focus();
      toast('已切换到键盘输入');
    });
    $('#btn-voice-retry').addEventListener('click', function () {
      closeVoiceHelp();
      setTimeout(function () { $('#btn-voice').click(); }, 30);
    });
  }

  // ---------- 事件绑定 ----------
  function bindFlow() {
    $$('.step-item').forEach(function (item) {
      item.addEventListener('click', function () {
        var n = Number(item.getAttribute('data-step'));
        if (n === state.step) return;
        if (n < state.step) goBackStep(n);
        else toast('请先完成当前阶段');
      });
    });
    $('#btn-back-step').addEventListener('click', goBackStep);

    $('#btn-theme').addEventListener('click', function () {
      var next = document.body.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.body.setAttribute('data-theme', next);
      persist();
    });

    $('#btn-back-2').addEventListener('click', function () { goBackStep(1); });
    $('#btn-to-score').addEventListener('click', function () {
      state.advice = null;
      goStep(3);
      renderScore();
      if (totalScore() < 60) {
        callTask('advice', { score: state.score, resume: state.resume })
          .then(function (a) { state.advice = a; renderAdvice(); })
          .catch(function (e) { toast(e.message); });
      }
    });
    $('#btn-back-3').addEventListener('click', function () { goBackStep(1); });
    $('#btn-copy-advice').addEventListener('click', function () {
      var text = state.advice.items.map(function (a, i) {
        return (i + 1) + '. ' + a.title + '\n   ' + a.detail + '\n   建议：' + a.suggestion;
      }).join('\n\n');
      navigator.clipboard.writeText(text).then(function () { toast('建议已复制到剪贴板'); }, function () { toast('复制失败，请手动选择'); });
    });
    $('#btn-skip-advice').addEventListener('click', function () { goStep(4); });
    $('#btn-to-mode').addEventListener('click', function () { goStep(4); });

    $$('.mode-option').forEach(function (el) {
      el.addEventListener('click', function () {
        state.mode = el.getAttribute('data-mode');
        state.interviewStale = true;
        $$('.mode-option').forEach(function (x) { x.style.borderColor = ''; x.style.background = ''; });
        el.style.borderColor = 'var(--primary)';
        el.style.background = 'var(--primary-soft)';
        $('#mode-card').classList.add('hidden');
        $('#briefing-card').classList.remove('hidden');
        if (state.mode === 'unfamiliar') {
          $('#briefing-content').innerHTML = '<p>正在生成岗位科普…</p>';
          $('#mini-probe').classList.add('hidden');
          $('#mini-probe').innerHTML = '';
          callTask('briefing', {
            jd: state.jd,
            company: state.company,
            companyInfo: state.companyInfo,
            companyResearch: state.companyResearch
          })
            .then(function (b) { state.briefing = b; renderBriefing(); })
            .catch(function (e) { $('#briefing-content').innerHTML = '<p>科普生成失败：' + esc(e.message) + '</p>'; });
        } else {
          $('#briefing-content').innerHTML = '<p>你已了解岗位基础信息，将直接进入模拟面试。下方简要列出本次演练的考察范围。</p>' +
            '<h3>本次演练考察范围</h3><ul>' + state.parse.requirements.slice(0, 5).map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>';
          $('#mini-probe').classList.add('hidden');
          $('#mini-probe').innerHTML = '';
        }
      });
    });

    $('#btn-back-4').addEventListener('click', function () {
      $('#briefing-card').classList.add('hidden');
      $('#mode-card').classList.remove('hidden');
    });
    $('#btn-to-interview').addEventListener('click', function () {
      if (state.questions.length && !state.interviewStale) {
        goStep(5);
        renderQuestion();
        return;
      }
      goStep(5);
      $('#q-title').textContent = '正在生成问题…';
      $('#q-hint').textContent = '';
      $('#q-type').textContent = '加载中';
      $('#q-timer').textContent = '';
      callTask('questions', {
        jd: state.jd,
        parse: state.parse,
        company: state.company,
        companyInfo: state.companyInfo,
        companyResearch: state.companyResearch
      })
        .then(function (r) {
          state.questions = r.questions;
          state.qIndex = 0;
          state.answers = [];
          state.interviewStale = false;
          renderQuestion();
        })
        .catch(function (e) { $('#q-title').textContent = '生成失败：' + e.message; });
    });

    $('#answer-text').addEventListener('input', function () {
      $('#answer-counter').textContent = this.value.length + ' 字';
      $('#btn-submit-answer').disabled = this.value.trim().length < 10;
    });

    bindVoice();

    $('#btn-back-5').addEventListener('click', function () { goBackStep(4); });
    $('#btn-back-6').addEventListener('click', function () { goBackStep(5); });

    $('#btn-skip-question').addEventListener('click', function () {
      recordAnswer({ score: 0, skipped: true });
      nextQuestion();
    });

    $('#btn-submit-answer').addEventListener('click', function () {
      var answer = $('#answer-text').value.trim();
      if (answer.length < 10) return;
      var q = state.questions[state.qIndex];
      var btn = $('#btn-submit-answer');
      btn.disabled = true;
      btn.textContent = '正在评估…';
      callTask('feedback', { question: q.title, answer: answer })
        .then(function (f) {
          state.feedback = f;
          var answerRecord = {
            score: Number(f.score) || 0,
            answer: answer,
            feedback: f,
            followups: [],
            followupAnswers: [],
            followupScores: [],
            verifyRisk: ''
          };
          recordAnswer(answerRecord);
          if (state.compare.enabled && state.compare.apiKey && state.compare.provider !== 'mock') {
            renderCompare();
            var cp = D.prompts.feedback({ question: q.title, answer: answer });
            P.call({ provider: state.compare.provider, model: state.compare.model, apiKey: state.compare.apiKey }, cp)
              .then(function (r) { state.compareResult = r; renderCompare(); })
              .catch(function () { state.compareResult = null; renderCompare(); });
          }
          // 并行触发：经历一致性核对 + 连环追问生成
          state.verify = null;
          state.suggestion = null;
          state.followups = [];
          state.followupIndex = 0;
          state.followupResults = [];
          callTask('suggest', {
            question: q.title, answer: answer, feedback: f,
            experiences: state.parse ? state.parse.experiences : []
          })
            .then(function (s) { state.suggestion = s; renderSuggestion(); })
            .catch(function () {
              state.suggestion = { reference: '（参考示范暂时不可用）', weakSpots: [], note: '' };
              renderSuggestion();
            });
          callTask('verify', { answer: answer, resume: state.resume })
            .then(function (v) {
              state.verify = v;
              answerRecord.verifyRisk = v.risk;
              renderVerify();
            })
            .catch(function () {
              state.verify = { risk: 'low', claims: [], summary: '一致性校验暂时不可用。' };
              renderVerify();
            });
          callTask('followups', { question: q.title, answer: answer })
            .then(function (r) {
              state.followups = r.questions || [];
              answerRecord.followups = state.followups;
              renderChallenge();
            })
            .catch(function () { renderChallenge(); });

          $('#verify-card').classList.remove('hidden');
          $('#challenge-card').classList.remove('hidden');
          $('#suggest-card').classList.remove('hidden');
          $('#btn-next-question').classList.remove('hidden');
          $('#btn-generate-report').classList.add('hidden');
          goStep(6);
          renderFeedback();
          renderVerify();
          renderChallenge();
          btn.textContent = '提交回答';
        })
        .catch(function (e) {
          toast(e.message);
          btn.disabled = false;
          btn.textContent = '提交回答';
        });
    });

    $('#btn-next-question').addEventListener('click', nextQuestion);
    $('#btn-generate-report').addEventListener('click', generateReport);
    $('#btn-back-from-report').addEventListener('click', function () {
      state.step = 6;
      goStep(6);
      $('#verify-card').classList.add('hidden');
      $('#challenge-card').classList.add('hidden');
      $('#btn-next-question').classList.add('hidden');
      $('#btn-generate-report').classList.remove('hidden');
    });
    $('#btn-download-report').addEventListener('click', downloadReport);
    $('#btn-print-report').addEventListener('click', function () { window.print(); });
    $('#btn-restart-from-report').addEventListener('click', function () {
      $('#btn-generate-report').classList.add('hidden');
      $('#btn-restart').click();
    });
    $('#btn-try-again').addEventListener('click', function () {
      resetChallenge();
      goStep(5);
      renderQuestion();
    });
    $('#btn-restart').addEventListener('click', function () {
      state.parse = null; state.score = null; state.advice = null;
      state.briefing = null; state.questions = []; state.qIndex = 0;
      state.answers = []; state.feedback = null;
      state.interviewStale = true;
      resetChallenge();
      $('#btn-next-question').classList.remove('hidden');
      $('#mode-card').classList.remove('hidden');
      $('#briefing-card').classList.add('hidden');
      $$('.mode-option').forEach(function (x) { x.style.borderColor = ''; x.style.background = ''; });
      goStep(1);
    });
  }

  // ---------- 完整报告 ----------
  function buildReviewData() {
    // 逐题复盘用本地记录组装，不经过模型二次加工，保证与用户实际作答一致
    return state.answers.map(function (a, i) {
      var q = state.questions[i] || {};
      var f = a.feedback || {};
      var followups = (a.followups || []).map(function (fu, j) {
        return { question: fu.question || '', answer: (a.followupAnswers || [])[j] || '', score: (a.followupScores || [])[j] || 0 };
      });
      var fuScores = followups.map(function (x) { return x.score; }).filter(function (x) { return x > 0; });
      return {
        index: i + 1,
        type: q.type || '模拟题',
        question: q.title || '',
        answer: a.answer || '',
        score: a.score || 0,
        dimensions: f.dimensions || [],
        strengths: f.strengths || [],
        improvements: f.improvements || [],
        followups: followups,
        followupAvg: fuScores.length ? Math.round(fuScores.reduce(function (x, y) { return x + y; }, 0) / fuScores.length) : 0,
        verifyRisk: a.verifyRisk || ''
      };
    });
  }

  function generateReport() {
    var reviews = buildReviewData();
    $('#report-content').innerHTML = '<div class="report-paper"><div class="report-loading">正在汇总演练记录并生成改进计划…</div></div>';
    goStep('report');

    var verifySummary = { risk: 'low' };
    state.answers.forEach(function (a) {
      if (a.verifyRisk === 'high') verifySummary.risk = 'high';
      else if (a.verifyRisk === 'medium' && verifySummary.risk !== 'high') verifySummary.risk = 'medium';
    });

    callTask('report', {
      requirements: state.parse ? state.parse.requirements : [],
      reviews: reviews.map(function (r) {
        return {
          index: r.index, question: r.question, answer: r.answer, score: r.score,
          improvements: r.improvements, followupAvg: r.followupAvg
        };
      }),
      verifySummary: verifySummary
    })
      .then(function (summary) {
        state.report = {
          summary: summary,
          reviews: reviews,
          verifySummary: verifySummary,
          generatedAt: new Date(),
          jd: state.jd
        };
        renderReport();
      })
      .catch(function (e) {
        $('#report-content').innerHTML = '<div class="report-paper"><div class="report-loading">报告生成失败：' + esc(e.message) + '</div></div>';
      });
  }

  function renderReport() {
    var r = state.report;
    if (!r) return;
    var s = r.summary;
    var scores = r.reviews.map(function (x) { return x.score; });
    var avg = Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / (scores.length || 1));
    var date = r.generatedAt.toLocaleString('zh-CN', { hour12: false });
    var riskLabel = { low: '低风险', medium: '中风险', high: '高风险' }[r.verifySummary.risk];

    var html = '<div class="report-paper">' +
      '<div class="report-cover">' +
      '<div class="report-kicker">INTER U · 面试演练报告</div>' +
      '<h1>面试模拟报告</h1>' +
      '<div class="report-meta"><span>生成时间：' + esc(date) + '</span>' +
      '<span>演练题数：' + r.reviews.length + '</span>' +
      '<span>经历一致性：' + esc(riskLabel) + '</span>' +
      '<span>模式：' + esc(P.labels[state.config.provider] || state.config.provider) + '</span></div></div>' +

      '<div class="report-summary">' +
      '<div class="report-score-box"><strong>' + avg + '</strong><span>平均得分</span></div>' +
      '<div class="report-headline"><strong>总体判断</strong>' + esc(s.headline) + '</div></div>' +

      '<div class="report-section"><h2>能力画像</h2><div class="report-two-col">' +
      '<div><h3 style="font-size:12px;color:var(--text-3);margin-bottom:8px">反复出现的能力优势</h3><ul class="report-list">' +
      (s.profile.strengths || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '<div><h3 style="font-size:12px;color:var(--text-3);margin-bottom:8px">需要优先解决的短板</h3><ul class="report-list gap-list">' +
      (s.profile.gaps || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' +
      '</div></div>' +

      '<div class="report-section"><h2>岗位要求覆盖度</h2>' +
      (s.coverage || []).map(function (c) {
        return '<div class="coverage-row"><span class="coverage-mark ' + (c.covered ? 'yes' : 'no') + '">' + (c.covered ? '✓' : '×') + '</span>' +
          '<div><strong>' + esc(c.requirement) + '</strong><span>' + esc(c.evidence) + '</span></div></div>';
      }).join('') + '</div>' +

      '<div class="report-section"><h2>逐题复盘</h2>' +
      r.reviews.map(function (x) {
        return '<div class="review-item"><div class="review-head"><h3>第 ' + x.index + ' 题 · ' + esc(x.type) + '　' + esc(x.question) + '</h3>' +
          '<span class="review-score" style="color:' + (x.score >= 70 ? 'var(--green)' : x.score >= 55 ? 'var(--amber)' : 'var(--red)') + '">' + x.score + '</span></div>' +
          '<div class="review-qa"><p><strong>你的回答：</strong>' + esc(x.answer) + '</p>' +
          (x.improvements.length ? '<p><strong>主要问题：</strong>' + esc(x.improvements[0]) + '</p>' : '') + '</div>' +
          (x.followups.length ? '<div class="review-followup"><strong>追问表现：</strong>' + x.followups.length + ' 层追问，平均 ' + x.followupAvg + ' 分。' +
            esc(x.followups[0].question) + '</div>' : '') +
          '</div>';
      }).join('') + '</div>' +

      '<div class="report-section"><h2>可执行改进计划</h2>' +
      (s.actions || []).map(function (a) {
        return '<div class="action-item"><span class="action-pri ' + esc(a.priority) + '">' + esc(a.priority) + '</span>' +
          '<div class="action-body"><h3>' + esc(a.title) + '</h3>' +
          '<p><strong>练什么：</strong>' + esc(a.what) + '</p>' +
          '<p><strong>怎么练：</strong>' + esc(a.how) + '</p>' +
          '<p><strong>为什么：</strong>' + esc(a.why) + '</p></div></div>';
      }).join('') + '</div>' +

      '<div class="report-credibility"><h3>关于这份报告的可靠性</h3>' +
      '<p>逐题回答、得分与追问记录来自你本次演练的原始记录，未经模型改写。能力画像、岗位覆盖度与改进计划由模型综合生成，属于启发式判断，不等同于真实面试官的评价，也不代表任何 ATS 系统的官方分数。</p>' +
      '<p>一致性校验在 Mock 模式下基于数字与关键词比对，接入真实模型后为语义级判断。建议把本报告当作练习地图，而不是录用预测。</p></div>' +
      '</div>';
    $('#report-content').innerHTML = html;
  }

  function downloadReport() {
    if (!state.report) return;
    var r = state.report;
    var inner = $('#report-content').innerHTML;
    var doc = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>Inter U 面试模拟报告</title>' +
      '<style>' +
      'body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:820px;margin:40px auto;padding:0 24px;color:#16202f;line-height:1.7}' +
      'h1,h2,h3{font-weight:600}h1{font-size:26px}h2{font-size:16px;border-bottom:1px solid #e4e9f0;padding-bottom:8px;margin-top:28px}' +
      '.report-meta,.report-list,.review-qa,.action-body p,.coverage-row,.review-followup,.report-credibility{font-size:13px;color:#5b6a7f}' +
      '.report-meta{display:flex;gap:16px;flex-wrap:wrap}.report-kicker{color:#2563eb;font-size:11px;letter-spacing:2px}' +
      '.report-summary{display:flex;gap:16px;margin:24px 0}.report-score-box{width:110px;text-align:center;padding:16px;background:#eaf1ff;border-radius:12px}' +
      '.report-score-box strong{font-size:38px;color:#2563eb;display:block}.report-headline{flex:1;background:#f8fafc;padding:16px;border-radius:12px}' +
      '.review-item,.action-item{border:1px solid #e4e9f0;border-radius:10px;padding:14px;margin-bottom:10px}' +
      '.review-head{display:flex;justify-content:space-between;gap:12px}.review-head h3{font-size:13px}' +
      '.action-pri{font-weight:600;color:#b45309}.coverage-row{display:flex;gap:10px;padding:6px 0}' +
      '.report-credibility{background:#f8fafc;padding:16px;border-radius:10px;margin-top:28px}' +
      '</style></head><body>' + inner + '</body></html>';
    var blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'InterU-面试模拟报告-' + new Date().toISOString().slice(0, 10) + '.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
    toast('报告已下载');
  }

  function resetChallenge() {
    state.verify = null;
    state.suggestion = null;
    state.followups = [];
    state.followupIndex = 0;
    state.followupResults = [];
    state.compareResult = null;
  }

  function nextQuestion() {
    state.qIndex++;
    resetChallenge();
    if (state.qIndex >= state.questions.length) finishInterview();
    else { goStep(5); renderQuestion(); }
  }

  function init() {
    restore();
    updateModelPill();
    bindInput();
    bindSettings();
    bindInlineApi();
    bindFlow();
    refreshInputState();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
