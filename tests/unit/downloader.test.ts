import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GM_download } from '$';

vi.mock('../../src/api/http', () => ({
  requestChunkedBuffer: vi.fn().mockImplementation((_urls: string[], onProgress?: (l: number, t: number, s: string) => void) => {
    onProgress?.(1000, 1000, '5.0 MB/s');
    return Promise.resolve(new Uint8Array([1, 2, 3, 4]).buffer);
  }),
}));

vi.mock('../../src/media/muxer', () => ({
  muxMp4: vi.fn().mockImplementation((_v: ArrayBuffer, _a: ArrayBuffer, onProgress?: (pct: number) => void) => {
    onProgress?.(100);
    return Promise.resolve(new Blob(['mock-muxed-mp4'], { type: 'video/mp4' }));
  }),
}));

import { downloadAndMuxMp4, downloadAudio, saveBlobAsFile, directDownload } from '../../src/media/downloader';
import { muxMp4 } from '../../src/media/muxer';
import { DEFAULT_SETTINGS, resetDownloadSettings, saveDownloadSettings } from '../../src/utils/settings';
import type { VideoStreamItem, AudioStreamItem } from '../../src/types';

describe('Downloader Unit Tests', () => {
  const mockVideo: VideoStreamItem = {
    id: 80,
    qualityName: '1080P 高清',
    codecName: 'HEVC',
    codec: 'hev1.1.6.L150.90',
    sizeMB: '120.0',
    baseUrl: 'https://example.com/video.m4s',
    bandwidth: 2500000,
    width: 1920,
    height: 1080,
    frameRate: '30',
  };

  const mockAudio: AudioStreamItem = {
    id: 30280,
    name: '320Kbps 高品质音轨',
    qualityDesc: '320Kbps',
    codec: 'mp4a.40.2',
    sizeMB: '10.5',
    baseUrl: 'https://example.com/audio.m4s',
    bandwidth: 320000,
  };

  let clickedAnchors: Array<{ href: string; download: string }> = [];
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    resetDownloadSettings();
    clickedAnchors = [];
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clickedAnchors.push({ href: this.href, download: this.download });
    });
  });

  afterEach(() => {
    clickSpy.mockRestore();
  });

  it('should mux audio and video and use native anchor download with exact title by default', async () => {
    const progressUpdates: unknown[] = [];
    const onProgress = vi.fn((state) => progressUpdates.push(state));

    await downloadAndMuxMp4('测试视频', mockVideo, mockAudio, onProgress, 'test-trace');

    expect(muxMp4).toHaveBeenCalledTimes(1);
    expect(GM_download).not.toHaveBeenCalled();
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0]?.download).toBe('测试视频_1080P 高清_HEVC.mp4');

    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'completed',
        progress: 100,
        message: '下载与混流完成，已保存到本地',
      })
    );
  });

  it('reports mux failure without saving a file or reporting completion', async () => {
    vi.mocked(muxMp4).mockRejectedValueOnce(new Error('视频轨样本不完整'));
    const progress = vi.fn();
    await expect(downloadAndMuxMp4('损坏视频', mockVideo, mockAudio, progress))
      .rejects.toThrow('视频轨样本不完整');
    expect(GM_download).not.toHaveBeenCalled();
    expect(clickedAnchors).toHaveLength(0);
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    expect(progress).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
  });

  it('should save with "_仅画面(无声)" suffix and skip muxMp4 when audio is undefined', async () => {
    const progressUpdates: unknown[] = [];
    const onProgress = vi.fn((state) => progressUpdates.push(state));

    await downloadAndMuxMp4('测试视频', mockVideo, undefined, onProgress, 'test-trace');

    // Should NOT call muxMp4 because there is no audio to mux
    expect(muxMp4).not.toHaveBeenCalled();
    expect(GM_download).not.toHaveBeenCalled();
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0]?.download).toBe('测试视频_1080P 高清_HEVC_仅画面(无声).mp4');

    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'completed',
        progress: 100,
        message: '纯画面视频下载完成，已保存到本地',
      })
    );
  });

  it('should download pure audio and save as .m4a via native anchor download by default', async () => {
    const progressUpdates: unknown[] = [];
    const onProgress = vi.fn((state) => progressUpdates.push(state));

    await downloadAudio('测试视频', mockAudio, onProgress, 'test-audio');

    expect(GM_download).not.toHaveBeenCalled();
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0]?.download).toBe('测试视频_320Kbps 高品质音轨.m4a');

    expect(onProgress).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'completed',
        progress: 100,
      })
    );
  });

  it('should use GM_download without HTTP headers when custom subfolder or title folder is enabled', async () => {
    saveDownloadSettings({
      ...DEFAULT_SETTINGS,
      subfolder: 'bili-dl',
      autoTitleFolder: true,
    });

    const blob = new Blob(['data'], { type: 'video/mp4' });
    await saveBlobAsFile(blob, '测试视频_1080P 高清_HEVC.mp4', '测试视频');

    expect(GM_download).toHaveBeenCalledTimes(1);
    expect(clickedAnchors).toHaveLength(0);

    const callArgs = (GM_download as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(callArgs.name).toBe('bili-dl/测试视频/测试视频_1080P 高清_HEVC.mp4');
    expect(callArgs.headers).toBeUndefined();
  });

  it('should fall back to native anchor download when GM_download reports an error, except user cancellation', async () => {
    saveDownloadSettings({
      ...DEFAULT_SETTINGS,
      alwaysAskSaveAs: true,
    });

    const mockGm = GM_download as unknown as ReturnType<typeof vi.fn>;
    mockGm.mockImplementationOnce((opts: { onerror?: (err: { error: string }) => void }) => {
      opts.onerror?.({ error: 'not_whitelisted' });
      return { abort: () => {} };
    });

    await saveBlobAsFile(new Blob(['data'], { type: 'video/mp4' }), '复仇者联盟10086.mp4', '复仇者联盟10086');
    expect(clickedAnchors).toHaveLength(1);
    expect(clickedAnchors[0]?.download).toBe('复仇者联盟10086.mp4');

    // User cancellation should NOT trigger a surprise anchor download
    clickedAnchors = [];
    mockGm.mockImplementationOnce((opts: { onerror?: (err: { error: string }) => void }) => {
      opts.onerror?.({ error: 'user_canceled' });
      return { abort: () => {} };
    });

    await saveBlobAsFile(new Blob(['data'], { type: 'video/mp4' }), '复仇者联盟10086.mp4', '复仇者联盟10086');
    expect(clickedAnchors).toHaveLength(0);
  });

  it('should pass Referer header and sanitized filename for remote directDownload', () => {
    directDownload('https://i0.hdslb.com/bfs/archive/cover.jpg', '测试:封面....jpg');

    expect(GM_download).toHaveBeenCalledTimes(1);
    const callArgs = (GM_download as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(callArgs.name).toBe('测试_封面.jpg');
    expect(callArgs.headers).toEqual({ Referer: 'https://www.bilibili.com/' });
  });
});
