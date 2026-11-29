# Guia Técnico e de Continuidade (Como Rodar, Entender e Evoluir o Jogo)

Este guia contém **tudo o que qualquer pessoa precisa** para rodar o **Star Swimming** em outro computador, executar medições de desempenho, regenerar skins, adicionar novos animais reais com Bio-Fourier 3D e continuar construindo as próximas versões (`v8.0+`).

---

## 1. Requisitos Mínimos para Jogar

- **Sistema Operacional:** Windows, macOS ou Linux.
- **Python:** Python 3.8 ou superior (usado apenas para servir os arquivos localmente com `server.py`).
- **Navegador:** Google Chrome, Microsoft Edge, Brave ou Firefox atualizado com **WebGL 2.0** ativo.
- **Hardware:** Qualquer notebook ou PC moderno — **não precisa de placa de vídeo dedicada** (testado em Intel Iris Xe integrada mantendo ~60 FPS e apenas `~1,56 ms` de CPU por quadro).

---

## 2. Como Executar o Jogo e a Apresentação de Versões

### Passo 1 — Clonar ou baixar o repositório
```bash
git clone https://github.com/vs1301210/Star-Swimming.git
cd Star-Swimming
```

### Passo 2 — Iniciar o servidor local
- **No Windows:** clique duas vezes em `play.bat`, **ou** rode no terminal:
  ```bash
  python server.py
  ```
- **No macOS / Linux:**
  ```bash
  python3 server.py
  ```

### Passo 3 — Abrir no navegador
- **Apresentação completa (22 versões reais, inicia na `v7.1`):**
  `http://127.0.0.1:8765/`
- **Abrir uma versão específica diretamente (ex.: `v1.0` ou `v4.2`):**
  `http://127.0.0.1:8765/?version=v1.0`
  `http://127.0.0.1:8765/?version=v4.2`
- **Abrir direto em Split-Screen comparando quaisquer duas builds reais:**
  `http://127.0.0.1:8765/?split=v1.0,v7.1`
  `http://127.0.0.1:8765/?split=v7.0,v7.1`
- **Rodar o Benchmark Automático de Desempenho (`v7.1`):**
  `http://127.0.0.1:8765/?bench=1`
  *(O jogo executa automaticamente uma fase na superfície, mergulha sozinho no Jardim Abissal e imprime um JSON completo com FPS médio, percentis `p50/p95/p99`, tempo de CPU por quadro, uso de memória e contagem exata de triângulos.)*

---

## 3. Como Rodar o Estúdio & Comparador Bio-Fourier 3D

Para ver os seres 3D isolados ou comparar visualmente o modelo antigo vs. o novo Bio-Fourier 3D lado a lado:

```bash
python tools/bio_fourier_studio/studio_server.py
```

Depois abra:
- **Visualizador limpo 3D:** `http://127.0.0.1:8766/`
- **Comparador Lado a Lado (Antigo vs. Bio-Fourier 3D):** `http://127.0.0.1:8766/compare.html`

---

## 4. Como Regenerar Skins e Rigs (Opcional — Para Desenvolvimento)

Se quiser editar cores, detalhes anatômicos ou criar novas skins:

```bash
# Dependências leves do Python para gerar PNGs e JSONs
pip install pillow numpy

# Regenerar skin e rig do Peixe-Voador
python tools/generate_fish_skin.py

# Regenerar atlas de kelps, corais e cardumes
python tools/generate_garden_skin.py

# Regenerar skins 512x512 (Manta dupla-face, Água-Viva Lunar e Peixe)
python tools/bio_fourier_studio/generate_bio_models_and_skins.py
```

---

## 5. Como Configurar o SegNext (Opcional — Apenas para Extrair Novos Animais de Vídeos Reais)

> **Nota:** Você **não precisa** do SegNext para jogar nem para rodar o estúdio — os rigs finais (`active_manta_ray.json`, `active_jellyfish.json`) já estão prontos dentro de `assets/bio_rigs/` com menos de 9 KB cada!
> Instale o SegNext apenas se quiser extrair novos animais de vídeos do YouTube/MP4 (como **baleias galácticas**, golfinhos ou tartarugas).

