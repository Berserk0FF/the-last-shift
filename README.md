# THE LAST SHIFT — Hospital Santa Helena

Jogo **Survival Horror 3D em primeira pessoa** construído com **TypeScript + Three.js (WebGL2) + Web Audio API 3D espacial + Vite**, com suporte nativo a **controles mobile touch**, **teclado/mouse** e **controles Bluetooth (Gamepad API)**, pronto para empacotamento em **Android e iOS** via Capacitor ou PWA.

> **Nota técnica:** Este ambiente de desenvolvimento não possui os editores Unity/Unreal/Godot instalados. Em vez de entregar scripts C# não compiláveis ou apenas documentação conceitual, todo o *vertical slice* foi construído, compilado, testado e executado de verdade em **Three.js + WebGL2**, mantendo a arquitetura modular idêntica à solicitada (pronta para evolução contínua ou porte futuro).

---

## O que está implementado e operacional

### Sistemas Principais (`src/game/`)

| Módulo | Arquivo | Funcionalidades |
|---|---|---|
| **GameManager** | `src/game/core/GameManager.ts` | Loop principal, máquina de estados (`menu`, `playing`, `paused`, `inventory`, `document`, `keypad`, `hiding`, `dying`, `gameover`, `victory`), checkpoints, autosave a cada 45s e eventos de progressão. |
| **SaveSystem** | `src/game/core/SaveSystem.ts` | Persistência em `localStorage` para progresso, inventário, documentos lidos, portas abertas/destrancadas, energia restaurada, posição/bateria e configurações do jogador. |
| **AudioManager** | `src/game/core/AudioManager.ts` | Áudio 3D espacial via Web Audio API (`PannerNode` HRTF): drone ambiental, estalos metálicos distantes, respiração 3D da criatura, passos direcionais, batimento cardíaco dinâmico, trilha de tensão/perseguição e SFX (lanterna, portas, armários, disjuntor, teclado, morte). |
| **LightingSystem** | `src/game/core/LightingSystem.ts` | Lâmpadas fluorescentes piscando, luzes de emergência vermelhas/verdes, partículas de poeira, transição de energia parcial → restaurada, lanterna `SpotLight` com drenagem gradual de bateria e falhas com carga baixa (< 22%), além de presets **Baixa / Média / Alta**. |
| **TextureFactory** | `src/game/world/TextureFactory.ts` | Texturas PBR procedurais 100% originais via Canvas (pisos manchados/rachados, paredes de hospital descascando, teto acústico, portas de madeira/aço/saída, armários com venezianas, placas, manchas e inscrições). |
| **HospitalLevel** | `src/game/world/HospitalLevel.ts` | Mapa 3D interconectado com **Recepção**, **Corredor Principal (Oeste/Central/Leste)**, **Sala Administrativa**, **Enfermaria/Farmácia** (com rota em loop), **Sala de Energia**, **Arquivo Médico** (com janela de vidro reforçado) e **Saída de Emergência**. Inclui 6 portas animadas, 4 armários de esconderijo, painel elétrico, teclado numérico, 11 itens/documentos e grafo de navegação (`navNodes`). |
| **PlayerController** | `src/game/player/PlayerController.ts` | Movimentação livre com deslizamento suave em colisões AABB, corrida com fôlego, agachamento silencioso, esconderijo em armários, emissão de ruídos para a IA e suporte a teclado, touch e Gamepad Bluetooth. |
| **CameraController** | `src/game/player/CameraController.ts` | Oscilação natural ao caminhar/correr/agachar, respiração sutil em repouso, kick de FOV em perseguição, interpolação de altura ao agachar e tremor por proximidade do perigo. |
| **InteractionSystem** | `src/game/systems/InteractionSystem.ts` | Detecção por mira/proximidade com prompts contextuais em português para portas, itens, documentos, armários, painel elétrico e teclado de saída. |
| **InventorySystem** | `src/game/systems/InventorySystem.ts` | Limite de **8 slots** para itens utilitários (chaves, fusível, cartão, baterias consumíveis) e arquivo separado ilimitado para documentos/prontuários. |
| **MissionSystem** | `src/game/systems/MissionSystem.ts` | Progressão em 5 objetivos do Capítulo I: Recepção → Sala Administrativa → Restaurar Energia → Dossiê Lúmina → Escapar do Hospital. |
| **EnemyAI** | `src/game/ai/EnemyAI.ts` | Modelo 3D original (**Paciente 042**, ~2,35 m, magro, postura curvada, avental hospitalar rasgado, cabeça deformada com tremor) + IA com **6 estados**: `patrol`, `suspicious`, `investigate`, `chase`, `search`, `return`. Usa *pathfinding* em grafo (BFS) e *raycast* linha-de-visão AABB, reagindo à lanterna, agachamento, ruídos e esconderijos. |
| **UIManager** | `src/game/ui/UIManager.ts` | Menu inicial sobre câmera 3D ao vivo na Recepção, HUD minimalista, menu de pausa, inventário, leitor de documentos em papel, teclado numérico (`4719`), configurações completas, créditos, Game Over, tela de Vitória e controles mobile virtuais. |
| **i18n** | `src/game/i18n/ptBR.ts` / `en.ts` | Português brasileiro completo e estrutura preparada para inglês. |

