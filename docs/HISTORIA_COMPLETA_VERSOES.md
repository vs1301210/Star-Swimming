# História Completa das 22 Versões (`v1.0` → `v7.1`)

Este é o diário completo de bordo do desenvolvimento do **Star Swimming — Mar de Estrelas**. Cada versão abaixo existe de verdade na pasta [`versions/`](../versions/) exatamente com o código, as texturas e até os bugs reais daquele momento — para que você possa abrir, jogar e comparar a evolução real passo a passo.

---

## Era `v1` — O Nascimento do Espelho Líquido *(24 de Novembro de 2026)*
Pasta: [`versions/v1/`](../versions/v1/)

### `v1.0` — Protótipo MilkDrop: Mar de Estrelas *(24/11/2026 · 20:00)*
- **O que motivou:** A primeira tentativa de transformar o sonho antigo em tela viva usando os conceitos de água, nuvem e tinta óleo do **MilkDrop 3.37**.
- **O que existia:** Um oceano noturno que refletia o céu estrelado e galáxias como um espelho líquido, e um peixe-voador deslizando e saltando **somente sobre a superfície**.
- **O que ainda NÃO existia:** Ainda não havia parte *underwater* (fundo do mar), nem criaturas marinhas, nem skins pintadas, nem buraco negro.
- **Curiosidade histórica:** Foi a primeira vez em que a cena imaginada por anos apareceu viva na tela!

---

## Era `v2` — Mergulho de Impulso, Buraco Negro & Câmera Aérea *(24 de Novembro de 2026)*
Pasta: [`versions/v2/`](../versions/v2/)

### `v2.0` — Mergulho Raso com `S` & Horizonte Sutil *(24/11/2026 · 20:14)*
- **Pedido:** Permitir que o peixe mergulhasse um pouco ao segurar `S` para ganhar impulso nos saltos, e tornar a divisão entre céu e mar quase imperceptível — como se fossem uma coisa só.
- **Mudança:** Adição da carga de mergulho (`diveCharge`) e suavização do horizonte entre o céu refletido e a água.

### `v2.1` — Buraco Negro, Galáxias Girando & Splash Inicial *(24/11/2026 · 20:19)*
- **Pedido:** Remover o clarão artificial ao bater na água, criar um splash dependente da altura e deixar o céu mais dinâmico (como um buraco negro e galáxias girando devagar).
- **Mudança:** Entrada do buraco negro com lente gravitacional e galáxias em rotação suave no céu. *(Bug preservado: o clarão ao cair na água ainda estava forte demais nesta revisão.)*

### `v2.2` — Câmera Aérea Panorâmica *(24/11/2026 · 20:22)*
- **Pedido:** Quando o peixe saltasse da água, inclinar a câmera mais para o céu (quase como primeira pessoa) para admirar melhor o cosmos.
- **Mudança:** Transição suave de câmera aérea voltada para o alto durante os voos e planagens.

### `v2.3` — Remoção Definitiva do Flash & Física de Splash *(24/11/2026 · 20:28)*
- **Problema notado:** O brilho ao bater na água continuava exagerado e o splash não parecia ter física líquida suficiente.
- **Correção:** Remoção do flash estourado e ajuste da simulação de onda (equação PDE 2D) com respingos proporcionais ao impacto.

---

## Era `v3` — O Mundo Underwater (*Abyssal Garden*) & Skins em Tudo *(26 de Novembro de 2026)*
Pasta: [`versions/v3/`](../versions/v3/)

### `v3.0` — Limpeza do Céu & Fim da Água Blocada *(26/11/2026 · 16:31)*
- **Problema notado:** O céu exibia linhas e artefatos visíveis e parecia estático; a água parecia "blocada" em vez de líquida.
- **Mudança:** Reescrita do shader de céu (eliminando costuras e faixas) e primeira grande reformulação da física de ondas.

### `v3.1` — Nascimento do Mundo Submerso & Skin do Peixe-Voador *(26/11/2026 · 16:53)*
- **Pedido:** Corrigir a linha estranha ao olhar embaixo d'água, criar um peixe-voador mais elaborado usando a ideia de **skin**, tornar o ambiente aquático vivo inspirado em *Abyssal Garden* (`Noniv/abyssal-garden`) e emular formas reais de água a partir de imagens de referência.
- **Mudança:** Criação do peixe articulado em 12 juntas (`js/fish_rig.js`) com skin própria gerada por código (`tools/generate_fish_skin.py` → `fish_skin.png`) e abertura oficial do universo *underwater*!

