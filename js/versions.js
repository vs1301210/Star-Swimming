// Star Swimming — Complete Authentic Historical Timeline Registry (v1.0 -> v8.2)
// WebGL2 builds (v1.0..v8.0) load live playable builds from versions/<id>/index.html;
// Native Rust + OpenGL 3.3 Core milestones (v8.1..v8.2) present real captured frames,
// verified GPU telemetry, and instant switch to playable v8.0 WebGL2.

export const MAJOR_ERAS = [
  {
    major: "v1",
    label: "v1",
    eraTitle: "Protótipo MilkDrop (Só Superfície)",
    dateSpan: "24 Nov 2026"
  },
  {
    major: "v2",
    label: "v2",
    eraTitle: "Mergulho Raso, Céu Dinâmico & Câmera Aérea",
    dateSpan: "24 Nov 2026"
  },
  {
    major: "v3",
    label: "v3",
    eraTitle: "Mundo Underwater (Abyssal Garden) & Skins",
    dateSpan: "26 Nov 2026"
  },
  {
    major: "v4",
    label: "v4",
    eraTitle: "Splashes 3D de Fourier, Fundo -26 m & Física",
    dateSpan: "26 Nov 2026"
  },
  {
    major: "v5",
    label: "v5",
    eraTitle: "Bioluminescência Pandora & Refração",
    dateSpan: "26 Nov 2026"
  },
  {
    major: "v6",
    label: "v6",
    eraTitle: "Bio-Fourier 3D (SegNext) & Manobras GPU",
    dateSpan: "27 Nov 2026"
  },
  {
    major: "v7",
    label: "v7",
    eraTitle: "Volume Biológico 3D, Boca & Onda Harmônica",
    dateSpan: "27 Nov 2026"
  },
  {
    major: "v8",
    label: "v8",
    eraTitle: "Motor Nativo, Ondas 3D & 3 Domínios",
    dateSpan: "28–30 Nov 2026"
  }
];

