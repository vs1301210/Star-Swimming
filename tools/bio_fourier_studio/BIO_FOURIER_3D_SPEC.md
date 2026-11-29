# Bio-Fourier 3D — Especificação Completa do Pipeline (Agent-First)

> **Skill instalada permanentemente no portfólio do Antigravity**: `bio-fourier-3d`  
> **Local da Skill**: `C:\Users\victo\.gemini\config\skills\bio-fourier-3d\SKILL.md`  
> **CLI do Agente**: `C:\Users\victo\.gemini\config\skills\bio-fourier-3d\scripts\bio_fourier_cli.py`  
> **Vitrine Visual (Navegador)**: `http://127.0.0.1:8766`

---

## 1. Conceito & Por que o Fluxo *Agent-First* é Superior

Em vez de o usuário ter que configurar chaves de API externas, lidar com timeouts de rede (`WinError 10060`), downloads pesados de modelos WebGPU no navegador (`Failed to fetch`) ou seletores manuais de cenas, **o próprio agente assume integralmente a camada de Visão Computacional + Curadoria + Auditoria + Matemática 3D**:

| Etapa | Quem executa | O que acontece |
| --- | --- | --- |
| **Envio de referências** | **Usuário** | Envia 1 ou mais links (YouTube, Vimeo, MP4, GIF) ou arquivos locais + nome do animal (e skin se houver). |
| **Análise, Isolamento e Fourier 3D** | **Agente (Antigravity)** | Varre o vídeo inteiro sem limite, inspeciona visualmente cada cena, recorta em 24 FPS sequenciais, audita o contorno, reconstrói o lado oculto em 3D e funde todos os ângulos. |
| **Aprovação Visual** | **Usuário + Navegador** | O usuário vê apenas o resultado final vivo no navegador (esqueleto procedural invisível + skin aplicada + epiciclos 3D + equações), no estilo do vídeo de referência (*Argonaut Code* + *Zanzlanz 3D*). |

---

## 2. Arquitetura Técnica e Base Matemática

O objetivo central é gerar **animações 3D orgânicas ultraleves**, rodando a **>= 60 FPS constantes em notebooks sem GPU dedicada** (ex.: Intel Iris Xe), **sem modelos 3D pesados ou malhas de milhares de polígonos**:

1. **Contorno 3D por Epiciclos de Fourier (Zanzlanz estendido para XYZ)**:
   - O contorno fechado do animal é decomposto em harmônicos complexos no plano principal (`epicycles`: $X, Y$) + harmônicos de profundidade real (`epicyclesZ`: $Z$):
   $$X(u) + iY(u) = \sum_{k} A_k e^{i(2\pi k u + \phi_k)}, \qquad Z(u) = \sum_{k} B_k \cos(2\pi k u + \psi_k)$$

2. **Ondas Espaço-Temporais de Movimento 3D (`fourierXYZ`)**:
   - Cada eixo de movimento natural ao longo da espinha ($s \in [0, 1]$) e do ciclo temporal ($t \in [0, 1]$) é representado por uma série 2D de Fourier super compacta:
     - `wingY(s, t)` — batimento vertical das asas / nadadeiras peitorais
     - `spineX(s, t)` — ondulação lateral (cauda e coluna)
     - `depthZ(s, t)` — variação de profundidade volumétrica e arqueamento
     - `heaveY(t)` — oscilação vertical do centro de massa
     - `chordZ(s, t)` — torção / *pitch* hidrodinâmico de borda de ataque

3. **Esqueleto Procedural Invisível 3D (Argonaut Code em 3 eixos)**:
   - Cadeia cinemática de $S$ nós ($8 \le S \le 14$) com restrição de distância fixa (`len`), limites angulares 3D (`maxYawRad`, `maxPitchRad`), raio corporal (`radius`), espessura vertical (`thickness`) e envergadura (`wingSpan`).
   - A **skin 2D/atlas do jogo** (`fish_skin.png`, `garden_skin.png`, etc.) é projetada proceduralmente sobre essas coordenadas 3D sem precisar renderizar modelos `.glb`/`.obj`.

---