---

## Como Executar e Testar

```bash
cd /home/antigravity/the-last-shift
npm install
npm run typecheck
npm run build
npm test
npm run dev
```

### Controles
- **Desktop:** `WASD` mover · `Mouse` olhar (clique na tela para travar ou arraste) · `Shift` correr · `C` agachar · `F` lanterna · `E` interagir · `Tab`/`I` inventário · `Esc` pausa.
- **Mobile (Touch):** Joystick virtual à esquerda, área direita para girar câmera, botões de Lanterna, Interagir (`E`), Agachar e Correr (configuráveis em *Configurações*).
- **Gamepad Bluetooth:** Analógico esquerdo move, analógico direito gira a câmera.

---

## Passo a passo de Progressão (Vertical Slice)
1. **Recepção:** Examine a *Ordem de Inspeção Noturna* no balcão e pegue a **Chave Administrativa** no carrinho de triagem à esquerda.
2. **Sala Administrativa (Corredor Oeste):** Destranque a porta, leia o *Prontuário #042* e colete o **Fusível Industrial**.
3. **Sala de Energia (Ala Norte):** Insira o fusível no painel elétrico para religar a iluminação e destravar a trava elétrica do Arquivo Médico *(alerta a criatura!)*.
4. **Enfermaria / Farmácia (Noroeste):** Colete o **Cartão de Acesso — Arquivo** (e use os armários/loop se for perseguido).
5. **Arquivo Médico (Nordeste):** Entre com o cartão, leia o **Dossiê Confidencial: Projeto Lúmina** para descobrir o código **`4719`**.
6. **Saída de Emergência (Sudeste):** Digite **`4719`** no teclado de segurança e escape.

---

## Empacotamento Mobile (Android / iOS)

O projeto gera um bundle estático otimizado em `dist/` (`base: './'`). Para gerar APK/AAB (Android) ou projeto Xcode (iOS):

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap init "THE LAST SHIFT" com.santahelena.thelastshift --web-dir dist
npm run build
npx cap add android
npx cap add ios
npx cap sync
npx cap open android # Android Studio -> Build APK/AAB
npx cap open ios     # Xcode (macOS) -> Archive/IPA
```

## Próximas Expansões Planejadas
- **Novos setores:** Centro cirúrgico, necrotério, refeitório, banheiros e subsolo completo.
- **Áudios e vozes gravadas:** Fitas de áudio reproduzíveis (além da transcrição).
- **Modelos 3D detalhados (GLTF/DRACO):** Substituição opcional de mobília procedural por *meshes* esculpidos mantendo os mesmos colisores.
- **Tradução completa para inglês:** Preenchimento integral de `src/game/i18n/en.ts`.
- **Animações de mãos/lanterna em primeira pessoa:** Braço em viewmodel reagindo à abertura de portas e coleta de itens.