### `v3.2` — Skins em Todo o Ecossistema & Matemática Condicional na Água *(26/11/2026 · 17:02)*
- **Pedido:** Aplicar skins em absolutamente tudo que não fosse água nem céu, e fazer o efeito de splash acontecer matematicamente dentro da própria superfície d'água (sem parecer um PNG colado).
- **Mudança:** Criação do atlas `garden_skin.png` (`tools/generate_garden_skin.py`) vestindo kelps, corais, cardumes, águas-vivas e arraias v1, além de deformação condicional diretamente no shader da superfície.

---

## Era `v4` — Splashes 3D de Fourier, Fundo Abissal (-26 m) & Polimento de Física *(26 de Novembro de 2026)*
Pasta: [`versions/v4/`](../versions/v4/)

### `v4.0` — Primeiro Splash por Séries de Fourier (Zanzlanz 2D) *(26/11/2026 · 17:24)*
- **Ideia genial:** Usar o método mostrado no vídeo do Zanzlanz (`3:33`) — codificar imagens de splash em equações leves de seno e cosseno (`tools/fourier_splash_encoder.py` → `fourier_splashes.json`) para evitar 3D pesado.
- **Limitação preservada:** Como Fourier ainda operava só no plano 2D (XY), o splash ficava com aspecto de "PNG plano na tela".

### `v4.1` — Splash Volumétrico 3D Real (Fourier + MilkDrop) *(26/11/2026 · 17:57)*
- **Salto técnico:** Unir os dois mundos — levar as equações de seno/cosseno de Fourier para o espaço 3D cilíndrico (X, Y e Z) misturado com o redemoinho (*curl warp*) do MilkDrop!
- **Resultado:** Splashes de água com volume real vistos de qualquer ângulo e refletidos na superfície espelhada.

### `v4.2` — Física por Altura, Redesign do Peixe & Fase Pixel/Cartoon *(26/11/2026 · 18:11)*
- **Mudanças:** Impacto e som proporcionais à altura da queda, redesenho do peixe-voador e primeiros testes de iluminação inspirados nas tochas de *Lost Memories 2.0*.
- **Bug/estilo histórico preservado:** Nesta revisão, as skins foram geradas com estética pixelada/cartoon e o mar ficou raso demais — detalhe preservado intacto em `versions/v4/v4.2/`!

### `v4.3` — Volta às Texturas Orgânicas Suaves & Fundo Profundo (-26 m) *(26/11/2026 · 18:31)*
- **Correção:** Abandono do estilo pixel/cartoon em favor de texturas pictóricas suaves (`LINEAR_MIPMAP_LINEAR`) e grande aprofundamento do oceano: fossas abissais até **`-26 m`** contrastando com oásis arenosos elevados (`-11,5 m`).

### `v4.4` — Oceano PDE Unificado (Fim do Quadrado embaixo do Peixe) *(26/11/2026 · 18:42)*
- **Problema notado:** Era possível enxergar uma diferença (uma espécie de "caixa" ou remendo) na água logo abaixo do peixe em relação ao resto do mar.
- **Correção:** Simulação de ondas em 16 bits com esponja circular invisível ativada apenas onde há energia real de ondulação — o mar se tornou um único espelho contínuo até o horizonte.

### `v4.5` — Correção das Asas Invertidas & Boost no `Shift` *(26/11/2026 · 21:02)*
- **Problemas notados:** As asas do peixe estavam viradas ao contrário e segurar `Shift` não acelerava o nado.
- **Correção:** Orientação anatômica correta das nadadeiras peitorais, ativação real do turbo no `Shift` (`3,6 → 13,8 m/s`) com rastro de bolhas e controle manual neutro de profundidade (o peixe não sobe mais sozinho quando você solta as teclas).

### `v4.6` — Surgimento Suave no Fundo (Fim do Pop-in) *(26/11/2026 · 21:07)*
- **Problema notado:** Plantas e elementos no fundo simplesmente "brotavam" do nada ao avançar, parecendo falha de carregamento.
- **Correção:** Transição gradual de opacidade sincronizada à névoa submersa, fazendo o jardim emergir suavemente da escuridão.

