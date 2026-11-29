# Referências, Links, Vídeos e Citações do Projeto

Este documento reúne **todos os links, repositórios, vídeos, shaders, bibliotecas e referências visuais** utilizados desde a inspiração inicial até a versão atual (`v7.1`) do **Star Swimming — Mar de Estrelas**.

---

## 1. Inspirações Originais & Fundamentos Matemáticos

| Referência | Link | Como foi usada no projeto |
| :--- | :--- | :--- |
| **MilkDrop 3 (3.37)** | https://milkdrop3.com/ | Faísca inicial do projeto! Analisamos presets reais de água, nuvens e tinta óleo (fluid feedback) do MilkDrop para entender como ondas matemáticas e realimentação de textura criam um oceano-espelho líquido e leve. |
| **Jogo inteiro feito com Seno / Séries de Fourier (Zanzlanz)** | https://www.youtube.com/watch?v=Qr3VsZYQy4s&t=925s (link curto: https://youtu.be/Qr3VsZYQy4s?si=vZuWvVH1oqTqgyWM) | Inspiração direta aos `3:33` para codificar formas de água (splashes) e depois movimentos inteiros de seres marinhos em **somas leves de senos e cossenos (Séries de Fourier)** — evitando malhas 3D pesadas e mantendo 60 FPS sem GPU dedicada. |
| **Abyssal Garden (Noniv)** | https://github.com/Noniv/abyssal-garden | Referência estética e conceitual para o nascimento do mundo submerso na era `v3`: kelps ondulando, corais, cardumes, águas-vivas, arraias e sensação contemplativa de jardim abissal. |
| **Lost Memories 2.0** *(projeto anterior do autor com alunos do ensino médio)* | Projeto local (`assets_tocha_castelo`) | Onde o autor testou pela primeira vez efeitos baseados em equações no visual de um *boss* e em tochas bioluminescentes — ponte direta que deu confiança para transformar o sonho do *Star Swimming* em jogo real. |

---

## 2. Shaders & Referências Técnicas de Renderização (Água, Luz e Câmera)

| Referência | Link | Papel no desenvolvimento |
| :--- | :--- | :--- |
| **Shadertoy — `3cjcWD` (diatribes / MilkDrop2077)** | https://www.shadertoy.com/view/3cjcWD | Referência de warp/fluido estudada dentro dos presets de água e óleo do MilkDrop 3.37 durante a criação da `v1.0`. |
| **Shadertoy — `WsKSDt`** | https://www.shadertoy.com/view/WsKSDt | Referência de realimentação temporal (*sample previous frame*) estudada nos presets do MilkDrop 3.37 para o rastro fluido de tinta óleo sobre a água. |
| **Estudo de Câmera & Movimento WASD** | https://www.youtube.com/watch?v=gc0nv7NuHEw | Referência trazida pelo autor na era `v4` para deixar a câmera mais expressiva e responsiva ao controlar o peixe com `W/A/S/D`. |
| **Estudo de Iluminação & Sombras Matemáticas Sem GPU Pesada** | https://www.youtube.com/watch?v=oEKgkFA-aX0 <br>Busca relacionada: https://www.youtube.com/results?search_query=how+to+code+light+and+shadows+with+math+without+gpu | Referência conceitual para simular luz volumétrica, refração e reflexos bioluminescentes no fundo marinho de forma ultra-leve para laptops sem placa dedicada. |
| **Inspiração em Animação Procedural / Esqueleto Leve** | https://www.youtube.com/watch?v=qlfh_rv6khY&t=1s | Referência trazida pelo autor ao idealizar a ferramenta **Bio-Fourier 3D** (combinando Fourier 3D com ossatura procedural invisível estilo Argonaut). |

---

## 3. Visão Computacional & Vídeos Reais da Natureza (Pipeline Bio-Fourier 3D)

