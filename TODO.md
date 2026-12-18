# Star Swimming — Lista de To-Do & Roadmap Oficial

> Documento vivo com prioridades, correções visuais, novos sistemas, modos de jogo e políticas de engenharia do projeto.

---

## 1. Rever o Céu (Prioridade Alta)
- [ ] **Corrigir regressão de qualidade / pixelização no céu (ex.: Buraco Negro):**
  - *Causa provável:* desde a otimização do Sky Dome (`sky_rt` equiretangular `1024×512` / `512×256`), elementos celestes de borda fina (como o anel do buraco negro e estrelas nítidas) passaram a sofrer ampliação bilinear ao olhar diretamente para o céu.
  - *Direção técnica:* manter nebulosas/auroras/iluminação ambiente no `sky_rt` (para reflexo ultrarrápido de 1 leitura na água) e renderizar **elementos celestes de destaque** (buraco negro com lente gravitacional, estrelas agudas, luas/cometas) **analiticamente em resolução nativa** nos pixels do céu — devolvendo nitidez perfeita sem pesar no oceano.
- [ ] **Criar novos céus e sistema de ciclos dinâmicos:**
  - Transições suaves e contínuas de **cores, movimentos, nebulosas, auroras e elementos celestes** ao longo do tempo durante a gameplay.
- [ ] *(Em aberto / Avaliar futuramente)* **Lógica opcional de ciclo Dia / Noite** — ainda em estudo se combina com a identidade noturna/cósmica do jogo.

---

## 2. Dois Modos de Jogo & Alternância de Seres
- [ ] **Modo `Zen-Sandbox`:**
  - Escolha livre de **clima / estado do mar**, **cenários / céus** e **seres controláveis**, alternando também conforme o ambiente/profundidade para pura contemplação e diversão livre.
- [ ] **Modo Principal de Gameplay *(nome a definir)*:**
  - Segue o **roteiro do jogo**, com progressão e **ciclos visuais, climáticos e celestes automáticos**.
- [ ] **Alternância fluida entre seres por escala e ambiente:**
  - **Peixe-Voador:** ágil — Orla, Espelho (Hop-Hop) e Céu.
  - **Arraia-Manta:** planar amplo e fluido — Corais e Mar Aberto.
  - **Baleia Galáctica:** peso monumental — Mar Aberto / Abissal e grandes saltos rompendo a superfície.
  - **Água-Viva:** deriva meditativa nas correntes — Abissal.

---

## 3. Política Visual, Performance & Linha de Trabalho (Regras Permanentes)
- [x] **Linha de Trabalho Principal:** desenvolvimento 100% focado no **motor nativo Rust para PC** (ambiente principal **Windows 11**, com compatibilidade **Linux**). A versão Web fica congelada (mexendo apenas na timeline interativa quando solicitado); portes **Android** e **Linux** / `.exe` portátil são gerados sob demanda em marcos fechados.
- [x] **Qualidade atual (`v8.2`) definida como Linha de Base Universal:**
  - Não degradar o visual base (ondas 3D, reflexos vivos, splashes Ricker + gotículas 3D, jardim abissal e fauna Bio-Fourier) — garante `30 FPS` mínimo / `45 FPS` estável em hardware de entrada (Celeron) e `60 FPS` como objetivo universal.
- [x] **Delta Time Real (`f64`), PDE Fixa (`120 Hz`) & Limitador de FPS (`VSync` / `30..500 FPS` em `U`):**
  - Velocidade da simulação 100% independente do FPS + teto máximo seguro de `500 FPS` no PC (e teto futuro de `120 FPS` no porte Mobile nativo) para evitar GPUs dedicadas a 98% sem necessidade.
- [ ] **Extras puramente visuais para `TIER_MID` e `TIER_HIGH` (escalabilidade apenas "para cima"):**
  - Refinamentos extras de **luz, atmosfera e shaders** para máquinas mais potentes e GPUs dedicadas, com **zero impacto em mecânicas, física ou gameplay**.