### `v4.7` — Correção da Areia Sumindo & Elementos Flutuando *(26/11/2026 · 21:11)*
- **Problema notado:** Ao chegar perto do solo ou olhar em certos ângulos, a areia sumia e corais/algas pareciam flutuar.
- **Correção:** Raymarching completo do relevo em todos os ângulos (inclusive olhando para cima de dentro de vales) com escrita real de profundidade no Z-buffer (`gl_FragDepth`).

---

## Era `v5` — Bioluminescência Pandora & Física de Refração *(26 de Novembro de 2026)*
Pasta: [`versions/v5/`](../versions/v5/)

### `v5.0` — Revitalização de Arraias/Águas-Vivas & Luminescência Base *(26/11/2026 · 21:18)*
- **Feedback:** As algas e peixinhos estavam ótimos, mas arraias e águas-vivas haviam ficado apagadas e planas demais; era hora de trazer luminescência suave.
- **Mudança:** Novo desenho das criaturas no atlas `garden_skin.png` e primeira camada de brilho noturno submerso.

### `v5.1` — Bioluminescência Pandora HDR & Refração Física *(26/11/2026 · 21:26)*
- **Pedido:** Reforçar a luminescência com leves tons neon e reflexão ao redor seguindo física real de luz e refração (inspiração *Avatar / Pandora*, sem perder a calma noturna).
- **Mudança:** Brilho HDR controlado em corais, kelps, mantas e águas-vivas, bordas translúcidas com refração Fresnel, espalhamento volumétrico na água e luz colorida refletindo na areia e na barriga do peixe-voador.

---

## Era `v6` — Bio-Fourier 3D (SegNext) & Manobras Complexas na GPU *(27 de Novembro de 2026)*
Pasta: [`versions/v6/`](../versions/v6/)

### Entre `v5.1` e `v6.0` — A Criação do Pipeline Bio-Fourier 3D
Para manter **60 FPS constantes em notebooks sem placa de vídeo dedicada** com movimentos realistas de cinema, criamos uma ferramenta completa capaz de olhar **vídeos reais da natureza** (24 FPS sequenciais), separar o animal perfeitamente da água usando a rede neural **SegNext (`HQSeg-44K`)**, verificar a anatomia automaticamente e compactar o movimento 3D inteiro em arquivos minúsculos de **~6 a 9 KB** de equações de Fourier! Também criamos o visualizador e o comparador lado a lado (`http://127.0.0.1:8766/compare.html`).

### `v6.0` — Bio-Fourier 3D no Jogo: Arraia-Manta & Água-Viva *(Só Idle)* *(27/11/2026 · 09:45)*
- **Mudança:** Substituição das malhas rígidas antigas da Arraia-Manta e da Água-Viva Lunar por superfícies Bio-Fourier 3D com skins contínuas `512×512` (ainda apenas em ciclo *idle*, e com a primeira skin dorsal da manta).

### `v6.1` — Manobras Complexas 3D & IA Controlada na GPU *(27/11/2026 · 10:03)*
- **Pedido:** Trazer para dentro do jogo as manobras complexas dos testes, mas com **aleatoriedade controlada** (para não ficar só em *idle*, nem repetir várias manobras seguidas sem descanso) e medir o desempenho em benchmark.
- **Mudança:** Escalonador matemático direto na GPU (`58,6%` *idle* / `41,4%` manobras, `0` repetições consecutivas, máximo 3 *idles* seguidos):
  - **Mantas:** Loop / *Barrel-Roll* de Hanifaru, Curva em S 3D com mergulho e Aceleração em Planagem.
  - **Águas-Vivas:** Impulso Duplo de subida, Deriva Inclinada na corrente e Giro Helicoidal com brilho reativo.
- **Benchmark validado (Intel Iris Xe integrada):** apenas `1,56 ms` de CPU por quadro, `6,3 MB` de memória JS e 37 criaturas Bio-Fourier simultâneas.

---

## Era `v7` — Volume Biológico 3D, Boca Filtradora & Onda Harmônica *(27 de Novembro de 2026)*
Pasta: [`versions/v7/`](../versions/v7/)

