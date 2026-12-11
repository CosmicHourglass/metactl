'use strict';

// 从 profile.yaml 生成并提交 config.yaml（build → mihomo -t → commit）。
// 启动内核前、以及 sub 拉取后都走这里；手换 profile 时顺带清掉 URL 来源标志。

const fs = require('fs');
const crypto = require('crypto');
const yamlPatch = require('./yaml-patch');
const validate = require('./validate');
const geodata = require('./geodata');
const profile = require('./profile');
const { readJson } = require('./paths');
const { fail } = require('./errors');

function requireKernel(p) {
  const info = readJson(p.kernelJson, null);
  if (info && info.tag && fs.existsSync(p.mihomoExe)) return info;
  fail('E_KERNEL_NOT_INSTALLED', '内核尚未安装，无法生成并校验配置',
    '请执行 metactl kernel install 安装官方内核');
}

function hashFile(file) {
  if (!fs.existsSync(file)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function hashProfileText(p) {
  if (!fs.existsSync(p.profileYaml)) return null;
  const text = profile.stripBom(fs.readFileSync(p.profileYaml, 'utf8'));
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

// 手换 profile.yaml 后：与 URL 快照 sha 不一致则退出 URL 模式，切断无参 sub。
function reconcileUrlSource(ctx) {
  const { p, logger } = ctx;
  const meta = readJson(p.profileMeta, null);
  if (!profile.isFromUrl(meta)) return { cleared: false, meta };
  const cur = hashProfileText(p);
  if (!cur) return { cleared: false, meta };
  // 无 sha256 的旧 meta 也视为不一致，避免误留 URL 更新能力
  if (meta.sha256 && meta.sha256 === cur) return { cleared: false, meta };
  const next = profile.writeLocalMeta(p, {
    displayName: meta.displayName || 'local',
    bytes: meta.bytes,
    sha256: cur,
  });
  if (logger) {
    logger.info('检测到 profile.yaml 已相对 URL 订阅变更，已切换为本地配置（无参 sub 将不可用）');
  }
  return { cleared: true, meta: next };
}

async function applyProfile(ctx, opts) {
  const o = opts || {};
  const { p, logger } = ctx;
  if (!fs.existsSync(p.profileYaml)) {
    fail('E_NOT_INITIALIZED', '没有配置（缺少 profile.yaml）',
      '请将 Clash/mihomo YAML 放到 .runtime/profile.yaml，或执行 metactl sub --sub <订阅地址>');
  }

  const kernelInfo = requireKernel(p);
  reconcileUrlSource(ctx);

  const beforeSha = hashFile(p.configYaml);
  const built = yamlPatch.build(ctx);
  try {
    validate.validate(ctx, built.tmpFile);
  } catch (e) {
    if (e && e.code === 'E_CONFIG_INVALID' && geodata.isGeodataError(e)) {
      if (logger) logger.warn('内核需要 Geo 数据文件但自动下载失败，改由 metactl 补下后重试校验');
      const n = await geodata.ensure(ctx, o.mirror, geodata.wantedFromError(e));
      if (n > 0) validate.validate(ctx, built.tmpFile);
      else throw e;
    } else {
      throw e;
    }
  }
  const configPath = yamlPatch.commit(ctx, built);
  if (logger) logger.ok('生成的配置已通过 mihomo -t 校验');
  const changed = !beforeSha || beforeSha !== built.sha256;
  return {
    kernelInfo,
    configPath,
    sha256: built.sha256,
    changed,
  };
}

module.exports = { applyProfile, reconcileUrlSource, requireKernel, hashFile, hashProfileText };