- [ ] **Perfil de Estresse Automático (`--bench --stress`):** testar piores cenários (tempestade + múltiplos cardumes/seres) para garantir o piso de 30–60 FPS em iGPUs a cada nova versão.

---

## 4. Seres Subaquáticos, Skins, Animações & Ecossistema Vivo
- [ ] **Finalizar skins e animações dos seres subaquáticos:**
  - Concluir e refinar as skins ("forjados dentro de uma galáxia", reagindo à luz e ao ambiente) e animações fluidas de todos os seres atuais: **Peixe-Voador**, **Arraia-Manta** (integrar a versão anatômica do `MantaLab.exe` ao jogo principal), **Águas-Vivas Lunares** e **cardumes**.
- [ ] **Ecossistema vivo, densidade ecológica por bioma & interação com animais:**
  - **Cardumes dinâmicos** que reagem à presença e ao movimento do jogador, deixando o ambiente genuinamente vivo e visualmente marcante (mantendo `instancing` na GPU + séries de Fourier truncadas).
  - **Densidade populacional condicionada por bioma** (*Orla / Corais / Mar Aberto / Abissal* + recursos locais) para dispersar a fauna de forma natural e evitar sobrecarga por aglomeração na tela.
  - Definir mecânicas futuras de interação direta entre o jogador e os seres.
- [ ] **Criaturas & Marcos do Sonho Original:**
  - **Baleias Galácticas** (Bio-Fourier 3D + SegNext) emergindo das profundezas com splashes monumentais.
  - **O Barqueiro Solitário** deslizando sobre o espelho noturno com lanterna refletida nas ondas.

---

## 5. Mundo Infinito, Profundidade, Correntes & Marcos Efêmeros
- [ ] **Círculo de Iteração (Memória Temporária Baseada em Movimento):**
  - Persistência circular leve ao redor do jogador (não é um mundo pesado de chunks em disco): ilhas, icebergs, recifes e encontros permanecem intactos enquanto estiverem dentro do raio ativo; ao se afastar além do raio de esquecimento, se apagam da RAM e retornar gera um **novo cenário procedural** (clima onírico + baixíssimo consumo de RAM).
- [ ] **Novos Níveis de Profundidade (Biomas Verticais):**
  - **Orla (`0 – 2 m`):** águas rasas junto a bancos de areia e ilhas, reflexos intensos no solo e pequenos seres.
  - **Corais (`2 – 15 m`):** jardins bioluminescentes, kelps, arcos rochosos, cardumes e arraias.
  - **Mar Aberto (`15 – 25 m`):** grande espaço pelágico para criaturas maiores, cardumes em espiral e correntes.
  - **Abissal (`+25 m`):** escuridão profunda com bioluminescência rara, criaturas translúcidas, fontes hidrotermais e atmosfera de "espaço sideral invertido".
- [ ] **Correntes Marinhas & Correntes de Vento:**
  - **Correntes Marinhas** (estilo *Procurando Nemo*): faixas fluidas de plâncton/partículas que aceleram e guiam o nado organicamente entre biomas sem precisar de HUD ou minimapa.
  - **Correntes de Vento (Aéreas):** correntes invisíveis/sutis no céu que ampliam velocidade e sustentação durante o voo/parábola.
