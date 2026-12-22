import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { extractRules, fail } from './_gemini.js';

export const maxDuration = 60;

// Impede que o endpoint seja usado para acessar endereços internos
const blocked = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]
] as const) blocked.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) {
  blocked.addSubnet(ip, bits, 'ipv6');
}

async function safeGet(input: string): Promise<{ url: string; body: string }> {
  let url = new URL(input);
  for (let hop = 0; hop < 4; hop++) {
    if (!/^https?:$/.test(url.protocol)) throw new Error('Use um endereço http ou https.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (addrs.some((a) => blocked.check(a.address, isIP(a.address) === 6 ? 'ipv6' : 'ipv4'))) {
      throw new Error('Endereço não permitido.');
    }
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) throw new Error(`A página respondeu HTTP ${res.status}.`);
    return { url: url.href, body: (await res.text()).slice(0, 300_000) };
  }
  throw new Error('Redirecionamentos demais.');
}

export async function POST(request: Request) {
  try {
    const { url } = (await request.json()) as { url?: string };
    if (!url) return fail(400, 'Informe a URL.');

    const page = await safeGet(url);

    // Tokens costumam estar no CSS: lê até 4 folhas de estilo ligadas à página
    const hrefs = [...page.body.matchAll(/<link\b[^>]*>/gi)]
      .map((m) => m[0])
      .filter((tag) => /rel=["']?stylesheet/i.test(tag))
      .map((tag) => /href=["']([^"']+)["']/i.exec(tag)?.[1])
      .filter((h): h is string => Boolean(h))
      .slice(0, 4);
    const sheets = await Promise.allSettled(hrefs.map((h) => safeGet(new URL(h, page.url).href)));
    const css = sheets.map((s) => (s.status === 'fulfilled' ? s.value.body : '')).join('\n');

    const html = page.body
      .replace(/<(script|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/\s+/g, ' ');

    return await extractRules([
      { text: `Extraia as regras de marca deste design system.\n\nHTML:\n${html.slice(0, 120_000)}\n\nCSS:\n${css.slice(0, 120_000)}` }
    ]);
  } catch (err) {
    return fail(400, 'Não foi possível ler a URL.', err instanceof Error ? err.message : String(err));
  }
}
