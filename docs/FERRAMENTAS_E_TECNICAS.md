# Ferramentas Criadas e Técnicas Explicadas Sem Complicação

Um dos grandes diferenciais do **Star Swimming** é que ele entrega um oceano noturno vivo, reflexivo, com splashes 3D, iluminação bioluminescente e animais realistas — **rodando em notebooks comuns sem placa de vídeo dedicada (GPU-less) a 60 FPS**.

Aqui está, em linguagem simples e direta, como cada técnica funciona e o que faz cada ferramenta que construímos ao longo do projeto.

---

## 1. Como o Jogo Consegue Ser Bonito e Tão Leve ao Mesmo Tempo?

Em jogos tradicionais, cada gota d'água, cada pedra e cada animal precisa de milhares de polígonos 3D e dezenas de megabytes de animações gravadas. No **Star Swimming**, seguimos o caminho da **matemática viva**:

1. **Água e Ondas (Equação PDE 2D — Inspirada no MilkDrop)**
   - Imagine uma pequena grade invisível de `256 × 256` pontos que acompanha o peixe.
   - A cada fração de segundo, uma fórmula física clássica de onda calcula quanto cada ponto sobe ou desce com base nos pontos vizinhos. Quando o peixe cai na água, ele empurra o centro dessa grade e as ondas se espalham de verdade!
   - Nas versões mais recentes (`v4.4+`), usamos uma "esponja circular" suave para que essa área se funda invisivelmente com o resto do oceano infinito — sem deixar nenhuma linha quadrada visível.

2. **Tinta Óleo Fluida (*MilkDrop Feedback*)**
   - Em vez de desenhar fumaça ou tinta do zero todo quadro, pegamos a imagem do quadro anterior, "empurramos" as cores seguindo a direção das ondas e deixamos elas desbotarem bem devagar. É exatamente o truque mágico do MilkDrop!

3. **Splashes 3D de Fourier (`fourier_splash_encoder.py` → `assets/fourier_splashes.json`)**
   - Inspirados no vídeo do desenvolvedor **Zanzlanz**, descobrimos que qualquer formato orgânico — até uma coroa de respingo d'água! — pode ser descrito somando algumas ondas de seno e cosseno (chamadas de **Séries de Fourier**).
   - Na `v4.0`, usamos isso no plano 2D (o que parecia um "PNG plano"). Na `v4.1`, giramos e modulamos essas mesmas equações em 3D cilíndrico (altura + raio + ângulo) com redemoinho do MilkDrop. Resultado: um splash 3D inteiro guardado em poucos kilobytes de números!

4. **Fundo do Mar Profundo sem Polígonos (`-26 m` + Oásis Arenosos)**
   - Em vez de carregar um terreno 3D gigantesco na memória, o shader pergunta matematicamente: *"Para onde a câmera está olhando? Onde esse raio bate no relevo de areia?"*
   - A partir da `v4.7`, o shader também grava a distância exata da areia no **Z-buffer** (`gl_FragDepth`), garantindo que morros de areia escondam corretamente os corais e algas atrás deles, sem nada flutuando.

5. **Skins Pintadas por Código (`generate_fish_skin.py`, `generate_garden_skin.py`)**
   - Como o objetivo era criar tudo com ferramentas leves e reproduzíveis, criamos scripts em Python que pintam pixel por pixel (com gradientes suaves, escamas, barbatanas, corais e transparências) todas as texturas PNG do jogo:
     - `assets/fish_skin.png` + `assets/fish_rig.json`: corpo e 12 partes articuladas do peixe-voador.
     - `assets/garden_skin.png`: atlas único contendo kelps, corais, cardumes e criaturas v1.
     - `assets/skins/manta_bio_skin.png`: textura contínua `512×512` dividida em duas metades perfeitas — **dorso azul-índigo** na parte superior e **ventre prateado com 5 fendas branquiais + boca filtradora** na parte inferior!
     - `assets/skins/moon_jelly_bio_skin.png`: sino translúcido bioluminescente + 4 gônadas em trevo e tentáculos da Água-Viva Lunar.

---

