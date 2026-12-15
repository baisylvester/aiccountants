/** Clipboard permission can remain pending when a browser tab is in the background. */
export async function copyText(value: string, clipboard: Pick<Clipboard, 'writeText'> | undefined = globalThis.navigator?.clipboard) {
  if (!clipboard) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      clipboard.writeText(value),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Clipboard timed out')), 3000); }),
    ]);
    return true;
  } catch { return false; }
  finally { if (timer) clearTimeout(timer); }
}