## 3. Catálogo Completo de Funções do Pipeline (7 Estágios)

### Estágio 1 — `scan` (Varredura Completa Ilimitada)
- **Função**: `bio_fourier_cli.py scan <url_ou_arquivo> --out <dir>`
- **O que faz**:
  - Usa `yt-dlp` (com fallback multi-cliente `android`/`ios`/`tv_embedded`/`web`) + `ffmpeg` sem qualquer limite artificial de duração (`max_duration = 0` varre do segundo `0` até o fim do vídeo).
  - Ignora automaticamente telas pretas de fade/abertura.
  - Gera **folhas de contato em PNG** (`sheet_01.png`, `sheet_02.png`, …) com 16 miniaturas por folha e timestamp exato `[MM:SS]` + `manifest.json`.
- **O que se espera**: Cobertura de 100% da duração do vídeo para o agente enxergar todas as cenas sem baixar o vídeo inteiro manualmente.

### Estágio 2 — Curadoria Multimodal de Cenas (Visão Nativa do Agente)
- **Função**: Inspeção visual direta das folhas de contato pelo agente (`read_file`).
- **O que faz**:
  - Seleciona de **2 a 5 melhores cenas contínuas** (sem cortes no meio).
  - Rejeita automaticamente cenas com: múltiplos animais sobrepostos, mergulhadores cruzando a silhueta, desfoque de câmera, texto/vinhetas ou água turva sem sujeito claro.
  - Classifica cada cena escolhida com:
    - Intervalo exato (`start_sec`, `duration_sec` cobrindo 1–2 ciclos completos de nado);
    - **Ângulo de câmera 3D**: `top_xz` (de cima), `side_xy` (lateral), `front_yz` (frontal) ou `oblique_3d` (3/4);
    - **ROI normalizado** (`x0,y0,x1,y1`) travando apenas no animal principal;
    - **Lado oculto pela câmera** (`none`, `left`, `right`, `dorsal`, `ventral`, `rear`);
    - **Simetria temporal biológica**: `in_phase` (batimento simétrico: arraia-manta, tartaruga), `anti_phase` (nado senoidal alternado: peixe, tubarão, enguia) ou `radial` (água-viva).
- **O que se espera**: Zero lixo visual entrando na matemática e cobertura complementar dos 3 eixos (X, Y e Z).

