import { accessToken } from './oauth';
export async function archiveWorkbook(org: string, folderId: string, name: string, workbook: Buffer, signal?: AbortSignal): Promise<string> {
  const token = await accessToken(org, 'google');
  const boundary = `aicc-${crypto.randomUUID()}`;
  const metadata = JSON.stringify({ name, parents: [folderId] });
  const content = Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`), workbook, Buffer.from(`\r\n--${boundary}--`)]);
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` }, body: content, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Drive archival failed. The local report is still available.');
  const file = await response.json(); return file.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`;
}
export async function notifySlack(org: string, channel: string, text: string, signal?: AbortSignal) {
  const token = await accessToken(org, 'slack');
  const response = await fetch('https://slack.com/api/chat.postMessage', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ channel, text, unfurl_links: false }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000) });
  const result = await response.json(); if (!response.ok || !result.ok) throw new Error('Slack notification failed. Check the channel and bot membership.');
}
