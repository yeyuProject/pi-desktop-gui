import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDocument } from 'yaml';
import { LacunaError } from './errors';
import { storeRoot } from './store';

export const DIVE_MODES = ['ask', 'outline'] as const;
export type DiveMode = (typeof DIVE_MODES)[number];

/** 配置项，含义见 docs/node-format.md 和 ADR-0006。 */
export interface LacunaConfig {
  dive: {
    /** ask：一边拆一边问；outline：先拆好整棵树，再让用户确认。 */
    mode: DiveMode;
  };
}

export const DEFAULT_CONFIG: LacunaConfig = { dive: { mode: 'ask' } };

export const CONFIG_FILE_NAME = 'config.yaml';

export interface LoadedConfig {
  config: LacunaConfig;
  /** 实际读到的配置文件。只有一个知识库，所以最多一个（ADR-0010）。 */
  files: string[];
  /** 不影响使用的问题，比如不认识的配置项。 */
  warnings: string[];
}

/** 读取配置：默认值，被 ~/.lacuna/config.yaml 覆盖。 */
export function loadConfig(): LoadedConfig {
  const candidates = [path.join(storeRoot(), CONFIG_FILE_NAME)];

  const config = structuredClone(DEFAULT_CONFIG);
  const files: string[] = [];
  const warnings: string[] = [];
  for (const file of candidates) {
    const data = readConfigFile(file);
    if (data === undefined) continue;
    files.push(file);
    applyConfig(config, data, file, warnings);
  }
  return { config, files, warnings };
}

function readConfigFile(file: string): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  const doc = parseDocument(text, { prettyErrors: false });
  const yamlError = doc.errors[0];
  if (yamlError)
    throw new LacunaError(`配置文件 ${file} 不是合法的 YAML，请检查缩进和引号。`, { cause: yamlError });
  return doc.toJS() ?? {};
}

function applyConfig(config: LacunaConfig, data: unknown, file: string, warnings: string[]): void {
  if (!isRecord(data)) throw new LacunaError(`配置文件 ${file} 应该是“配置项: 值”的形式`);
  for (const [key, value] of Object.entries(data)) {
    if (key !== 'dive') {
      warnings.push(`${file}：不认识的配置项 ${key}，已忽略`);
      continue;
    }
    if (value === null) continue;
    if (!isRecord(value)) throw new LacunaError(`配置文件 ${file} 里的 dive 应该是“配置项: 值”的形式`);
    for (const [subKey, subValue] of Object.entries(value)) {
      if (subKey !== 'mode') {
        warnings.push(`${file}：不认识的配置项 dive.${subKey}，已忽略`);
        continue;
      }
      if (typeof subValue === 'string' && (DIVE_MODES as readonly string[]).includes(subValue)) {
        config.dive.mode = subValue as DiveMode;
        continue;
      }
      throw new LacunaError(
        `配置文件 ${file} 里的 dive.mode 只能是 ${DIVE_MODES.join('、')}，现在是「${String(subValue)}」`,
      );
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