export const GAME_VERSIONS = [
  // ===================== v1 — 24 Nov 2026 (20:00) =====================
  {
    id: "v1.0",
    major: "v1",
    shortLabel: "v1.0",
    date: "24 Nov 2026",
    time: "20:00",
    title: "Protótipo MilkDrop: Mar de Estrelas",
    tags: ["Marco", "Só Superfície", "MilkDrop"],
    summary:
      "Primeira versão conceitual original inspirada no MilkDrop 3.37: água-espelho refletindo céu estrelado e galáxias, efeitos de nuvem e tinta óleo, e peixe-voador apenas na superfície — sem nenhum mundo underwater.",
    changes: [
      "Primeiro shader MilkDrop (água + nuvem + tinta óleo) com oceano refletindo o céu",
      "Peixe-voador deslizando e saltando exclusivamente sobre a superfície (sem mergulho)",
      "Código original autêntico, preservando o visual, ondas e limitações da primeira build"
    ],
    path: "versions/v1/v1.0/index.html"
  },

  // ===================== v2 — 24 Nov 2026 (20:14–20:28) =====================
  {
    id: "v2.0",
    major: "v2",
    shortLabel: "v2.0",
    date: "24 Nov 2026",
    time: "20:14",
    title: "Mergulho Raso com S & Horizonte Sutil",
    tags: ["Marco", "Gameplay", "Horizonte"],
    summary:
      "Adição do mergulho raso ao pressionar S para acumular impulso de salto ao sair da água, somado à primeira tentativa de fundir céu e mar em um horizonte imperceptível.",
    changes: [
      "Tecla S mergulha o peixe sob a lâmina d'água para gerar impulso maior nos saltos",
      "Transição mais suave entre o horizonte do céu e o reflexo no mar líquido",
      "Ainda sem fundo marinho nem ecossistema submerso"
    ],
    path: "versions/v2/v2.0/index.html"
  },
  {
    id: "v2.1",
    major: "v2",
    shortLabel: "v2.1",
    date: "24 Nov 2026",
    time: "20:19",
    title: "Buraco Negro, Galáxias Girando & Splash Inicial",
    tags: ["Melhoria", "Céu Dinâmico"],
    summary:
      "Céu vivo com buraco negro e galáxias em rotação suave, além da primeira tentativa de remover o flash de impacto na água e escalar o splash pela altura.",
    changes: [
      "Adição do buraco negro com lente gravitacional e rotação lenta das galáxias",
      "Primeira revisão do impacto na água (ainda com brilho residual forte no splash)"
    ],
    path: "versions/v2/v2.1/index.html"
  },
  {
    id: "v2.2",
    major: "v2",
    shortLabel: "v2.2",
    date: "24 Nov 2026",
    time: "20:22",
    title: "Câmera Aérea Panorâmica (Estilo 1ª Pessoa)",
    tags: ["Melhoria", "Câmera"],
    summary:
      "Ao saltar da água, a câmera passa a se inclinar suavemente para o céu cósmico quase como em primeira pessoa, destacando galáxias e nuvens durante a planagem.",
    changes: [
      "Interpolação de câmera aérea voltada para o alto durante saltos e planagem",
      "Melhor leitura do céu dinâmico sem perder o controle do peixe-voador"
    ],
    path: "versions/v2/v2.2/index.html"
  },
  {
    id: "v2.3",
    major: "v2",
    shortLabel: "v2.3",
    date: "24 Nov 2026",
    time: "20:28",
    title: "Remoção do Flash de Impacto & Física de Splash",
    tags: ["Correção", "Água"],
    summary:
      "Correção do brilho exagerado que surgia ao tocar na água e reforço da física real de ondulação e gotículas de splash ao mergulhar.",
    changes: [
      "Eliminação do clarão artificial ao atingir a superfície da água",
      "Simulação de onda PDE e respingos ajustados para responder ao impacto"
    ],
    path: "versions/v2/v2.3/index.html"
  },

  // ===================== v3 — 26 Nov 2026 (16:31–17:02) =====================
  {
    id: "v3.0",
    major: "v3",
    shortLabel: "v3.0",
    date: "26 Nov 2026",
    time: "16:31",
    title: "Fim dos Artefatos no Céu & Água Menos Blocada",
    tags: ["Marco", "Céu", "Água"],
    summary:
      "Reconstrução do protótipo conceitual eliminando linhas e artefatos visíveis no céu, deixando o firmamento mais vivo e corrigindo a água que parecia blocada.",
    changes: [
      "Novo céu contínuo sem faixas/artefatos visíveis e com movimento orgânico",
      "Primeira grande melhoria na física líquida da superfície para remover aspecto blocado"
    ],
    path: "versions/v3/v3.0/index.html"
  },
  {
    id: "v3.1",
    major: "v3",
    shortLabel: "v3.1",
    date: "26 Nov 2026",
    time: "16:53",
    title: "Mundo Underwater (Abyssal Garden) & Skin no Peixe",
    tags: ["Marco", "Underwater", "Skin"],
    summary:
      "Nascimento do universo submerso inspirado em Abyssal Garden, correção da linha estranha embaixo d'água, criação do peixe-voador articulado com skin própria e primeiras equações de formas de água.",
    changes: [
      "Abertura real da parte underwater com ambiente dinâmico sob a superfície",
      "Peixe-voador articulado em 12 juntas usando atlas de skin (fish_skin.png)",
      "Equações iniciais para emular formas líquidas de referência"
    ],
    path: "versions/v3/v3.1/index.html"
  },
  {
    id: "v3.2",
    major: "v3",
    shortLabel: "v3.2",
    date: "26 Nov 2026",
    time: "17:02",
    title: "Skins em Todo o Ecossistema & Superfície Condicional",
    tags: ["Melhoria", "Skins", "Seres v1"],
    summary:
      "Aplicação de skins pintadas em todos os elementos fora água e céu (kelps, corais, cardumes, águas-vivas e arraias v1) e migração dos efeitos de água para matemática condicional na própria superfície.",
    changes: [
      "Atlas garden_skin.png aplicado a toda flora e fauna do jardim abissal",
      "Superfície oceânica passa a deformar via matemática condicional (abandonando efeito plano)"
    ],
    path: "versions/v3/v3.2/index.html"
  },

  // ===================== v4 — 26 Nov 2026 (17:24–21:11) =====================
  {
    id: "v4.0",
    major: "v4",
    shortLabel: "v4.0",
    date: "26 Nov 2026",
    time: "17:24",
    title: "Primeiro Splash Fourier (Zanzlanz 2D)",
    tags: ["Marco", "Fourier", "Experimento"],
    summary:
      "Primeira adoção do conceito de séries de Fourier (inspirado no vídeo Zanzlanz) para gerar splashes leves sem 3D pesado — ainda operando no plano XY (com o bug visual tipo 'PNG na tela').",
    changes: [
      "Codificador fourier_splashes.json com harmônicos reais extraídos das imagens de splash",
      "Preserva o aspecto original 2D ('tipo PNG') antes da expansão para 3D volumétrico"
    ],
    path: "versions/v4/v4.0/index.html"
  },
  {
    id: "v4.1",
    major: "v4",
    shortLabel: "v4.1",
    date: "26 Nov 2026",
    time: "17:57",
    title: "Splash Volumétrico 3D Real (Fourier + MilkDrop)",
    tags: ["Marco", "Física 3D", "Fourier"],
    summary:
      "União dos dois mundos: expansão das ondas de seno/cosseno de Fourier para volume cilíndrico 3D (XYZ) com distorção curl do MilkDrop e reflexo na superfície.",
    changes: [
      "Splashes agora têm volume tridimensional real visto de qualquer ângulo da câmera",
      "Integração de refração Fresnel, reflexo do céu estrelado e espelhamento na água"
    ],
    path: "versions/v4/v4.1/index.html"
  },
  {
    id: "v4.2",
    major: "v4",
    shortLabel: "v4.2",
    date: "26 Nov 2026",
    time: "18:11",
    title: "Física de Impacto por Altura & Fase Pixel/Cartoon",
    tags: ["Melhoria", "Física", "Skins"],
    summary:
      "Física de impacto escalada pela altura da queda, novo design do peixe e primeira iluminação inspirada em tochas — fase histórica em que os elementos ficaram com estética pixel/cartoon e mar raso.",
    changes: [
      "Impacto, som e altura do splash agora dependem diretamente da altitude do salto",
      "Preserva a skin original pixel/cartoon desta revisão antes da volta ao traço orgânico"
    ],
    path: "versions/v4/v4.2/index.html"
  },
  {
    id: "v4.3",
    major: "v4",
    shortLabel: "v4.3",
    date: "26 Nov 2026",
    time: "18:31",
    title: "Texturas Orgânicas Suaves & Fundo Profundo (-26 m)",
    tags: ["Correção", "Cenário"],
    summary:
      "Remoção do estilo pixelado/cartoon em favor de texturas pictóricas suaves com mipmaps lineares e aumento expressivo da profundidade do oceano (fossas até -26 m vs. oásis arenosos).",
    changes: [
      "Skins fish_skin e garden_skin refeitas em estilo pictórico suave (LINEAR_MIPMAP_LINEAR)",
      "Fundo do mar aprofundado para -26 m com elevações arenosas a -11,5 m"
    ],
    path: "versions/v4/v4.3/index.html"
  },
  {
    id: "v4.4",
    major: "v4",
    shortLabel: "v4.4",
    date: "26 Nov 2026",
    time: "18:42",
    title: "Oceano PDE Unificado (Fim do Quadrado Sob o Peixe)",
    tags: ["Correção", "Água"],
    summary:
      "Eliminação da diferença visível e da borda quadrada entre a grade de água logo abaixo do peixe e o restante do oceano infinito.",
    changes: [
      "Simulação PDE de 16 bits com esponja circular suave ativada apenas onde há energia",
      "Superfície isotrópica contínua do peixe até o horizonte"
    ],
    path: "versions/v4/v4.4/index.html"
  },
  {
    id: "v4.5",
    major: "v4",
    shortLabel: "v4.5",
    date: "26 Nov 2026",
    time: "21:02",
    title: "Correção das Asas Invertidas & Boost no Shift",
    tags: ["Correção", "Gameplay"],
    summary:
      "Correção da orientação das nadadeiras peitorais do peixe-voador (que estavam ao contrário) e ativação real da aceleração no Shift com rastro de bolhas.",
    changes: [
      "Asas do peixe-voador corrigidas anatomicamente no rig e na textura",
      "Boost Shift funcional (3,6 → 13,8 m/s) + controle manual neutro de profundidade"
    ],
    path: "versions/v4/v4.5/index.html"
  },
  {
    id: "v4.6",
    major: "v4",
    shortLabel: "v4.6",
    date: "26 Nov 2026",
    time: "21:07",
    title: "Surgimento Suave no Fundo (Fim do Pop-in)",
    tags: ["Correção", "Cenário"],
    summary:
      "Substituição do surgimento repentino (spawn seco) de kelps, corais e criaturas por um desvanecimento orgânico de distância integrado à névoa abissal.",
    changes: [
      "Fade-in gradual no horizonte submerso para flora e fauna ao avançar",
      "Fim da sensação de falha de carregamento no fundo do mar"
    ],
    path: "versions/v4/v4.6/index.html"
  },
  {
    id: "v4.7",
    major: "v4",
    shortLabel: "v4.7",
    date: "26 Nov 2026",
    time: "21:11",
    title: "Correção da Areia Sumindo & Elementos Flutuando",
    tags: ["Correção", "Fundo Marinho"],
    summary:
      "Raymarch completo do fundo em todos os ângulos (inclusive olhando para cima dentro de vales) com gravação real de profundidade (gl_FragDepth) no Z-buffer.",
    changes: [
      "Areia não desaparece mais ao se aproximar do solo ou olhar em certos ângulos",
      "Corais e kelps ancorados e devidamente ocluídos pelas dunas arenosas"
    ],
    path: "versions/v4/v4.7/index.html"
  },

  // ===================== v5 — 26 Nov 2026 (21:18–21:26) =====================
  {
    id: "v5.0",
    major: "v5",
    shortLabel: "v5.0",
    date: "26 Nov 2026",
    time: "21:18",
    title: "Revitalização de Arraias/Águas-Vivas & Luminescência Base",
    tags: ["Marco", "Seres", "Iluminação"],
    summary:
      "Recuperação da beleza e contraste das arraias e águas-vivas (que haviam ficado apagadas e planas) e introdução da primeira camada sutil de bioluminescência.",
    changes: [
      "Redesenho do atlas garden_skin.png com mantas e águas-vivas mais expressivas",
      "Primeira passagem de luminescência suave no jardim abissal"
    ],
    path: "versions/v5/v5.0/index.html"
  },
  {
    id: "v5.1",
    major: "v5",
    shortLabel: "v5.1",
    date: "26 Nov 2026",
    time: "21:26",
    title: "Bioluminescência Pandora HDR & Física de Refração",
    tags: ["Marco", "Ambiente", "HDR"],
    summary:
      "Reforço completo da bioluminescência com leves tons neon inspirados em Pandora, refração Fresnel, espalhamento volumétrico na água e reflexo colorido na areia e no peixe.",
    changes: [
      "Brilho HDR suave em corais, kelps, mantas e águas-vivas mantendo o clima noturno",
      "Reflexo bioluminescente real projetado na areia dos oásis e no ventre do peixe"
    ],
    path: "versions/v5/v5.1/index.html"
  },

  // ===================== v6 — 27 Nov 2026 (09:45–10:03) =====================
  {
    id: "v6.0",
    major: "v6",
    shortLabel: "v6.0",
    date: "27 Nov 2026",
    time: "09:45",
    title: "Bio-Fourier 3D: Arraia-Manta & Água-Viva (Só Idle)",
    tags: ["Marco", "Bio-Fourier 3D", "Skins 512"],
    summary:
      "Primeira implementação no jogo das equações Bio-Fourier 3D extraídas de vídeos reais da natureza (SegNext HQSeg-44K + checagem anatômica) com skins contínuas 512×512 — ainda apenas com ciclos idle.",
    changes: [
      "Arraia-Manta e Água-Viva Lunar substituídas por malhas paramétricas Bio-Fourier 3D",
      "Skins contínuas 512×512 (versão dorsal original da manta) a 60 FPS sem GPU dedicada",
      "Ainda sem manobras complexas (somente nado e pulso idle)"
    ],
    path: "versions/v6/v6.0/index.html"
  },
  {
    id: "v6.1",
    major: "v6",
    shortLabel: "v6.1",
    date: "27 Nov 2026",
    time: "10:03",
    title: "Manobras Complexas 3D & IA Controlada na GPU",
    tags: ["Marco", "Comportamento IA", "Física 3D"],
    summary:
      "Adição das manobras complexas 3D executadas na GPU com aleatoriedade controlada (zero ações seguidas, máximo 3 idles) e benchmark integrado.",
    changes: [
      "Mantas: Loop/Barrel-Roll de Hanifaru, Curva em S 3D e Aceleração em Planagem",
      "Águas-Vivas: Impulso Duplo, Deriva Inclinada e Giro Helicoidal com brilho reativo",
      "Escalonador anti-spam (58,6% idle / 41,4% manobras, 0 repetições consecutivas)"
    ],
    path: "versions/v6/v6.1/index.html"
  },

  // ===================== v7 — 27 Nov 2026 (17:48–18:00) =====================
  {
    id: "v7.0",
    major: "v7",
    shortLabel: "v7.0",
    date: "27 Nov 2026",
    time: "17:48",
    title: "Manta 3D Volumétrica, Brânquias & Boca (Bug Zig-Zag)",
    tags: ["Marco", "Volume 3D", "Bug Histórico"],
    summary:
      "Eliminação do corpo plano da Arraia-Manta com casco 3D real (dorso índigo + ventre prateado com 5 brânquias, chifres cefálicos e boca filtradora esporádica) — fase onde o volume conflitou com a malha criando zig-zag nas asas.",
    changes: [
      "Skin dupla 512×512 (dorso + ventre com brânquias) e cavidade bucal 3D que abre/fecha",
      "Preserva fielmente o conflito original da malha em 4 colunas (zig-zag nas nadadeiras)"
    ],
    path: "versions/v7/v7.0/index.html"
  },
  {
    id: "v7.1",
    major: "v7",
    shortLabel: "v7.1",
    date: "27 Nov 2026",
    time: "18:00",
    title: "Harmonia Total: Volume 3D + Onda Fluida",
    tags: ["Marco", "Onda 13 Cols", "Bio-Fourier"],
    summary:
      "Harmonia completa entre anatomia 3D e fluidez mobuliforme: filtro passa-baixa espacial + hidrodinâmica de 13 colunas eliminando o zig-zag a 60 FPS, mais preset salvo do céu Espelho Estrelado (v1) no painel de Atmosfera.",
    changes: [
      "Malha fluida de 13 colunas + UV simétrica 0,500 devolvendo o movimento de onda contínua",
      "Volume biológico 3D, 5 brânquias ventrais, abertura esporádica da boca e manobras 3D intactos",
      "Céu 'Espelho Estrelado (v1)' salvo como opção permanente em Atmosfera MilkDrop → Céu Procedural"
    ],
    path: "versions/v7/v7.1/index.html"
  },

  // ===================== v8 — 28–30 Nov 2026 (v8.0 -> v8.2) =====================
  {
    id: "v8.0",
    major: "v8",
    shortLabel: "v8.0",
    date: "28 Nov 2026",
    time: "23:15",
    title: "Motor Otimizado: Sky Dome Vivo, Hibernação & 0.5×",
    tags: ["Marco", "WebGL2", "Performance"],
    summary:
      "Reconstrução do pipeline gráfico mantendo 100% da beleza visual para qualquer hardware: Sky Dome vivo estilo MilkDrop (reflexo em 1 leitura), shaders separados Superfície/Submerso com hibernação (6 s), early-out de splashes/PDE, volumetria 0.5× alternável (tecla R) e primeiro porte nativo Rust.",
    changes: [
      "Sky Dome híbrido vivo (1024×512) elimina 5× recálculo do céu na água, peixe e splashes",
      "Shaders separados Superfície vs. Submerso + hibernação de 6 s de PDE/óleo/domínio inativo",
      "Nuvens e god-rays em meia resolução (0.5× vs 1.0× na tecla R) + servidor HTTP/1.1 keep-alive"
    ],
    path: "versions/v8/v8.0/index.html"
  },
  {
    id: "v8.1",
    major: "v8",
    shortLabel: "v8.1",
    date: "29 Nov 2026",
    time: "22:05",
    title: "Ondas 3D Reais, Vento, Física de Água & Controle 2.4GHz",
    tags: ["Marco", "Nativo Rust", "Ondas 3D"],
    summary:
      "Evolução física do oceano no porte nativo (StarSwimming.exe): heightfield 3D trocoidal sincronizado CPU+GPU (0 m a 1,5 m em V), vento influenciando água e voo, splash Ricker esculpido na superfície com gotículas 3D, carga de salto Níveis 1–5 (Tempo da Parábola), controle 2.4GHz (RT/LT) e bancada MantaLab.",
    changes: [
      "Motor oceânico CPU+GPU (ocean.rs): Sem Vento (0 m), Brisa (15 cm), Moderado (45 cm), Ondas (1,5 m) e Auto",
      "Splash Ricker (cratera/coroa/jato Worthington) esculpido na própria onda + gotículas 3D esféricas",
      "Carga de salto Níveis 1–5 + Tempo da Parábola (fim do voo infinito) e controle 2.4GHz / XInput (RT/LT)"
    ],
    path: "versions/v8/v8.1/index.html"
  },
  {
    id: "v8.2",
    major: "v8",
    shortLabel: "v8.2",
    date: "30 Nov 2026",
    time: "07:05",
    title: "3 Domínios (Abismo/Espelho/Céu) & Hop-Hop Dedicado (Atual)",
    tags: ["Marco", "Nativo Rust", "Atual"],
    summary:
      "Arquitetura de 3 domínios (Abismo / Espelho / Céu) eliminando quedas de FPS nas transições e quiques: ondas 100% algébricas (zero pow()), uHeroSplash[2] pré-filtrado, benchmark síncrono real de GPU (418 FPS em 720p / 250 FPS em 1080p na Iris Xe) e Hop-Hop exclusivo em W/^ (até 6 quiques) separado do voo em Espaço/RT.",
    changes: [
      "Domínio intermediário Espelho d'Água com raymarching dedicado e ondas algébricas sem pow()",
      "Hop-Hop exclusivo segurando W / ^ (até 6 quiques, cancelamento instantâneo ao soltar) e 0 quiques ao pousar de voo",
      "Benchmark corrigido com GL_TIME_ELAPSED + glFinish e tecla U para alternar VSync + tempo de GPU ao vivo"
    ],
    path: "versions/v8/v8.2/index.html"
  }
];

export const LATEST_VERSION_ID = GAME_VERSIONS[GAME_VERSIONS.length - 1].id;
export const LATEST_WEB_VERSION_ID = "v8.0";

export function getVersionById(id) {
  return GAME_VERSIONS.find((v) => v.id === id) || GAME_VERSIONS[GAME_VERSIONS.length - 1];
}

export function getVersionsByMajor(major) {
  return GAME_VERSIONS.filter((v) => v.major === major);
}