Como os pesos neurais (`vitb_sa2_cocolvis_hq44k_epoch_0.pth`, ~350 MB) ultrapassam o limite de 100 MB do GitHub, eles ficam fora do Git (`.gitignore`). Para recriar o ambiente leve em CPU:

1. Instale **Python 3.10** (Windows 64-bit) e crie um ambiente isolado:
   ```bash
   py -3.10 -m venv .venv_segnext
   .venv_segnext\Scripts\pip install torch==2.2.2 torchvision==0.17.2 --index-url https://download.pytorch.org/whl/cpu
   .venv_segnext\Scripts\pip install pillow numpy scipy timm albumentations yt-dlp
   ```
2. Baixe os pesos oficiais **HQSeg-44K ViT-B** do repositório [`uncbiag/SegNext`](https://github.com/uncbiag/SegNext):
   - Link direto dos pesos: `https://drive.google.com/uc?id=1qkXIvxnlY3Z4xLYGWJcoAHBUNyDmvwPS`
   - Salve em `models/segnext/vitb_sa2_cocolvis_hq44k_epoch_0.pth`.

---

## 6. Como Dar Continuidade e Criar a Versão `v8.0` (Passo a Passo)

Para manter a mesma organização histórica e permitir comparar novas criações no Split-Screen:

1. **Crie a nova pasta da versão:** copie `versions/v7/v7.1/` para `versions/v8/v8.0/` (e trabalhe dentro dela).
2. **Edite os arquivos da nova versão:**
   - `versions/v8/v8.0/js/shaders.js` — novos efeitos de céu, água, bioluminescência ou animação de criaturas na GPU.
   - `versions/v8/v8.0/js/fish_rig.js` — novas malhas leves (ex.: baleia galáctica, barco + barqueiro solitário!).
   - `versions/v8/v8.0/js/fish.js` — novas mecânicas de movimento, câmera ou interação.
   - `versions/v8/v8.0/js/engine.js` — carregamento de novos rigs/skins e novos passes de renderização.
3. **Registre na linha do tempo (`js/versions.js`):**
   - Adicione a nova era em `MAJOR_ERAS` (`{ major: "v8", label: "v8", eraTitle: "...", dateSpan: "..." }`).
   - Adicione o objeto da nova build em `GAME_VERSIONS` apontando `path: "versions/v8/v8.0/index.html"`.
   - Automaticamente ela já aparece no Seletor de Versões, vira a versão padrão ao abrir o jogo e funciona no **Split-Screen** contra qualquer versão desde a `v1.0`!

---

## 7. Ideias Futuras (Diretamente do Sonho Original do Autor)

O sonho que deu origem ao **Star Swimming** ainda tem capítulos lindos esperando para ganhar vida nas próximas eras (`v8+`):

- **Baleias Forjadas em Galáxias:** grandes baleias jubarte/azuis extraídas via **Bio-Fourier 3D + SegNext**, com pele escura refletindo nebulosas e constelações, emergindo lentamente da escuridão abissal e saltando em câmera lenta com splashes 3D monumentais.
- **O Barqueiro Solitário:** um pequeno barco de madeira silencioso deslizando pelo espelho noturno com uma lanterna quente refletida nas ondas — servindo como ponto de encontro contemplativo no oceano infinito.
- **Modo "Espelho Eterno":** combinar o preset de céu **`Espelho Estrelado (v1)`** já salvo com ondas ultra-calmas e som minimalista onde só se ouve o silêncio da noite e splashes ocasionais.
- **Peixe-Voador Bio-Fourier 3D:** já existem skin `512×512` (`assets/skins/flying_fish_bio_skin.png`) e modelo experimental prontos no comparador (`compare.html`), aguardando integração opcional futura quando o autor desejar.
