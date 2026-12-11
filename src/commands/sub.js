'use strict';

// sub：按 URL 拉取/更新订阅快照，再生成配置。
// 无参更新仅当 profile.meta 带 URL 来源标志；本地手改 profile 后标志会被清掉。

const fs = require('fs');
const config = require('../config');
const profile = require('../profile');
const applyProfile = require('../apply-profile');
const proc = require('../process');
const { fail } = require('../errors');

function localOrSubHint(p) {
  if (fs.existsSync(p.profileYaml)) {
    return '当前为本地 profile.yaml；无参 sub 仅用于 URL 订阅更新。改用 URL 请执行 metactl sub --sub <地址>';
  }
  return '请执行 metactl sub --sub <订阅地址>，或将 Clash YAML 放到 .runtime/profile.yaml 后直接 start/connect';
}

async function run(ctx, args, opts) {
  const { p, cfg, logger } = ctx;
  config.validatePorts(cfg);
  // 先确认内核，避免无核时仍去拉订阅
  applyProfile.requireKernel(p);

  let subUrl = null;
  if (opts.sub) {
    subUrl = opts.sub;
  } else {
    const meta = profile.readMeta(p);
    if (!profile.isFromUrl(meta)) {
      fail('E_USAGE', '当前不是 URL 订阅来源，无法无参更新', localOrSubHint(p));
    }
    subUrl = meta.url;
  }

  if (!subUrl) {
    fail('E_SUB_BAD_URL', '缺少订阅地址',
      '首次请执行 metactl sub --sub <订阅地址>；或将 YAML 放到 .runtime/profile.yaml 后直接 start/connect');
  }

  const meta = await profile.fetch(ctx, subUrl);
  const applied = await applyProfile.applyProfile(ctx, { mirror: opts.mirror });

  const running = !!proc.status(ctx).running;
  const out = {
    subscription: {
      fromUrl: true,
      displayName: meta.displayName,
      bytes: meta.bytes,
      sha256: meta.sha256,
    },
    kernel: {
      tag: applied.kernelInfo.tag,
      arch: applied.kernelInfo.arch,
      compatible: !!applied.kernelInfo.compatible,
      sha256: applied.kernelInfo.sha256,
    },
    config: { file: applied.configPath, sha256: applied.sha256, changed: applied.changed },
    ports: cfg.ports,
    kernelRunning: running,
  };
  logger.json(out);
  logger.info(`订阅: ${logger.maskUrl(subUrl)} (${meta.displayName})`);
  logger.info(`配置: ${applied.configPath}`);
  logger.info(`端口: mixed ${cfg.ports.mixedPort} / socks ${cfg.ports.socksPort} / http ${cfg.ports.port} / 控制 ${cfg.ports.externalController}`);
  if (running) {
    logger.warn('内核正在运行，仍使用旧配置；请执行 metactl restart 或 metactl disconnect 后再 connect 使新配置生效');
  } else {
    logger.info('下一步: metactl connect');
  }
  return out;
}

module.exports = { run };