| Referência | Link | Como foi usada no projeto |
| :--- | :--- | :--- |
| **SegNext — Segmentação Interativa HQSeg-44K (`uncbiag/SegNext`)** | https://github.com/uncbiag/SegNext | Rede neural de segmentação de alta precisão integrada ao nosso pipeline Bio-Fourier 3D para separar perfeitamente o animal real da água/fundo em cada frame dos vídeos da natureza (eliminando o ruído da água que atrapalhava a extração clássica). |
| **Pesos pré-treinados `vitb_sa2_cocolvis_hq44k_epoch_0.pth`** | https://drive.google.com/uc?id=1qkXIvxnlY3Z4xLYGWJcoAHBUNyDmvwPS | Checkpoint oficial do SegNext (ViT-B HQSeg-44K) baixado localmente para isolar silhuetas de alta fidelidade rodando em CPU. |
| **PyTorch CPU Wheels** | https://download.pytorch.org/whl/cpu | Distribuição oficial do PyTorch usada no ambiente isolado Python 3.10 (`.venv_segnext`) para rodar o SegNext em máquinas sem GPU dedicada NVIDIA. |
| **Vídeo Real de Arraia-Manta (Hanifaru Bay — Teste Principal)** | https://www.youtube.com/watch?v=XQs3AdFoKC0 | Vídeo real da natureza analisado frame a frame (24 FPS sequenciais + 3 ângulos fundidos via SegNext) que gerou as equações 3D oficiais da Arraia-Manta (`active_manta_ray.json`). |
| **Vídeo Complementar de Locomoção Marinha (Calibração `yt-dlp`)** | https://www.youtube.com/watch?v=tn0iHLOPgSo | Vídeo usado durante os testes de captura de múltiplos ângulos e validação da ferramenta Bio-Fourier 3D. |
| **Python 3.10 (Download Oficial)** | https://www.python.org/ftp/python/3.10.11/python-3.10.11-amd64.exe | Referência para quem desejar montar o ambiente isolado opcional do SegNext no Windows. |

---

## 4. Design System, Interface & Ícones

| Referência | Link | Papel no projeto |
| :--- | :--- | :--- |
| **Material Design 3 (Google)** | https://m3.material.io/ | Base principal de toda a interface do jogo, do painel *Atmosfera MilkDrop*, do Seletor de Versões, do Split-Screen e do Bio-Fourier Studio (paleta tonal escura, contraste acessível, formas arredondadas e transições suaves). |
| **Google Material Design Icons (Apache-2.0)** | https://github.com/google/material-design-icons | Fonte oficial de todos os ícones SVG (`round`) em `assets/icons/` (som, tela cheia, ajustes, histórico, comparação Split, setas e alça de arraste) — zero emojis soltos na interface. |
| **no-slop-ui (LeoStehlik)** | https://github.com/LeoStehlik/no-slop-ui | Filtro secundário de qualidade visual usado para evitar excessos genéricos de UI (sem cartões aninhados desnecessários, sem textos de marketing artificiais e sem poluição visual sobre a arte do jogo). |

---

## 5. Tecnologias & Padrões Utilizados

- **WebGL 2.0 + GLSL ES 3.00**: renderização em tempo real direto no navegador sem instalação.
- **Web Audio API (`js/audio.js`)**: síntese sonora procedural em tempo real (ambiente cósmico, submersão e sons de splash proporcionais à altura da queda).
- **Python 3 + Pillow (`PIL`) + NumPy**: scripts geradores de skins (`generate_fish_skin.py`, `generate_garden_skin.py`, `generate_bio_models_and_skins.py`), codificador de splashes (`fourier_splash_encoder.py`), reconstrutor histórico (`reconstruct_history.py`) e servidores locais (`server.py`, `studio_server.py`).
- **Google Antigravity + Gemini**: ambiente colaborativo usado do primeiro protótipo (`v1.0`) até a linha do tempo completa (`v7.1`).