## 2. O Pipeline Bio-Fourier 3D + SegNext (Animação Extraída da Natureza)

Na fase `v6`, precisávamos que as **Arraias-Manta** e **Águas-Vivas** se movessem como animais reais filmados no oceano — sem usar arquivos pesados de animação 3D. Criamos então um pipeline completo (hoje também salvo como *skill* permanente `bio-fourier-3d`):

1. **Leitura de Vídeos Reais (24 FPS sequenciais)**: pegamos trechos reais da natureza (por exemplo, arraias-manta nadando em Hanifaru Bay) em 24 quadros sequenciais por segundo.
2. **Isolamento Cirúrgico com SegNext (`HQSeg-44K`)**: no início, métodos tradicionais confundiam partes brilhantes da água com o animal. Integrando a rede neural **SegNext** (`uncbiag/SegNext`), conseguimos recortar apenas o contorno exato do animal em cada frame, mesmo com outros peixes ou cortes de câmera.
3. **Auditoria Anatômica Automática**: o sistema verifica automaticamente se a cabeça está na frente, se as asas estão simétricas e se a cauda segue o eixo certo — evitando inversões ou "dobras" artificiais.
4. **Compactação em Equações 3D (~6 a 9 KB!)**: o movimento inteiro é transformado em poucos harmônicos de Fourier 3D (`assets/bio_rigs/active_manta_ray.json` e `active_jellyfish.json`). Na `v7.1`, aplicamos um filtro espacial suave (`|ks| <= 1`) sobre uma **malha hidrodinâmica de 13 colunas**, eliminando o "zig-zag" da `v7.0` e devolvendo a onda fluida das asas!
5. **IA de Manobras na GPU (Zero Custo de CPU)**: cada animal tem um relógio determinístico dentro do shader que alterna entre nado calmo (*idle*) e manobras complexas (como o **Loop de Hanifaru** e a **Curva em S 3D**) garantindo matematicamente **0 manobras seguidas sem descanso** e **no máximo 3 ciclos de idle seguidos**.

---

## 3. Lista Completa das Ferramentas Criadas no Repositório

| Ferramenta / Script | Onde está | Para que serve |
| :--- | :--- | :--- |
| **Servidor do Jogo** | `server.py` e `play.bat` | Sobe o servidor HTTP local na porta `8765` com suporte a arquivos estáticos e zero cache quebrado. |
| **Gerador de Skin do Peixe** | `tools/generate_fish_skin.py` | Gera `assets/fish_skin.png` e o esqueleto articulado `assets/fish_rig.json`. |
| **Gerador de Skin do Jardim** | `tools/generate_garden_skin.py` | Gera o atlas `assets/garden_skin.png` (kelps, corais, cardumes e criaturas v1). |
| **Codificador de Splashes Fourier** | `tools/fourier_splash_encoder.py` | Converte formas de respingo em coeficientes de seno/cosseno (`assets/fourier_splashes.json`). |
| **Estúdio & Comparador Bio-Fourier 3D** | `tools/bio_fourier_studio/studio_server.py` <br>`ui/index.html` e `ui/compare.html` | Servidor local na porta `8766` para inspecionar os modelos 3D isolados (`index.html`) e comparar lado a lado a versão antiga vs. a nova (`compare.html`). |
| **Gerador de Modelos & Skins 512×512** | `tools/bio_fourier_studio/generate_bio_models_and_skins.py` | Produz as skins contínuas `512×512` (Manta dupla-face, Água-Viva Lunar e Peixe-Voador) e os rigs auditados em JSON. |
| **Reconstrutor de Histórico** | `tools/reconstruct_history.py` | Reproduz automaticamente todas as 22 versões históricas reais (com suas skins originais de cada época) na pasta `versions/v1/` até `versions/v7/`. |
| **Apresentação & Split-Screen Real** | `index.html`, `js/versions.js`, `js/history_host.js`, `js/history_bridge.js` | Interface Material Design 3 que permite navegar por todas as 22 builds reais e pilotar duas eras diferentes lado a lado com divisória arrastável e teclado sincronizado. |
