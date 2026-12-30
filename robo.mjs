#!/usr/bin/env node
// Robô FLASH: fila_flash (Supabase) -> MP4 até 60s máx 720x1280 leve máx 3MB faststart + capa
// -> Supabase Storage bucket "flash" -> status publicado. Erro = status erro + motivo.
// LIMITE: só material próprio/autorizado (autorizado=true + autorização registrada).
// Link do YouTube só baixa com autorização registrada, via yt-dlp sem cookie/login,
// sem contornar bloqueio. 1 erro não para os outros.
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

// Bucket público flash: robô cria sozinho se ainda não existir.
await fetch(URL_ + '/storage/v1/bucket', { method: 'POST', headers: H,
  body: JSON.stringify({ id: 'flash', name: 'flash', public: true, file_size_limit: 5242880 }) }).catch(() => {});
const hojeFortaleza = new Date(Date.now()-3*3600e3).toISOString().slice(0,10);
const publicadosHoje = await (await rest('fila_flash?status=eq.publicado&publicado_em=gte.'+hojeFortaleza+'T03:00:00Z&select=id')).json();
const vagasHoje = Math.max(0, 20 - (Array.isArray(publicadosHoje)?publicadosHoje.length:0));
console.log('Publicados hoje (Fortaleza):', 20-vagasHoje, '/20');
const fila = vagasHoje ? await (await rest('fila_flash?status=in.(aguardando,processando)&order=criado_em.asc&limit='+vagasHoje)).json() : [];
console.log('Na fila:', fila.length);
for (const item of fila) {
  try {
    if (!item.autorizado || !item.autorizacao) throw new Error('sem autorização registrada — não publica');
    if (!item.credito) throw new Error('crédito obrigatório — não publica');
    await marcar(item.id, { status: 'processando' });
    if (/(youtube\.com|youtu\.be)/i.test(item.link)) {
      execFileSync('yt-dlp', ['--no-playlist', '-f', 'bv*[height<=1280]+ba/b[height<=1280]/b',
        '--merge-output-format', 'mp4', '-o', '/tmp/entrada.%(ext)s', item.link], { stdio: 'pipe', timeout: 240000 });
      const achado = fs.readdirSync('/tmp').find(n => n.startsWith('entrada.'));
      if (!achado) throw new Error('yt-dlp não baixou o vídeo autorizado');
      fs.renameSync('/tmp/' + achado, '/tmp/entrada');
    } else if (/(instagram\.com|tiktok\.com|kwai)/i.test(item.link)) {
      throw new Error('link de plataforma sem download autorizado: envie link do YouTube autorizado ou arquivo direto');
    } else {
      const resp = await fetch(item.link);
      if (!resp.ok) throw new Error('download HTTP ' + resp.status);
      fs.writeFileSync('/tmp/entrada', Buffer.from(await resp.arrayBuffer()));
    }
    const base = slug(item.titulo) + '-' + item.id.slice(0, 8), out = '/tmp/' + base + '.mp4';
    let ok = false;
    for (const crf of [28, 32, 36, 40, 44, 48]) {
      execFileSync('ffmpeg', ['-y', '-i', '/tmp/entrada', '-t', '60',
        '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280',
        '-c:v', 'libx264', '-crf', String(crf), '-preset', 'veryfast',
        '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart', out], { stdio: 'pipe' });
      if (fs.statSync(out).size <= 3e6) { ok = true; break; }
    }
    if (!ok) throw new Error('não coube no tamanho leve mesmo recomprimindo');
    execFileSync('ffmpeg', ['-y', '-i', out, '-frames:v', '1', '-vf', 'scale=360:640', '-q:v', '8', '/tmp/' + base + '.jpg'], { stdio: 'pipe' });
    const mp4 = await subir(base + '.mp4', out, 'video/mp4');
    const capa = await subir(base + '.jpg', '/tmp/' + base + '.jpg', 'image/jpeg');
    await marcar(item.id, { status: 'publicado', mp4_url: mp4, capa_url: capa,
      bytes: fs.statSync(out).size, publicado_em: new Date().toISOString(), motivo: null });
    console.log('publicado:', item.titulo);
  } catch (e) {
    const bruto=String(e.message||e); const motivo=/autoriza/i.test(bruto)?'Sem autorização do dono registrada. Não publica.':/crédito/i.test(bruto)?'Falta o crédito do canal oficial. Não publica.':/yt-dlp|download|HTTP/i.test(bruto)?'Não consegui baixar o vídeo autorizado. Confira o link.':/tamanho leve/i.test(bruto)?'O vídeo não coube no tamanho leve.':bruto.slice(0,300); await marcar(item.id, { status: 'erro', motivo });
    console.log('erro:', item.titulo, '-', e.message);
  }
}
// Limpeza custo zero: >7 dias ou acima de 140 -> apaga arquivo + capa + linha
const pubs = await (await rest('fila_flash?status=eq.publicado&order=publicado_em.desc')).json();
for (const [i, v] of pubs.entries()) {
  const velho = (Date.now() - new Date(v.publicado_em)) / 864e5 > 7;
  if (i >= 20 && (velho || i >= 140)) { // nunca esvazia: mantém os 20 mais novos se nada novo entrar
    for (const u of [v.mp4_url, v.capa_url]) if (u)
      await fetch(URL_ + '/storage/v1/object/flash/' + u.split('/flash/')[1],
        { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
    await rest('fila_flash?id=eq.' + v.id, { method: 'DELETE' });
    console.log('apagado (>7d ou >140):', v.titulo);
  }
}
const vivos = pubs.filter((v, i) => i < 20 || ((Date.now() - new Date(v.publicado_em)) / 864e5 <= 7 && i < 140));
console.log(vivos.length, 'videos no feed,', (vivos.reduce((a, v) => a + (v.bytes || 0), 0) / 1e6).toFixed(1), 'MB de 700MB');
