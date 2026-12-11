/*
 * Inter U · AI Provider Adapter
 * 统一封装 OpenAI / DeepSeek / Anthropic 三家接口，向业务层暴露单一调用方法。
 * 设计要点：
 *  1. 每家端点和鉴权头不同，差异全部收在这里，业务层不感知。
 *  2. 浏览器直连：OpenAI / DeepSeek 允许跨域；Anthropic 需显式带
 *     anthropic-dangerous-direct-browser-access 头，否则 403。
 *  3. 所有调用都要求模型返回 JSON，解析失败时抛出可读错误，由上层降级。
 */
(function (global) {
  'use strict';

  var DEFAULTS = {
    openai: 'gpt-4o-mini',
    deepseek: 'deepseek-chat',
    anthropic: 'claude-3-5-haiku-latest'
  };

  var ENDPOINTS = {
    openai: 'https://api.openai.com/v1/chat/completions',
    deepseek: 'https://api.deepseek.com/chat/completions',
    anthropic: 'https://api.anthropic.com/v1/messages'
  };

  var LABELS = {
    mock: 'Mock 演示',
    openai: 'OpenAI',
    deepseek: 'DeepSeek',
    anthropic: 'Claude'
  };

  function buildRequest(provider, model, apiKey, system, user, maxTokens) {
    maxTokens = maxTokens || 2048;
    if (provider === 'anthropic') {
      return {
        url: ENDPOINTS.anthropic,
        options: {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true'
          },
          body: JSON.stringify({
            model: model,
            max_tokens: maxTokens,
            system: system,
            messages: [{ role: 'user', content: user }]
          })
        },
        extract: function (data) { return data.content[0].text; }
      };
    }
    // OpenAI 与 DeepSeek 同为 Chat Completions 协议
    return {
      url: ENDPOINTS[provider] || ENDPOINTS.openai,
      options: {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'authorization': 'Bearer ' + apiKey
        },
        body: JSON.stringify({
          model: model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user }
          ],
          temperature: 0.4,
          max_tokens: maxTokens
        })
      },
      extract: function (data) { return data.choices[0].message.content; }
    };
  }

  // 从模型输出里稳健地取出 JSON：容忍 ```json 包裹和前后解释文字
  function parseJSON(text) {
    if (typeof text !== 'string') throw new Error('模型返回内容为空');
    var cleaned = text.trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    var start = cleaned.indexOf('{');
    var end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) cleaned = cleaned.slice(start, end + 1);
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      throw new Error('模型未返回有效 JSON，请重试或更换模型');
    }
  }

  var SYSTEM_PROMPT = [
    '你是 Inter U 面试演练助手的结构化输出引擎。',
    '严格只输出一个 JSON 对象，不要输出任何解释性文字或 Markdown 代码块标记。',
    '所有文本内容使用简体中文。',
    '输出必须能被 JSON.parse 直接解析。'
  ].join(' ');

  /**
   * 统一调用入口
   * @param {Object} cfg { provider, model, apiKey }
   * @param {String} userPrompt
   * @returns {Promise<Object>} 解析后的 JSON 对象
   */
  function call(cfg, userPrompt) {
    if (!cfg || cfg.provider === 'mock') {
      return Promise.reject(new Error('当前为 Mock 模式，请调用 Mock 引擎'));
    }
    if (!cfg.apiKey) {
      return Promise.reject(new Error('尚未填写 ' + LABELS[cfg.provider] + ' 的 API Key'));
    }
    var model = cfg.model || DEFAULTS[cfg.provider];
    var req = buildRequest(cfg.provider, model, cfg.apiKey, SYSTEM_PROMPT, userPrompt);

    return fetch(req.url, req.options)
      .then(function (res) {
        if (!res.ok) {
          return res.text().then(function (body) {
            var msg = '';
            try { msg = (JSON.parse(body).error.message) || ''; } catch (e) {}
            if (res.status === 401) throw new Error('API Key 无效或已过期（401）');
            if (res.status === 429) throw new Error('请求过于频繁或余额不足（429），请稍后重试');
            if (res.status === 403) throw new Error('请求被拒绝（403），请确认模型权限与浏览器直连设置');
            throw new Error('模型请求失败（' + res.status + '）：' + (msg || body.slice(0, 120)));
          });
        }
        return res.json();
      })
      .then(function (data) { return parseJSON(req.extract(data)); });
  }

  global.InterUProviders = {
    call: call,
    parseJSON: parseJSON,
    defaults: DEFAULTS,
    labels: LABELS,
    systemPrompt: SYSTEM_PROMPT
  };
})(window);