- [ ] **Ilhas Efêmeras, Arcos Naturais & Icebergs:**
  - Pequenas ilhas, bancos de areia na Orla, arcos de pedra atravessáveis voando/quicando e **Icebergs** (com reflexos celestes acima d'água e grandes paredões submersos descendo pelo Mar Aberto).

---

## 6. Eventos Raros do Cosmos & do Mar
- [ ] **Chuva de Meteoros:** estrelas cadentes refletidas no espelho d'água, gerando pequenos splashes ao tocar a superfície.
- [ ] **Maré de Plâncton Bioluminescente:** cada quique do Hop-Hop e cada crista de onda acende trilhas azul-turquesa luminosas na água.
- [ ] **Passagem do Barqueiro Solitário:** evento contemplativo raro onde o barco desliza ao longe com lanterna dourada e a trilha sonora desacelera.

---

## 7. Câmeras Múltiplas & Modo Contemplação / Câmera Lenta
- [ ] **Diferentes posições de câmera (estilo jogos de corrida):**
  - Alternância rápida entre enquadramentos (ex.: câmera próxima/imersiva, padrão panorâmica, distante/cinemática, visão frontal/primeira pessoa).
- [ ] **Modo Contemplação / Câmera Lenta (`Slow-Motion`) & Foto:**
  - Desacelerar ou congelar o tempo no meio de um salto ou onda de 1,5 m (com gotículas suspensas no ar), ocultar interface e girar a câmera livremente.

---

## 8. Sonografia & Sonoplastia Adaptativa
- [ ] **Paisagem sonora por domínio e profundidade:**
  - **Submerso / Abissal:** filtro passa-baixa progressivo com a profundidade, grave envolvente, bolhas e silêncio denso.
  - **Espelho d'Água:** splashes proporcionais à altura/velocidade, som rítmico progressivo por quique no Hop-Hop (`1/6` → `6/6`) e quebra das ondas conforme o estado do mar.
  - **Céu:** assobio sutil do vento nas asas escalado pela velocidade e pela força do vento (`ocean.rs`).
- [ ] **Vida sonora & Música adaptativa:**
  - Assinatura sonora dos animais (cantos de baleias com reverb abissal, pulsar das águas-vivas, turbilhão dos cardumes).
  - Trilha musical minimalista/generativa reagindo ao ambiente — preservando também a opção de silêncio contemplativo (apenas água, vento e splashes ocasionais).

---

## 9. Oceano & Clima (Etapas Futuras)
- [x] **v8.4 — Motor Oceânico IFFT JONSWAP 2-Cascadas + Projected Grid 3D + PBR Acerola (`fft_ocean.rs`, `projected_grid.rs`, `ocean_grid.vert/.frag`, `sky_bg.frag`):**
  - Substituído o raymarcher de altura por simulação espectral real **IFFT 2-Cascadas `64×64` em Rust puro** (`L = [76m, 15.7m]`, 8.192 frequências JONSWAP, deslocamento 3D horizontal *Tessendorf chop*, normais analíticas com mipmap por hardware e espuma persistente via Jacobiano — compatível com OpenGL 3.3 Core / Celeron sem Compute Shaders!).
  - Regras de luz/reflexão reescritas em PBR real (Fresnel Schlick `F0 = 0.02` em ondas preservando espelho contemplativo só em `Sem Vento 0 m`, reflexo pré-filtrado GGX limpo de `uSkyTex` sem vazamento de `volCloud`, *oil* estritamente localizado na esteira do peixe e *subsurface scattering* esmeralda calibrado).
  - Mantidos 100% dos estados de mar (`Auto`, `Sem Vento 0 m`, `Brisa 15 cm`, `Moderado 45 cm`, `Ondas 1,5 m`, `Forte 2,8 m`, `Pesado 4,8 m`), Hop-Hop (6 quiques), crateras 3D Ricker, PDE local e teto submerso sincronizado 1:1 (`world_underwater.frag`).
- [ ] **Atualizar Bancada de Testes (`experiments/ocean_bench/`)** com este novo motor IFFT JONSWAP + PBR após validação final no jogo.
- [ ] **Adiado por ora — Superondas `+15 m` & Tubos Quebrando:** adiado até descobrirmos técnica procedural leve fora de Fourier puro / 3D pesado que rode liso em hardware Celeron.
- [ ] **Futuro Porte Mobile Nativo (pós-marcos no PC):** migrar o experimento Android WebView (`mobile/`) para Rust nativo (OpenGL ES 3.0 / Vulkan) com teto configurável de até `120 FPS`.
