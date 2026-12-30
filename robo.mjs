#!/usr/bin/env node
// Robô FLASH: fila_flash (Supabase) -> MP4 30-50s 720x1280 máx 5MB faststart + capa
// -> Supabase Storage bucket "flash" -> status publicado. Erro = status erro + motivo.
// LIMITE: só material próprio/autorizado (autorizado=true) e link direto de arquivo
// de vídeo. Link de YouTube/Instagram/TikTok/Kwai de terceiro NÃO é baixado:
// vira erro com motivo, sem cookie, sem contornar bloqueio. 1 erro não para os outros.
// Limpeza: apaga publicado com mais de 7 dias e acima de 140 (arquivo + capa).
import { execFileSync } from 'child_process';
import fs from 'fs';

const URL_ = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_KEY;
if (!URL_ || !KEY) { console.error('Faltam SUPABASE_URL/SUPABASE_SERVICE_KEY nos Secrets'); process.exit(1); }
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const rest = (p, opt = {}) => fetch(URL_ + '/rest/v1/' + p, { ...opt, headers: { ...H, ...(opt.headers || {}) } });
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 60);

async function marcar(id, dados) {
  await rest('fila_flash?id=eq.' + id, { method: 'PATCH', body: JSON.stringify(dados) });
}
async function subir(nome, arquivo, tipo) {
  const r = await fetch(URL_ + '/storage/v1/object/flash/' + nome, {
    method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': tipo, 'x-upsert': 'true' },
    body: fs.readFileSync(arquivo) });
  if (!r.ok) throw new Error('upload ' + nome + ' HTTP ' + r.status);
  return URL_ + '/storage/v1/object/public/flash/' + nome;
}

const fila = await (await rest('fila_flash?status=eq.processando&order=criado_em.asc&limit=20')).json();
console.log('Na fila:', fila.length);
for (const item of fila) {
  try {
    if (!item.autorizado) throw new Error('sem autorização marcada — não publica');
    if (!item.origem || !item.credito) throw new Error('origem e crédito obrigatórios — não publica');
    if (/(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|kwai)/i.test(item.link))
      throw new Error('link de plataforma: envie o arquivo MP4 próprio/autorizado (link direto), não baixa de terceiro');
    const resp = await fetch(item.link);
    if (!resp.ok) throw new Error('download HTTP ' + resp.status);
    fs.writeFileSync('/tmp/entrada', Buffer.from(await resp.arrayBuffer()));
    const base = slug(item.titulo) + '-' + item.id.slice(0, 8), out = '/tmp/' + base + '.mp4';
    let ok = false;
    for (const crf of [28, 32, 36, 40, 44]) {
      execFileSync('ffmpeg', ['-y', '-i', '/tmp/entrada', '-t', '50',
        '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280',
        '-c:v', 'libx264', '-crf', String(crf), '-preset', 'veryfast',
        '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], { stdio: 'pipe' });
      if (fs.statSync(out).size <= 5e6) { ok = true; break; }
    }
    if (!ok) throw new Error('não coube em 5MB mesmo recomprimindo');
    execFileSync('ffmpeg', ['-y', '-i', out, '-frames:v', '1', '-q:v', '5', '/tmp/' + base + '.jpg'], { stdio: 'pipe' });
    const mp4 = await subir(base + '.mp4', out, 'video/mp4');
    const capa = await subir(base + '.jpg', '/tmp/' + base + '.jpg', 'image/jpeg');
    await marcar(item.id, { status: 'publicado', mp4_url: mp4, capa_url: capa,
      bytes: fs.statSync(out).size, publicado_em: new Date().toISOString(), motivo: null });
    console.log('publicado:', item.titulo);
  } catch (e) {
    await marcar(item.id, { status: 'erro', motivo: String(e.message || e).slice(0, 300) });
    console.log('erro:', item.titulo, '-', e.message);
  }
}
// Limpeza custo zero: >7 dias ou acima de 140 -> apaga arquivo + capa + linha
const pubs = await (await rest('fila_flash?status=eq.publicado&order=publicado_em.desc')).json();
for (const [i, v] of pubs.entries()) {
  const velho = (Date.now() - new Date(v.publicado_em)) / 864e5 > 7;
  if (velho || i >= 140) {
    for (const u of [v.mp4_url, v.capa_url]) if (u)
      await fetch(URL_ + '/storage/v1/object/flash/' + u.split('/flash/')[1],
        { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
    await rest('fila_flash?id=eq.' + v.id, { method: 'DELETE' });
    console.log('apagado (>7d ou >140):', v.titulo);
  }
}
const vivos = pubs.filter((v, i) => (Date.now() - new Date(v.publicado_em)) / 864e5 <= 7 && i < 140);
console.log(vivos.length, 'videos no feed,', (vivos.reduce((a, v) => a + (v.bytes || 0), 0) / 1e6).toFixed(1), 'MB de 700MB');
