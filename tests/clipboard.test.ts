import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from '../components/clipboard';

afterEach(() => { vi.useRealTimers(); });
describe('redirect address copying', () => {
  it('reports success after the address is written', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyText('https://app.example.invalid/callback', { writeText })).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://app.example.invalid/callback');
  });
  it('allows manual copying when clipboard access is denied', async () => {
    expect(await copyText('test', { writeText: vi.fn().mockRejectedValue(new Error('Permission denied')) })).toBe(false);
  });
  it('stops waiting when the browser leaves clipboard permission pending', async () => {
    vi.useFakeTimers();
    const pending = copyText('test', { writeText: () => new Promise<void>(() => {}) });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
