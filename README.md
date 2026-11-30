# Star Swimming — Mar de Estrelas

> *Um oceano noturno infinito que espelha galáxias, habitado por criaturas marinhas movidas a matemática pura — rodando a 60 FPS até em notebooks sem placa de vídeo dedicada.*

---

## A Origem Deste Projeto (A História Por Trás do Jogo)

A ideia deste jogo surgiu de algo que nem sequer tinha a ver com jogos: **um cenário de uma história que vivia na minha cabeça**.

Eu pensava em escrever um livro, e sonhava que um dia aquilo pudesse ser animado em um filme ou anime. Ficava imaginando a cena e como fazê-la ficar tão incrível, com visuais capazes de encantar qualquer pessoa que olhasse para a tela:

> Um cenário escuro, uma noite eterna — mas com as luzes celestes, galáxias e estrelas iluminando essa noite. No mar negro, que espelhava o céu com perfeição, era como o próprio céu, mas líquido. Nesse cenário, um barqueiro solitário remava as pessoas em busca de transporte ocasionalmente.
>
> Animais com peles que refletiam esse ambiente de tal maneira que eles mesmos pareciam parte do universo. Peixes saltando, baleias que pareciam forjadas dentro de uma galáxia. Um ambiente silencioso, onde se ouvia apenas o splash da água ocasionalmente.

Essa ideia passou anos na minha cabeça.

Um dia, enquanto ouvia músicas eletrônicas, lembrei-me do antigo **Windows Media Player**, com aqueles efeitos hipnóticos de luzes e formas 3D reagindo ao som. Com nostalgia, fui pesquisar como usar aquele programa de novo e se seria possível adicionar novas animações interativas em vez de um vídeo pronto. Não encontrei para o player original — mas, conversando com o **Gemini dentro do Google Antigravity**, conheci o **MilkDrop**.

Enquanto eu testava o MilkDrop, o Gemini me explicou o segredo por trás daquilo tudo: **matemática**. Equações geravam ondas, cores e movimentos que montavam todo aquele cenário em tempo real. Imediatamente me lembrei de um vídeo em que um desenvolvedor criou um jogo inteiro usando apenas funções seno (`sin`) — equações matemáticas para fazer desde os gráficos até o áudio e as fontes do jogo.

Pensei na hora: *"Eu posso usar essa técnica em jogos e criar visuais incríveis! Imagina aplicar esses efeitos em poderes de personagens?"* Eu havia desenvolvido um jogo com meus alunos do ensino médio (*Lost Memories*) e quis testar essa ideia no chefão (*boss*) do jogo. Usando o Google Antigravity, abri um ambiente de testes e comecei a criar um novo visual sem perder a essência original. O resultado ficou impressionante — e o melhor: continuava **super leve**, porque não usava modelos 3D pesados tradicionais, mas simulava volume e movimento com equações matemáticas.

Enquanto me divertia com essa descoberta, lembrei do meu antigo sonho — aquele mar estrelado da minha imaginação. Chegou a minha hora de transformar aquele sonho em um jogo. Eu não sabia escrever com a qualidade de um livro, não sabia desenhar ou criar animações complexas, nem dominava profundamente programação — mas eu tinha uma ideia viva e as ferramentas para construí-la.

Com o Gemini no Google Antigravity, comecei a construir o **Star Swimming**. Ver a primeira versão — a primeira tela daquela cena imaginada por anos — foi uma sensação indescritível. E não consegui mais parar. A satisfação de ver cada nova ideia ganhando vida ao vivo na tela é impagável.

**Espero que as sensações que tive sejam transmitidas na sua tela ao explorar este jogo.**

---

## O Que Existe Neste Repositório

Este repositório guarda **toda a jornada completa** do jogo — não apenas a versão final, mas um verdadeiro **museu interativo jogável** com todas as **22 versões reais** construídas entre 24 e 27 de novembro de 2026 (incluindo os erros, testes, estilos experimentais e grandes saltos técnicos originais), além das ferramentas criadas sob medida para o projeto.

