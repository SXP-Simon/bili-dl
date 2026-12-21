/**
 * 下载落盘路径与保存偏好设置管理模块
 */

import { GM_getValue, GM_setValue } from '$';
import { DEFAULT_CDN_ORDER } from './cdn';

export interface DownloadSettings {
  subfolder: string; // 下载相对子目录 (默认 ''，留空走浏览器原生保存以确保文件名稳定)
  autoTitleFolder: boolean; // 是否自动以视频标题建立子目录 (默认 false)
  alwaysAskSaveAs: boolean; // 每次下载是否弹出另存为对话框 (默认 false)
  enableCdnPriority: boolean; // 智能优选国内高速 CDN 节点 (默认 true)
  cdnPriorityOrder: string[]; // CDN 节点优先级排序列表 (ID 数组，靠前优先)
  cdnAutoFailover: boolean; // 慢速自动切换备选 CDN 节点 (默认 true)
  cdnMinSpeedKB: number; // 慢速换源判定阈值 (KB/s，默认 300)
  cdnFailoverDurationSec: number; // 慢速持续判定时间 (秒，默认 8)
  defaultDownloaderEngine: 'internal' | 'external'; // 默认下载引擎 (默认 'internal')
  externalDownloaderId: string; // 选用的外部持久化下载器 ID (默认 'abdm')
  externalDownloaderEnabled: boolean; // 是否启用外部持久化下载器功能 (默认 true)
  abdmPort: number; // AB Download Manager 监听端口 (默认 15151)
  aria2Port: number; // Aria2 监听端口 (默认 6800)
  aria2Secret?: string; // Aria2 RPC 访问密钥
  downloadersConfig?: Record<string, { port?: number; secret?: string; [key: string]: unknown }>; // 可扩展下载器配置存储字典
  abdmEnabled?: boolean; // 兼容旧字段
  whisperModel?: string; // 默认 'onnx-community/whisper-tiny'
  whisperDevice?: 'auto' | 'webgpu' | 'wasm'; // 默认 'auto'
  whisperMirror?: 'hf-mirror' | 'huggingface' | 'custom'; // 默认 'hf-mirror'
  whisperCustomMirrorUrl?: string; // 默认 ''
  whisperLanguage?: string; // 默认 'chinese'
  whisperReturnTimestamps?: boolean; // 默认 true
}

export const DEFAULT_SETTINGS: DownloadSettings = {
  subfolder: '',
  autoTitleFolder: false,
  alwaysAskSaveAs: false,
  enableCdnPriority: true,
  cdnPriorityOrder: [...DEFAULT_CDN_ORDER],
  cdnAutoFailover: true,
  cdnMinSpeedKB: 300,
  cdnFailoverDurationSec: 8,
  defaultDownloaderEngine: 'internal',
  externalDownloaderId: 'abdm',
  externalDownloaderEnabled: true,
  abdmPort: 15151,
  aria2Port: 6800,
  aria2Secret: '',
  abdmEnabled: true,
  whisperModel: 'onnx-community/whisper-tiny',
  whisperDevice: 'auto',
  whisperMirror: 'hf-mirror',
  whisperCustomMirrorUrl: '',
  whisperLanguage: 'chinese',
  whisperReturnTimestamps: true,
};

const SETTINGS_KEY = 'bili_dl_download_settings';

export function resetDownloadSettings(): DownloadSettings {
  saveDownloadSettings(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS };
}

export function getDownloadSettings(): DownloadSettings {
  try {
    let parsed: Partial<DownloadSettings> | null = null;
    if (typeof GM_getValue !== 'undefined') {
      const saved = (GM_getValue as (key: string) => string | undefined)(SETTINGS_KEY);
      if (saved) parsed = JSON.parse(saved);
    } else {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) parsed = JSON.parse(saved);
    }
    if (parsed) {
      if (parsed.abdmEnabled !== undefined && parsed.externalDownloaderEnabled === undefined) {
        parsed.externalDownloaderEnabled = parsed.abdmEnabled;
      }
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

export function saveDownloadSettings(settings: DownloadSettings): void {
  const jsonStr = JSON.stringify(settings);
  try {
    if (typeof GM_setValue !== 'undefined') {
      GM_setValue(SETTINGS_KEY, jsonStr);
    }
  } catch {}
  try {
    localStorage.setItem(SETTINGS_KEY, jsonStr);
  } catch {}
}

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const ILLEGAL_PATH_CHARS_RE = /[\\/:*?"<>|]/g;

function truncateCodePoints(value: string, maxLength: number): string {
  const chars = Array.from(value);
  return chars.length > maxLength ? chars.slice(0, maxLength).join('') : value;
}

/**
 * 清洗单个目录名或文件名主干，剔除跨平台非法字符、控制字符、末尾点/空格与 Windows 保留设备名
 */
export function sanitizePathSegment(segment: string, maxLength = 80): string {
  let cleaned = segment
    .replace(/[\r\n\t]+/g, ' ')
    .replace(CONTROL_CHARS_RE, '')
    .replace(ILLEGAL_PATH_CHARS_RE, '_')
    .trim()
    .replace(/[. ]+$/, '')
    .trim();

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }

  cleaned = truncateCodePoints(cleaned, maxLength).replace(/[. ]+$/, '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return '';
  }

  if (WINDOWS_RESERVED_NAME_RE.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }

  return cleaned;
}

/**
 * 清洗最终下载文件名（保留扩展名并限制主干长度，避免路径超长或非法字符导致浏览器忽略文件名）
 */
export function sanitizeFilename(filename: string, maxStemLength = 120): string {
  const raw = filename.trim();
  const lastDot = raw.lastIndexOf('.');
  let stem = raw;
  let ext = '';

  if (lastDot > 0) {
    const candidateExt = raw.slice(lastDot + 1);
    if (/^[a-zA-Z0-9]{1,10}$/.test(candidateExt)) {
      stem = raw.slice(0, lastDot);
      ext = `.${candidateExt}`;
    }
  }

  const safeStem = sanitizePathSegment(stem, maxStemLength) || 'bilibili_download';
  return `${safeStem}${ext}`;
}

/**
 * 解析并生成最终文件在下载器中的相对路径
 */
export function resolveDownloadRelativePath(filename: string, videoTitle?: string): string {
  const settings = getDownloadSettings();
  const pathParts: string[] = [];

  const subSegments = settings.subfolder
    .split(/[/\\]+/)
    .map((part) => sanitizePathSegment(part, 80))
    .filter(Boolean);
  if (subSegments.length > 0) {
    pathParts.push(...subSegments);
  }

  if (settings.autoTitleFolder && videoTitle) {
    const cleanTitle = sanitizePathSegment(videoTitle.split('_P')[0] || '', 80);
    if (cleanTitle) {
      pathParts.push(cleanTitle);
    }
  }

  pathParts.push(sanitizeFilename(filename));
  return pathParts.join('/');
}