### Estágio 3 — `extract` (Extração Sequencial Real a 24 FPS + SegNext HQSeg-44K + Auditoria de Contorno)
- **Função**: `bio_fourier_cli.py extract <source> --start <s> --duration <s> --fps 24 --backend segnext --roi <box> --pos-clicks "x,y" --neg-clicks "x,y" --segnext-stride 4 --creature <tipo> --out <dir>`
- **O que faz**:
  - Extrai **frames sequenciais contíguos reais a 24 FPS** (ex.: 3,5 s = 84 frames consecutivos — nunca frames aleatórios espaçados).
  - Aplica recorte no ROI definido pelo agente, eliminando mergulhadores ou animais secundários fora da região.
  - **Motor Neural Enxuto (`--backend segnext`, padrão)**: roda o modelo **[uncbiag/SegNext](https://github.com/uncbiag/SegNext)** (`vitb_sa2_cocolvis_hq44k`, treinado no HQSeg-44K) em um ambiente isolado Python 3.10 (`.venv_segnext`, somente PyTorch CPU + `segnext_worker.py`, sem `mmcv`/`opencv`/`cython`/`GUI`). No Frame 0 aplica `ROI + cliques (+/-)` com refinamento duplo e nos frames seguintes propaga a máscara densa (`prev_mask`) + âncoras automáticas para manter contornos cirúrgicos mesmo em nadadeiras finas, reflexos solares ou águas-vivas translúcidas (`--backend classic` permanece disponível como fallback instantâneo).
  - Gera obrigatoriamente a imagem **`audit_contour.png`** com 16 frames sequenciais mostrando o contorno ciano sobreposto ao vídeo original.
- **Portão de Qualidade Obrigatório**: O agente **abre `audit_contour.png` visualmente** antes de aceitar a cena. Se houver qualquer vazamento de água ou perda do animal, refina `--pos-clicks`, `--neg-clicks`, `--roi` ou `--segnext-threshold` e repete até o contorno ficar limpo.

### Estágio 4 — `commit` (Profundidade 3D + Reconstrução do Lado Oculto por IA)
- **Função**: `bio_fourier_cli.py commit <clip_data.json> --rig <nome> --view-angle <angulo> --hidden-side <lado> --symmetry-phase <fase> --append`
- **O que faz**:
  - Calcula `epicyclesZ` (contorno 3D em profundidade) e `depthZ(s, t)` (onda volumétrica no eixo Z).
  - **Reconstrução do Lado Oculto**: quando a câmera só enxerga um lado (ex.: vista lateral direita de uma manta), o pipeline sintetiza o lado esquerdo oculto por espelhamento sagital sobre o plano da espinha, aplicando o deslocamento temporal correto:
    - `in_phase`: $\Delta\phi = 0$ (as duas asas sobem e descem juntas);
    - `anti_phase`: $\Delta\phi = \pi$ (um lado flexiona enquanto o oposto distende);
    - `radial`: simetria rotacional em $360^\circ$.
  - Marca o rig com `hiddenSideReconstructed: true` para validação visual (destaque em violeta no visualizador).

### Estágio 5 — `merge` (Fusão Multi-Ângulo e Multi-Vídeo com Alinhamento de Fase)
- **Função**: `bio_fourier_cli.py merge <rig_destino> <rig_v1> <rig_v2> ...` (ou `--append` direto no `commit`)
- **O que faz**:
  - Alinha automaticamente a fase temporal dos ciclos de nado de diferentes cenas e vídeos (mesmo gravados em velocidades ou momentos diferentes).
  - Pondera cada observação pela **observabilidade geométrica do ângulo da câmera**:
    - `top_xz` tem peso máximo em contorno planiforme (`epicycles`), largura da espinha e `spineX`;
    - `side_xy` tem peso máximo em amplitude vertical (`wingY`) e `heaveY`;
    - `front_yz` e `oblique_3d` refinam o arqueamento 3D e `depthZ`.
- **O que se espera**: Um único rig 3D coeso construído a partir de vários vídeos e ângulos diferentes.

### Estágio 5.5 — `anatomy` (Checagem e Reordenação Anatômica Automática)
- **Função**: `bio_fourier_cli.py anatomy <rig>` (também executada automaticamente ao final de todo `commit` e `merge`)
- **O que faz**:
  - **Ordem Cabeça → Cauda (`P0..P_{S-1}`)**: verifica se o centro de envergadura está na metade anterior (`s <= 0,48`) e reordena automaticamente a cadeia caso o vídeo tenha invertido frente e cauda.
  - **Proporções e Rigidez Segmentar (`stiffness`)**: aplica ajuste anatômico leve preservando a assinatura real do vídeo (na manta: boca/lobos cefálicos em `P0`, pico delta das asas em `P2–P3`, disco cartilaginoso central semi-rígido para não dobrar como cobra e cauda chicote fluida em `P7–P9`).
  - **Alinhamento do Contorno Fourier 3D**: rotaciona a fase complexa de `epicycles` e `epicyclesZ` para o eixo canônico (`+Y` nariz para frente, `±X` asas simétricas), removendo inclinação diagonal da câmera.
  - **Física dos Movimentos**: atenua ruído temporal de alta frequência (`|kt| >= 4`) e calibra a energia de `wingY`, `spineX` e `depthZ` na faixa fisiológica da espécie mantendo as fases reais do vídeo.
- **O que se espera**: Rig com anatomia coerente (`anatomyAudit.status = "PASS"`), esqueleto e física naturais de qualquer ângulo 360°.

### Estágio 6 — `export` (Exportação Ultraleve para o Jogo)
- **Função**: `bio_fourier_cli.py export <rig> --slot <slot>`
- **O que faz**:
  - Remove frames de preview e dados intermediários de treino.
  - Grava `assets/bio_rigs/active_<slot>.json` pronto para o motor WebGL2 do *Star Swimming*.
- **O que se espera**: Arquivo final de **~2 KB a 5 KB**, ~100 pontos procedurais por animal e custo de CPU/GPU irrelevante (mantendo **>= 60 FPS** sem GPU dedicada).

### Estágio 7 — Apresentação Visual no Navegador (Modo Vitrine)
- **O que o usuário vê**: Uma vitrine visual limpa no navegador (`http://127.0.0.1:8766`) focada exclusivamente no animal vivo e na matemática — inspirada diretamente no visualizador de referência (*Argonaut Code*):
  - Animal 3D nadando continuamente em órbita livre 360°;
  - Alternadores instantâneos: **Skin Aplicada**, **Esqueleto Invisível (nós + raios)**, **Contorno 3D**, **Destaque do Lado Oculto IA** e **Epiciclos Fourier 3D**;
  - Seletor de criaturas prontas (ex.: Arraia-Manta, Peixe-Voador, Água-Viva);
  - Painel de equações em tempo real (opcional/recolhível).

---

## 4. Contrato de Saída (`active_<slot>.json`)

```json
{
  "name": "manta_ray",
  "displayName": "Arraia-Manta",
  "creatureType": "manta_ray",
  "symmetry": "bilateral",
  "symmetryPhase": "in_phase",
  "cycleSpeedHz": 0.42,
  "skinUrl": "/skins/garden_skin.png",
  "skinUvRect": [0.5, 0.75, 1.0, 1.0],
  "epicycles": [{ "k": 1, "amp": 0.62, "phase": 0.0 }],
  "epicyclesZ": [{ "k": 1, "amp": 0.14, "phase": 1.57 }],
  "hiddenSideReconstructed": true,
  "spine": {
    "nodes": [
      { "s": 0.0, "len": 0.0, "radius": 0.24, "thickness": 0.15, "wingSpan": 0.92 }
    ],
    "maxYawRad": 0.36,
    "maxPitchRad": 0.28,
    "lateralWaveAmp": 0.06,
    "lateralWaveFreq": 1.4
  },
  "fourierXYZ": {
    "wingY":  { "dc": 0.0, "terms": [] },
    "spineX": { "dc": 0.0, "terms": [] },
    "depthZ": { "dc": 0.0, "terms": [] },
    "heaveY": { "dc": 0.0, "terms": [] },
    "chordZ": { "dc": 0.0, "terms": [] }
  },
  "stats": {
    "vertexBudget": 110,
    "harmonicsCount": 28,
    "framesAnalyzed": 192,
    "shotsFused": 3,
    "anglesCovered": ["oblique_3d", "side_xy", "top_xz"]
  }
}
```

---

## 5. Critérios de Aceitação (O que se espera em cada entrega)

1. **Fidelidade Biológica**: Movimento fluido e natural em 3D sem tremores artificiais ou perda de batimento (garantido pela captura sequencial a 24 FPS).
2. **Isolamento Limpo**: 100% das cenas usadas foram auditadas visualmente pelo agente (`audit_contour.png`) sem água/mergulhadores contaminando o Fourier.
3. **Completude 360°**: O animal funciona visto de cima, de lado, de frente e em 3/4, incluindo o lado oculto reconstruído simetricamente pela IA.
4. **Leveza Real (60 FPS GPU-less)**: Rig exportado <= 5 KB, <= 120 vértices procedurais, sem texturas gigantes ou malhas 3D pesadas.
5. **Entrega Visual Direta**: O usuário recebe o link do visualizador pronto no navegador com a skin aplicada sobre o esqueleto procedural para aprovar e, se aprovado, plugar no *Star Swimming*.

---

## 6. Como Usar no Dia a Dia

Basta enviar uma mensagem simples com os links (ou arquivos de vídeo):

- *"Cria o rig 3D da Arraia-Manta usando esses 2 vídeos: `<link1>` e `<link2>`"*
- *"Refina a ondulação lateral do Peixe-Voador com esse vídeo visto de cima: `<link3>`"*
- *"Mostra no navegador o visual final da Água-Viva com a skin aplicada e o esqueleto ligado."*