### O que você pode fazer ao abrir o jogo
- **Jogar a versão atual (`v7.1`)**: controle um peixe-voador entre o espelho líquido estrelado na superfície e o fundo abissal bioluminescente (`-26 m`), habitado por cardumes, kelps, corais, **Águas-Vivas Lunares** e **Arraias-Manta 3D** animadas com física real extraída de vídeos da natureza.
- **Viajar no tempo pelas 22 builds reais (`v1.0` até `v7.1`)**: usando o seletor no canto superior esquerdo, você pode abrir qualquer versão exatamente como ela era naquela data e hora — desde a `v1.0` (quando nem existia fundo do mar!) até a `v7.1`.
- **Comparar duas versões lado a lado ao vivo (Modo Split)**: clique em **Split**, escolha qualquer versão para a esquerda (ex.: `v1.0`, `v4.2` pixel/cartoon ou `v7.0` com o bug de zig-zag) e outra para a direita (`v7.1`), arraste a divisória dourada e pilote as duas ao mesmo tempo!
- **Escolher o céu no painel Atmosfera MilkDrop**: inclui o preset **`Espelho Estrelado (v1)`**, preservado como opção permanente ao lado dos céus dinâmicos com buraco negro e auroras.

---

## Porte Nativo (`StarSwimming.exe` · v8.2 · Rust + OpenGL 3.3 Core)

Para rodar liso até em notebooks com **Intel Celeron + 4 GB de RAM** (sem o peso de ~450 MB do navegador e sem ANGLE), o repositório inclui o porte nativo completo em **[`native/`](native/)**:

- **Executável único leve** (`native/target/release/StarSwimming.exe`) + bancada 3D anatômica **`MantaLab.exe`** — o jogador **não** precisa instalar Rust, Python nem navegador!
- **RAM Privada medida:** **`81 – 98 MB`** (contra ~450 MB do navegador + ~900 MB Shared GPU).
- **Compilação de shaders no startup:** **`~53 ms`** (com tiers automáticos de hardware `LOW` / `MID` / `HIGH`).
- **Arquitetura de 3 Domínios (`Abismo` / `Espelho` / `Céu`)** com benchmark **real síncrono de GPU (`GL_TIME_ELAPSED + glFinish`)** na **Intel Iris Xe integrada (`Ondas 1,5 m`, `--bench`)**:
  - **`1280×720`:** Espelho/Hop-Hop **`418 FPS`** (`GPU 1,69 ms`, `p99 3,60 ms`) · Céu **`501 FPS`** (`GPU 1,30 ms`) · Abismo **`278 FPS`** (`GPU 2,57 ms`)
  - **`1920×1080` (Full HD):** Espelho/Hop-Hop **`250 FPS`** (`GPU 3,09 ms`, `p99 5,21 ms`) · Céu **`296 FPS`** (`GPU 2,47 ms`) · Abismo **`308 FPS`** (`GPU 2,35 ms`)
  - Pressione **`U`** ao vivo durante o jogo para alternar **VSync (60 Hz) ↔ FPS Livre** e ver o tempo real da GPU (`ms`) na barra de título!
- **Ondas 3D reais, vento e física de água (`V`):** níveis `Sem Vento (0 m)`, `Brisa (15 cm)`, `Moderado (45 cm)`, `Ondas (1,5 m)` e `Auto`, splash Ricker esculpido na superfície + gotículas 3D esféricas instanciadas, carga de salto Níveis 1–5 com **Tempo da Parábola**, **Hop-Hop** (até 6 quiques segurando `W`/`^`) separado do **Impulso de Voo** (`Espaço`/`RT`), e suporte nativo a **controle 2.4GHz / XInput** (`Direcional`, `RT` voo/salto, `LT` sprint).
- **Hot-Reload instantâneo de shaders (`native/shaders/*.frag`):** edite qualquer equação e veja ao vivo sem recompilar o Rust.

```bash
cd native
cargo run --release
# ou rodar o benchmark nativo:
cargo run --release -- --bench
```

---

## Como Rodar a Versão Web em 1 Minuto (Para Qualquer Pessoa)

Você **não precisa instalar motores de jogo pesados** (nem Unity, nem Unreal, nem placa de vídeo dedicada). Só precisa de **Python 3** e de um navegador moderno (Chrome, Edge ou Firefox).

### Jeito mais fácil (Windows)
1. Baixe ou clone este repositório.
2. Dê um duplo clique no arquivo **`play.bat`** — ele sobe o servidor local e abre o jogo automaticamente.