### `v7.0` — Manta 3D Volumétrica, 5 Brânquias & Boca *(Bug do Zig-Zag)* *(27/11/2026 · 17:48)*
- **Feedback:** As arraias faziam manobras 3D, mas o corpo delas ainda era muito plano (*flat*); faltava o volume biológico real e a boca característica abrindo e fechando esporadicamente.
- **Mudança:** Casco 3D completo (dorso azul-índigo + ventre prateado com 5 fendas branquiais na skin dupla `512×512`, chifres cefálicos curvados e cavidade bucal 3D com abertura esporádica).
- **Bug histórico preservado:** Nesta primeira versão volumétrica, harmônicos espaciais altos somados a uma malha de poucas colunas (4 colunas) entraram em conflito com o movimento de onda, fazendo as asas dobrarem em **"zig-zag"**.

### `v7.1` — Harmonia Total: Volume 3D + Onda Fluida de 13 Colunas *(27/11/2026 · 18:00)*
- **Correção:** Aplicação de filtro passa-baixa espacial (`|ks| <= 1`), reconstrução da malha da manta para **13 colunas suaves com perfil hidrodinâmico** e alinhamento simétrico exato (`0,500`) entre dorso e ventre.
- **Bônus da versão:** Adição permanente do preset de céu **`Espelho Estrelado (v1)`** dentro do painel **Atmosfera MilkDrop → Céu Procedural**, e lançamento da **Apresentação Interativa de Versões + Split-Screen Real (`v1.0` até `v7.1`)**!

---

## Era `v8` — Pipeline Híbrido, Ondas 3D Reais & Arquitetura de 3 Domínios *(28 – 30 de Novembro de 2026)*
Pasta: [`versions/v8/`](../versions/v8/) · Porte Nativo: [`native/`](../native/)

### `v8.0` — Motor Otimizado: Sky Dome Vivo, Hibernação & Porte Nativo Rust *(28/11/2026 · 23:15)*
- **Diagnóstico que motivou a `v8.0`:** Medições no Gerenciador de Tarefas e `?bench=1` na `v7.1` mostraram que o uber-shader `WORLD_FRAG` (590 linhas) saturava a Intel Iris Xe em `98%` na superfície (`32,7 fps`, travadas de `159,2 ms`, resolução derrubada para `0,74×`).
- **Otimizações aplicadas mantendo 100% da beleza visual para todos:**
  - **Sky Dome Vivo Híbrido (`1024×512`)**: o céu continua 100% vivo (técnica MilkDrop), mas renderizado em um mapa-espelho compartilhado — reflexos na água, peixe, horizonte e splashes agora custam **1 leitura de textura** em vez de recalcular galáxias/auroras 5× por pixel.
  - **Shaders Separados (Superfície vs. Submerso) + Hibernação de 6 s**: domínio inativo e simulação PDE/óleo hibernam automaticamente quando fora de uso (sem travar ao "quicar" entre água e ar).
  - **Early-Out Real de Splashes Fourier 3D**: `0` custo de raymarch de splash quando não há splash ativo.
  - **Volumetria em Meia Resolução (`0.5×` ↔ `1.0×` na tecla `R`)**: nuvens e god-rays suaves com upscale bilinear, alternáveis ao vivo para comparação visual.
  - **Distribuidor Inteligente de Hardware + `server.py` HTTP/1.1 keep-alive + primeiro executável nativo Rust (`StarSwimming.exe`)**.
- **Resultado real medido no WebGL2 (Intel Iris Xe integrada):**
  - **Superfície:** saltou de `32,7 fps` (`0.74×`) → **`59,9 fps` cravados em `1.15×` (`1168×821`, 2,42× mais pixels!)**, `p99` caiu de `129,9 ms` → **`23,6 ms`**, CPU `0,92 ms`.
  - **Submerso:** saltou de `54,2 fps` → **`60,0 fps` cravados em `1.15×`**, `p99 = 21,8 ms`, CPU `0,65 ms`, compilação total de shaders em **`81,5 ms`**!

