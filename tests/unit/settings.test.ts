import { describe, it, expect, beforeEach } from 'vitest';
import {
  getDownloadSettings,
  saveDownloadSettings,
  resetDownloadSettings,
  resolveDownloadRelativePath,
  sanitizePathSegment,
  sanitizeFilename,
  DEFAULT_SETTINGS,
} from '../../src/utils/settings';

describe('Settings & Path Resolution Unit Tests', () => {
  beforeEach(() => {
    resetDownloadSettings();
  });

  it('should return default settings initially', () => {
    const settings = getDownloadSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(settings.subfolder).toBe('');
    expect(settings.autoTitleFolder).toBe(false);
    expect(settings.alwaysAskSaveAs).toBe(false);
    expect(settings.enableCdnPriority).toBe(true);
    expect(settings.cdnAutoFailover).toBe(true);
    expect(settings.cdnMinSpeedKB).toBe(300);
    expect(settings.cdnFailoverDurationSec).toBe(8);
    expect(settings.abdmEnabled).toBe(true);
    expect(settings.abdmPort).toBe(15151);
    expect(settings.defaultDownloaderEngine).toBe('internal');
    expect(settings.externalDownloaderId).toBe('abdm');
    expect(settings.externalDownloaderEnabled).toBe(true);
    expect(settings.aria2Port).toBe(6800);
    expect(settings.cdnPriorityOrder).toBeDefined();
    expect(settings.cdnPriorityOrder.length).toBeGreaterThan(0);
  });

  it('should save and retrieve updated settings', () => {
    saveDownloadSettings({
      subfolder: 'Custom/Anime',
      autoTitleFolder: false,
      alwaysAskSaveAs: true,
      enableCdnPriority: false,
      cdnPriorityOrder: ['ali', 'cos'],
      cdnAutoFailover: false,
      cdnMinSpeedKB: 500,
      cdnFailoverDurationSec: 10,
      abdmEnabled: false,
      abdmPort: 16161,
      defaultDownloaderEngine: 'external',
      externalDownloaderId: 'aria2_rpc',
      externalDownloaderEnabled: false,
      aria2Port: 7800,
      aria2Secret: 'secret123',
    });

    const updated = getDownloadSettings();
    expect(updated.subfolder).toBe('Custom/Anime');
    expect(updated.autoTitleFolder).toBe(false);
    expect(updated.alwaysAskSaveAs).toBe(true);
    expect(updated.enableCdnPriority).toBe(false);
    expect(updated.cdnPriorityOrder).toEqual(['ali', 'cos']);
    expect(updated.cdnAutoFailover).toBe(false);
    expect(updated.cdnMinSpeedKB).toBe(500);
    expect(updated.cdnFailoverDurationSec).toBe(10);
    expect(updated.abdmEnabled).toBe(false);
    expect(updated.abdmPort).toBe(16161);
    expect(updated.defaultDownloaderEngine).toBe('external');
    expect(updated.externalDownloaderId).toBe('aria2_rpc');
    expect(updated.externalDownloaderEnabled).toBe(false);
    expect(updated.aria2Port).toBe(7800);
    expect(updated.aria2Secret).toBe('secret123');
  });

  it('should reset settings back to default', () => {
    saveDownloadSettings({
      subfolder: 'MyPath',
      autoTitleFolder: false,
      alwaysAskSaveAs: true,
      enableCdnPriority: false,
      cdnPriorityOrder: ['ali', 'cos'],
      cdnAutoFailover: false,
      cdnMinSpeedKB: 100,
      cdnFailoverDurationSec: 15,
      abdmEnabled: false,
      abdmPort: 18888,
      defaultDownloaderEngine: 'external',
      externalDownloaderId: 'aria2_rpc',
      externalDownloaderEnabled: false,
      aria2Port: 9999,
    });

    const reset = resetDownloadSettings();
    expect(reset).toEqual(DEFAULT_SETTINGS);
    expect(getDownloadSettings().subfolder).toBe('');
    expect(getDownloadSettings().autoTitleFolder).toBe(false);
    expect(getDownloadSettings().enableCdnPriority).toBe(true);
    expect(getDownloadSettings().cdnAutoFailover).toBe(true);
    expect(getDownloadSettings().cdnMinSpeedKB).toBe(300);
    expect(getDownloadSettings().cdnFailoverDurationSec).toBe(8);
    expect(getDownloadSettings().abdmEnabled).toBe(true);
    expect(getDownloadSettings().abdmPort).toBe(15151);
    expect(getDownloadSettings().defaultDownloaderEngine).toBe('internal');
    expect(getDownloadSettings().externalDownloaderId).toBe('abdm');
    expect(getDownloadSettings().externalDownloaderEnabled).toBe(true);
    expect(getDownloadSettings().aria2Port).toBe(6800);
    expect(getDownloadSettings().cdnPriorityOrder).toBeDefined();
  });

  describe('sanitizePathSegment & sanitizeFilename', () => {
    it('should strip illegal characters, control chars, and trailing dots/spaces', () => {
      expect(sanitizePathSegment('视频: 标题/测试*?\u0007...  ')).toBe('视频_ 标题_测试__');
      expect(sanitizePathSegment('..')).toBe('');
      expect(sanitizePathSegment('.')).toBe('');
    });

    it('should prefix Windows reserved device names', () => {
      expect(sanitizePathSegment('CON')).toBe('_CON');
      expect(sanitizePathSegment('nul')).toBe('_nul');
      expect(sanitizeFilename('CON.mp4')).toBe('_CON.mp4');
    });

    it('should preserve extension and truncate long stems without splitting emoji pairs', () => {
      const longTitle = '😀'.repeat(150);
      const safe = sanitizeFilename(`${longTitle}.mp4`, 100);
      expect(safe.endsWith('.mp4')).toBe(true);
      expect(Array.from(safe.slice(0, -4)).length).toBe(100);
      expect(safe).not.toContain('\uFFFD');
    });

    it('should fallback to default stem when sanitized filename stem is empty', () => {
      expect(sanitizeFilename('...   .mp4')).toBe('bilibili_download.mp4');
    });
  });

  describe('resolveDownloadRelativePath', () => {
    it('should save directly to root filename by default without subfolders', () => {
      const relPath = resolveDownloadRelativePath('video.mp4', '测试视频标题');
      expect(relPath).toBe('video.mp4');
    });

    it('should generate standard relative path when subfolder and autoTitleFolder are enabled', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: 'bili-dl',
        autoTitleFolder: true,
      });

      const relPath = resolveDownloadRelativePath('video.mp4', '测试视频标题');
      expect(relPath).toBe('bili-dl/测试视频标题/video.mp4');
    });

    it('should strip _P1 suffix from folder name but retain it in filename', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: 'bili-dl',
        autoTitleFolder: true,
      });

      const relPath = resolveDownloadRelativePath(
        '测试视频_P1_第一讲.mp4',
        '测试视频_P1_第一讲'
      );
      expect(relPath).toBe('bili-dl/测试视频/测试视频_P1_第一讲.mp4');
    });

    it('should sanitize illegal characters and trailing dots in folder name', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: 'bili-dl',
        autoTitleFolder: true,
      });

      const dirtyTitle = '课程: 深入/浅出*探索? <第1章> | 特别篇...';
      const relPath = resolveDownloadRelativePath('video.mp4', dirtyTitle);
      const folder = relPath.split('/')[1];
      expect(folder).not.toMatch(/[\\/:*?"<>|]/);
      expect(relPath).toBe('bili-dl/课程_ 深入_浅出_探索_ _第1章_ _ 特别篇/video.mp4');
    });

    it('should skip title folder when autoTitleFolder is disabled', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: 'bili-dl',
        autoTitleFolder: false,
      });

      const relPath = resolveDownloadRelativePath('video.mp4', '测试视频标题');
      expect(relPath).toBe('bili-dl/video.mp4');
    });

    it('should handle custom multi-level subfolder and strip traversal segments', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: '/Videos/../BiliBili/',
        autoTitleFolder: true,
      });

      const relPath = resolveDownloadRelativePath('video.mp4', '测试视频');
      expect(relPath).toBe('Videos/BiliBili/测试视频/video.mp4');
    });

    it('should handle empty subfolder cleanly', () => {
      saveDownloadSettings({
        ...DEFAULT_SETTINGS,
        subfolder: '   ',
        autoTitleFolder: false,
      });

      const relPath = resolveDownloadRelativePath('video.mp4');
      expect(relPath).toBe('video.mp4');
    });
  });
});
