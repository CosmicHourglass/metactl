'use strict';

// 会话级「直连 DNS → system」：只写临时配置，不改 profile.yaml / config.yaml / config.json。
const fs = require('fs');
const path = require('path');
const YAML = require('yaml');
const { fail } = require('./errors');
const { writeAtomic } = require('./paths');
const { stripBom } = require('./profile');

const TMP_NAME = 'config.dns-system.yaml';

function tmpConfigPath(p) {
  return path.join(p.tmpDir, TMP_NAME);
}

function wantsDnsSystem(optsOrCtx) {
  const opts = optsOrCtx && optsOrCtx.opts ? optsOrCtx.opts : optsOrCtx;
  return !!(opts && opts.dnsSystem);
}

// 从正式 config.yaml 生成带 direct-nameserver: [system] 的临时文件；正式文件不动。
function buildTempConfig(p) {
  if (!fs.existsSync(p.configYaml)) {
    fail('E_NOT_INITIALIZED', '缺少生成配置 config.yaml',
      '请将 profile.yaml 就位后执行 metactl start / connect');
  }
  const text = stripBom(fs.readFileSync(p.configYaml, 'utf8'));
  const doc = YAML.parseDocument(text, { uniqueKeys: false, logLevel: 'silent' });
  if (doc.errors.length) {
    fail('E_CONFIG_WRITE', `配置 YAML 解析失败: ${doc.errors[0].message}`,
      '请检查 profile.yaml 后重新 start / connect');
  }
  const dnsVal = doc.get('dns');
  // 与 yaml-patch 一致：没有 dns 块就不凭空造半个配置
  if (!dnsVal || typeof dnsVal !== 'object' || Array.isArray(dnsVal)) {
    fail('E_CONFIG_WRITE', '当前配置没有 dns 块，无法覆写直连 DNS',
      '请确认订阅含 dns 配置，或更新 profile.yaml 后重新 start / connect');
  }
  try {
    doc.setIn(['dns', 'direct-nameserver'], ['system']);
  } catch (e) {
    fail('E_CONFIG_WRITE', '写入 direct-nameserver 失败',
      '请检查 profile.yaml 后重新 start / connect', e);
  }
  let out;
  try { out = String(doc); }
  catch (e) {
    fail('E_CONFIG_WRITE', '生成临时配置失败', '请查看 .runtime/logs/metactl.log', e);
  }
  if (!out.endsWith('\n')) out += '\n';
  fs.mkdirSync(p.tmpDir, { recursive: true });
  const dest = tmpConfigPath(p);
  writeAtomic(dest, out);
  return dest;
}

module.exports = {
  TMP_NAME, tmpConfigPath, wantsDnsSystem, buildTempConfig,
};