### Via terminal (Windows, macOS ou Linux)
```bash
python server.py
```
Depois abra no navegador:
- **Jogo + Apresentação Interativa de Versões:** `http://127.0.0.1:8765/`
- **Abrir direto comparando a 1ª versão (`v1.0`) vs. a atual (`v7.1`):** `http://127.0.0.1:8765/?split=v1.0,v7.1`
- **Rodar o Estúdio / Comparador Bio-Fourier 3D (opcional):**
  ```bash
  python tools/bio_fourier_studio/studio_server.py
  ```
  Acesse `http://127.0.0.1:8766/` (visualizador) ou `http://127.0.0.1:8766/compare.html` (comparador lado a lado dos seres 3D).

### Controles no Jogo
| Tecla | Ação |
| :--- | :--- |
| **`W` / `S`** (ou `↑` / `↓`) | Subir em direção à superfície / Mergulhar nas profundezas |
| **`A` / `D`** (ou `←` / `→`) | Virar à esquerda / direita |
| **`Shift`** | Acelerar (turbo aquático a partir da `v4.5`) |
| **`Espaço`** | Saltar da água e segurar para planar sobre as estrelas |
| **`V`** | Mostrar ou ocultar o cartão de Apresentação de Versões |
| **`Tab`** | Abrir o painel **Atmosfera MilkDrop** (ondas, nuvens, tinta óleo e temas de céu) |
| **`M` / `F` / `H`** | Som ambiente / Tela cheia / Ocultar guia de teclas |

---

## Linha do Tempo Resumida (8 Grandes Eras · 25 Builds Reais)

| Era | Data | Subversões | Grande Transformação | Pasta |
| :--- | :--- | :--- | :--- | :--- |
| **`v1`** | 24 Nov 2026 | `v1.0` | **Protótipo MilkDrop (Só Superfície)**: espelho estrelado, nuvens e tinta óleo — ainda sem mundo submerso | [`versions/v1/`](versions/v1/) |
| **`v2`** | 24 Nov 2026 | `v2.0` → `v2.3` | **Mergulho Raso, Buraco Negro & Câmera Aérea**: mergulho com `S` para impulso, galáxias girando, câmera olhando para o céu e fim do flash artificial | [`versions/v2/`](versions/v2/) |
| **`v3`** | 26 Nov 2026 | `v3.0` → `v3.2` | **Mundo Underwater (*Abyssal Garden*) & Skins**: abertura do fundo do mar, remoção de artefatos e skins pintadas no peixe e em toda a fauna/flora | [`versions/v3/`](versions/v3/) |
| **`v4`** | 26 Nov 2026 | `v4.0` → `v4.7` | **Splashes 3D de Fourier, Fundo `-26 m` & Física Real**: ondas 3D Zanzlanz, impacto por altura, fase pixel/cartoon → texturas suaves, fim do quadrado na água, asas corrigidas, boost `Shift` e Z-buffer na areia | [`versions/v4/`](versions/v4/) |
| **`v5`** | 26 Nov 2026 | `v5.0` → `v5.1` | **Bioluminescência Pandora & Refração**: brilho HDR suave, refração Fresnel e reflexos neon coloridos na areia e no ventre do peixe | [`versions/v5/`](versions/v5/) |
| **`v6`** | 27 Nov 2026 | `v6.0` → `v6.1` | **Bio-Fourier 3D (SegNext) & Manobras na GPU**: Arraia-Manta e Água-Viva extraídas de vídeos reais da natureza + escalonador inteligente de manobras 3D | [`versions/v6/`](versions/v6/) |
| **`v7`** | 27 Nov 2026 | `v7.0` → `v7.1` | **Volume Biológico 3D, Boca & Onda Harmônica**: casco dorsal/ventral com 5 brânquias, boca filtradora esporádica, correção do zig-zag (malha de 13 colunas) e preset `Espelho Estrelado (v1)` | [`versions/v7/`](versions/v7/) |
| **`v8`** | 28–30 Nov 2026 | `v8.0` → `v8.2` | **Motor Otimizado & Porte Nativo (`v8.0`), Ondas 3D & Física de Água (`v8.1`) e 3 Domínios / Performance Real (`v8.2`)**: Sky Dome vivo + shaders separados (`v8.0`); ondas 3D reais (`0–1,5 m`), vento dinâmico, Ricker splash + gotículas 3D, carga Níveis 1–5 + Tempo da Parábola, controle 2.4GHz (`RT`/`LT`) e `MantaLab` (`v8.1`); arquitetura de 3 domínios (`Abismo`/`Espelho`/`Céu`), 250–501 FPS reais medidos via GPU Timer Query e mecânica Hop-Hop (`W`/`^`, até 6 quiques) separada do voo (`Espaço`/`RT`) (`v8.2`) | [`versions/v8/`](versions/v8/) · [`native/`](native/) |

