# Robô FLASH PODER PLAY — 20/dia, custo zero

1. Criar repositório **público** no GitHub e subir esta pasta (workflow em `.github/workflows/flash-robo.yml`).
2. Rodar `supabase.sql` 1x no SQL Editor do Supabase e criar bucket público **flash** no Storage.
3. GitHub → Settings → Secrets: `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` (nunca no código).
4. Actions → flash-robo → **Run workflow** (rodar agora); depois roda sozinho de hora em hora.

Regras: só material próprio/autorizado, link direto de arquivo de vídeo.
MP4 30–50s, 720×1280, máx 5MB, faststart, capa leve. Apaga >7 dias e acima de 140.
Erro vira status `erro` + motivo no painel; 1 erro não para os outros.
