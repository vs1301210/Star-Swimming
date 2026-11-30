# Era v8 — Pipeline Híbrido, Ondas 3D Reais & Arquitetura de 3 Domínios

**Data:** 28 – 30 Nov 2026  
**Builds nesta pasta:** 3 (`v8.0` WebGL2 jogável + `v8.1` e `v8.2` Porte Nativo Rust + OpenGL 3.3 Core em [`native/`](../../native/))

| Subversão | Data / Hora | Motor | Resumo |
| :--- | :--- | :--- | :--- |
| [`v8.0`](v8.0/) | 28 Nov · 23:15 | WebGL2 + Nativo Rust | Sky Dome vivo estilo MilkDrop (`1024×512` 1-tap), shaders separados Superfície vs. Submerso, hibernação de 6 s, `early-out` de splashes, volumetria `0.5×` (`R`) e primeiro porte nativo `StarSwimming.exe`. |
| [`v8.1`](v8.1/) | 29 Nov · 22:05 | Nativo Rust (GL 3.3) | **Ondas 3D Reais, Vento & Física de Água:** motor oceânico CPU+GPU (`Sem Vento 0 m` → `Ondas 1,5 m`), heightfield 3D trocoidal com `gl_FragDepth`, splash Ricker esculpido na superfície + gotículas 3D esféricas instanciadas, carga de salto Níveis 1–5 com **Tempo da Parábola**, controle 2.4GHz / XInput (`RT`/`LT`) e bancada anatômica `MantaLab.exe`. |
| [`v8.2`](v8.2/) | 30 Nov · 07:05 | Nativo Rust (GL 3.3) | **Arquitetura de 3 Domínios & Hop-Hop Dedicado:** separação `Abismo` / `Espelho` / `Céu`, ondas algébricas sem `pow()`, `uHeroSplash[2]` pré-filtrado, benchmark real via `GL_TIME_ELAPSED + glFinish` (**`250–501 FPS` reais** em 720p/1080p na Intel Iris Xe, `U` para VSync ao vivo) e **Hop-Hop** exclusivo em `W`/`^` (até 6 quiques) separado do **Impulso de Voo** (`Espaço`/`RT`). |

Para explorar toda a linha do tempo interativa (`v1.0` a `v8.2`), inicie `python server.py` na raiz do projeto e abra `http://127.0.0.1:8765/`. Para jogar a `v8.2` nativa com 100% de física de ondas e controle 2.4GHz, execute `native\target\release\StarSwimming.exe`.
