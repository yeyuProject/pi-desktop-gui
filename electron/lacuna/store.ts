import { lock } from 'proper-lockfile';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

export const STORE_DIR_NAME = '.lacuna';

// 索引是从 Markdown 重建出来的派生数据，不进 git（ADR-0004）；trash/ 是 lacuna remove 删掉的节点，git 历史里本来就有。
export const STORE_GITIGNORE_LINES = ['index.db', 'index.db-*', 'trash/'];
const STORE_GITIGNORE = `${STORE_GITIGNORE_LINES.join('\n')}\n`;

/** 唯一的知识库位置：默认 ~/.lacuna，可以用环境变量 LACUNA_HOME 改（ADR-0010）。 */
export function storeRoot(): string {
  const override = process.env.LACUNA_HOME;
  return path.resolve(override ? override : path.join(homedir(), STORE_DIR_NAME));
}

/**
 * 1. 把锁放在知识库内，让 Pi 和面板改同一份文件时排队。
 * 2. 拿锁后再读最新内容，所有修改结束或抛错后释放锁。
 */
export async function withStoreWrite<T>(write: (root: string) => T) {
  // 1. 新建词同时修改上一层的依赖，几个会话共用一把锁。
  const root = storeRoot();
  mkdirSync(root, { recursive: true });
  const release = await lock(path.join(root, '.write'), {
    realpath: false,
    retries: { retries: 50, minTimeout: 10, maxTimeout: 100 },
  });
  try {
    // 2. 首次写入才建目录，单纯查看不创建知识库。
    mkdirSync(path.join(root, 'nodes'), { recursive: true });
    const ignore = path.join(root, '.gitignore');
    if (!existsSync(ignore)) writeFileSync(ignore, STORE_GITIGNORE);
    return write(root);
  } finally {
    await release();
  }
}

export function trashFile(root: string, source: string, folder = '') {
  const dir = path.join(root, 'trash', folder);
  mkdirSync(dir, { recursive: true });
  const { name, ext, base } = path.parse(source);
  const target = path.join(dir, base);
  renameSync(source, existsSync(target) ? path.join(dir, name + '-' + randomUUID() + ext) : target);
}