---

## Documentação Completa (Linguagem Simples e Acessível)

Preparamos 4 guias completos em português claro para que qualquer pessoa — programadora ou não — entenda cada detalhe e possa continuar o projeto:

1. **[História Completa das 22 Versões (`docs/HISTORIA_COMPLETA_VERSOES.md`)](docs/HISTORIA_COMPLETA_VERSOES.md)**
   Registro cronológico detalhado de cada atualização (`v1.0` até `v7.1`), com data, hora, o que motivou a mudança, quais erros existiam e como foram superados.
2. **[Ferramentas Criadas e Técnicas Explicadas Sem Complicação (`docs/FERRAMENTAS_E_TECNICAS.md`)](docs/FERRAMENTAS_E_TECNICAS.md)**
   Como funcionam, em palavras simples, os shaders do MilkDrop, os splashes 3D de Fourier, o gerador de skins, o sistema **Bio-Fourier 3D + SegNext** que transforma vídeos reais de animais em equações leves, e o comparador visual.
3. **[Guia Técnico e de Continuidade (`docs/GUIA_TECNICO_E_CONTINUIDADE.md`)](docs/GUIA_TECNICO_E_CONTINUIDADE.md)**
   Tudo o que é necessário para instalar, rodar, fazer benchmark de desempenho (`?bench=1`), configurar o SegNext para novos animais (como as futuras **baleias galácticas** e o **barqueiro solitário**!) e adicionar novas versões `v8.0+`.
4. **[Referências, Vídeos, Repositórios e Citações (`docs/REFERENCIAS_E_LINKS.md`)](docs/REFERENCIAS_E_LINKS.md)**
   Todos os links externos, vídeos do YouTube, shaders do Shadertoy, repositórios do GitHub e sistemas de design usados na construção do jogo.

---

## Estrutura de Pastas do Projeto

```text
Star Swiming/
├── index.html                      # Apresentação interativa de versões + Split-Screen (Duplo Motor)
├── styles.css                      # Interface Material Design 3 (Índigo Cósmico & Ouro Quente)
├── server.py / play.bat            # Servidor local leve (sem dependências externas)
├── js/
│   ├── versions.js                 # Registro das 7 eras e 22 builds históricas
│   ├── history_host.js             # Controlador da linha do tempo e do Split-Screen
│   ├── history_bridge.js           # Sincronização de teclado entre as duas telas do Split
│   └── (engine.js, shaders.js...)  # Núcleo WebGL2 + GLSL ES 3.00 de referência
├── assets/
│   ├── fish_skin.png               # Skin pintada do Peixe-Voador + fish_rig.json
│   ├── garden_skin.png             # Atlas de skins de kelps, corais e cardumes
│   ├── skins/                      # Skins contínuas 512×512 (Manta dupla-face, Água-Viva, Peixe)
│   ├── bio_rigs/                   # Equações Bio-Fourier 3D (~6–9 KB cada!) em JSON
│   ├── fourier_splashes.json       # Harmônicos Zanzlanz 3D para splashes de água
│   └── icons/                      # Ícones oficiais Google Material Design Icons (Apache-2.0)
├── versions/                       # Todas as 22 builds reais originais organizadas por era
│   ├── v1/ (v1.0)
│   ├── v2/ (v2.0 .. v2.3)
│   ├── v3/ (v3.0 .. v3.2)
│   ├── v4/ (v4.0 .. v4.7)
│   ├── v5/ (v5.0 .. v5.1)
│   ├── v6/ (v6.0 .. v6.1)
│   └── v7/ (v7.0 .. v7.1)
├── tools/                          # Geradores de skin, codificador Fourier, reconstrutor e Studio 3D
│   ├── generate_fish_skin.py
│   ├── generate_garden_skin.py
│   ├── fourier_splash_encoder.py
│   ├── reconstruct_history.py
│   └── bio_fourier_studio/         # Visualizador, comparador (compare.html) e gerador Bio-Fourier 3D
└── docs/                           # Documentação completa em português simples
```
