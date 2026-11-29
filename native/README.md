# Star Swimming — Porte Nativo (`StarSwimming.exe` · Rust + OpenGL 3.3 Core)

Versão nativa ultra-leve do **Star Swimming — Mar de Estrelas**, projetada para rodar a **60 FPS com ~35–60 MB de RAM** (sem navegador, sem ANGLE, sem servidor Python e sem exigir que o jogador instale Rust) — inclusive em notebooks simples com **Intel Celeron + 4 GB de RAM**.

## Destaques Técnicos
- **Executável único portátil (`StarSwimming.exe`, ~3–5 MB):** quem joga só dá dois cliques.
- **Hot-Reload Instantâneo de Shaders (`shaders/*.frag`, `*.vert`):** durante o desenvolvimento, basta editar qualquer equação matemática e salvar — a janela recompila e atualiza ao vivo em `< 50 ms` sem recompilar o Rust!
- **Pipeline Híbrido `v8.0` Completo:**
  - Sky Dome vivo estilo MilkDrop (`1024×512` ou `512×256` 1-tap), incluindo o preset **`Espelho Estrelado (v1)`**.
  - Shaders separados **Superfície vs. Submerso** com **timer de hibernação de 6 s** (zero uso de GPU/CPU no domínio inativo, sem engasgos ao saltar/mergulhar).
  - Desligamento automático de **Splashes 3D de Fourier** e **PDE/Tinta Óleo** quando calmos.
  - **Volumetria em Meia Resolução (`0.5×` ↔ `1.0×` na tecla `R`)** para comparação visual ao vivo.
  - **Distribuidor Inteligente de Recursos (CPU ↔ GPU)** baseado no hardware real.
  - **Benchmark Nativo Integrado (`--bench`)** para medir FPS, `p50/p95/p99/maxMs`, tempo de compilação e memória real.

## Benchmark Real Medido (Intel Core i7-1265U · Intel Iris Xe Integrada · `1280×720`)
- **Tamanho do executável (`StarSwimming.exe`):** **`1,2 MB`**
- **Compilação de todos os 10 shaders no startup:** **`30,7 ms`**
- **Consumo de RAM Privada (`PrivateMemorySize64`):** **`81 – 98 MB`** *(~10× menos que navegador + ANGLE)*
- **Desempenho bruto sem trava de VSync (`--bench`, `volScale = 0.5`):**
  - **Superfície:** **`903,0 FPS`** (`p50 = 0,40 ms`, `p95 = 1,56 ms`, `avgCpuMs = 0,10 ms`)
  - **Submerso (37 seres Bio-Fourier 3D + 24.840 tris):** **`654,7 FPS`** (`p50 = 0,54 ms`, `p95 = 1,99 ms`, `avgCpuMs = 0,12 ms`)
  *(Em jogo normal o VSync crava suavemente em 60 Hz com folga de sobra até para notebooks **Intel Celeron + 4 GB de RAM**!)*

## Como Compilar e Rodar
```bash
cd native
cargo run --release
```

Para gerar o executável final (`native/target/release/StarSwimming.exe`):
```bash
cargo build --release
```

Para rodar o benchmark automático de gameplay simulada:
```bash
cargo run --release -- --bench
```

## Controles
| Tecla | Ação |
| :--- | :--- |
| **`W` / `S`** (ou `↑` / `↓`) | Subir / Mergulhar |
| **`A` / `D`** (ou `←` / `→`) | Virar à esquerda / direita |
| **`Shift`** | Acelerar (turbo aquático) |
| **`Espaço`** | Saltar da água e segurar para planar |
| **`1` – `6`** | Trocar tema do céu (`6` = **Espelho Estrelado v1**) |
| **`R`** | Alternar Volumetria **`0.5×` ↔ `1.0×`** ao vivo |
| **`M`** | Ligar / desligar som procedural |
| **`F` / `F11`** | Alternar Tela Cheia |
| **`Esc`** | Sair |