### `v8.1` — Ondas 3D Reais, Vento Dinâmico, Física de Água & Controle 2.4GHz *(29/11/2026 · 22:05)*
- **Motivação:** Evoluir a superfície do oceano de ondas suaves para um mar procedural com volume físico real, vento influenciando água e voo, splashes integrados ao próprio líquido, fim do "voo infinito" e suporte nativo a controle 2.4GHz.
- **Principais evoluções no motor nativo (`native/`):**
  - **Motor Oceânico CPU+GPU (`ocean.rs`):** fonte única de verdade sincronizada entre física e shader, com estados de mar cicáveis na tecla **`V`**: `Sem Vento (0 m)`, `Brisa (15 cm)`, `Moderado (45 cm)`, `Ondas (1,5 m)` e `Auto` (com `Forte 2,5 m`, `Extremo 3 m+` e `Tempestade 15 m` já estruturados para o futuro).
  - **Heightfield 3D Trocoidal Assimétrico + `gl_FragDepth`:** ondas reais com cristas agudas, oclusão verdadeira do peixe atrás das paredes de água, espalhamento subsuperficial esmeralda (SSS) e espuma procedural rasgada pelo vento.
  - **Splash Ricker Wavelet + Gotículas 3D Esféricas:** substituição do efeito cartunesco flutuante por cratera, coroa e jato de Worthington esculpidos diretamente na superfície líquida, acompanhados por gotículas 3D instanciadas com reflexo/refração do céu (`particle.vert` / `particle.frag`).
  - **Carga de Salto Níveis 1–5 + Tempo da Parábola:** segurar `Espaço`/`RT` submerso carrega força de salto de 1 a 5 (~1,5 s/nível) e define o orçamento de voo da parábola (eliminando o voo infinito sem perder o controle aéreo expressivo).
  - **Controle 2.4GHz / XInput (`gamepad.rs` via `gilrs`):** mapeamento dedicado no Analógico/D-Pad, `RT` (salto/voo) e `LT` (sprint proporcional).
  - **Bancada Anatômica `MantaLab.exe` (`manta_lab.rs`):** reconstrução paramétrica 45×33 da *Mobula birostris* baseada em referências reais com SDF vetorial e pele hexagonal.

### `v8.2` — Arquitetura de 3 Domínios, Performance Real & Hop-Hop Dedicado *(Atual)* *(30/11/2026 · 07:05)*
- **Diagnóstico que motivou a `v8.2`:** Ao sair da água ou fazer "hop-hop" contínuo, o FPS oscilava entre `20–47 FPS` devido a raios rasantes com `pow()` em loop, múltiplos splashes simultâneos e alternância brusca entre os mundos Superfície e Submerso. Além disso, o antigo `--bench` sem `glFinish` inflava o FPS pela fila assíncrona do OpenGL.
- **Arquitetura de 3 Domínios (`Abismo` / `Espelho` / `Céu`):**
  - Criação do domínio intermediário **`Espelho` (`WaterMirror`)** exclusivo para transições e quiques na água, com histerese limpa, budget de raymarching otimizado (`12` passos no Espelho / `6` no Céu), nuvens volumétricas em 10 Hz no Espelho e **ondas 100% algébricas (zero `pow()`)** + `uHeroSplash[2]` pré-filtrado na CPU.
  - **Separação estrita entre Hop-Hop e Voo (`fish.rs`):**
    - **`W` / `^` (apenas):** ativa e sustenta o **Hop-Hop** (até **6 quiques** rítmicos sobre as ondas no domínio `Espelho`). Soltar `W` / `^` cancela instantaneamente para mergulho limpo.
    - **`Espaço` / `RT`:** exclusivo para **Impulso de Voo** (carga Níveis 1–5 + Tempo da Parábola). Retornar do voo para a água **nunca** mais dispara quique acidental (`flightReturnSkips = 0`).
- **Benchmark Real Síncrono (`GL_TIME_ELAPSED + glFinish`) na Intel Iris Xe (`Ondas 1,5 m`):**
  - **`1280×720`:** Espelho/Hop-Hop **`418,2 FPS`** (`GPU 1,69 ms`, `p99 3,60 ms`) · Céu **`501,0 FPS`** (`GPU 1,30 ms`) · Abismo **`278,2 FPS`** (`GPU 2,57 ms`).
  - **`1920×1080` (Full HD):** Espelho/Hop-Hop **`250,1 FPS`** (`GPU 3,09 ms`, `p99 5,21 ms`) · Céu **`296,3 FPS`** (`GPU 2,47 ms`) · Abismo **`308,2 FPS`** (`GPU 2,35 ms`).
  - Atalho **`U`** adicionado ao jogo para alternar **VSync ↔ FPS Livre** ao vivo com exibição do tempo real da GPU (`ms`) na barra de título.
