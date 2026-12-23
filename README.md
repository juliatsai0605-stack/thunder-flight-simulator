# 雷雨飛行模擬器

家裡電腦上的 AI 用一個晚上做出來的 3D 飛機小遊戲。

我只給它一句話：「你可以設計一個小飛機的 3D雷霆小飛機的遊戲嗎？模擬飛機的遊戲。」中間卡住時按過一次繼續，其他都是它自己寫的，我沒有改過程式。

## 怎麼玩

**[點這裡直接玩](https://juliatsai0605-stack.github.io/thunder-flight-simulator/)**，按「開始飛行」。需要鍵盤，手機不能玩。

想放在自己電腦裡玩，就下載整個資料夾，用瀏覽器打開 `index.html`。

| 按鍵 | 動作 |
|---|---|
| W／↑ | 拉升 |
| S／↓ | 俯衝 |
| A／←、D／→ | 左滾、右滾 |
| Shift | 加速 |
| R | 重新開始 |
| Esc | 暫停 |
| M | 靜音 |

畫面有閃電閃光，對閃光敏感的人請不要玩。

## 用什麼做的

- 模型：[Inkling 2 Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini)（[壓縮版](https://huggingface.co/unsloth/Inkling-2-Mini-GGUF)）
- 工具：[LM Studio](https://lmstudio.ai)、[OpenCode](https://opencode.ai)
- 3D 函式庫：[Three.js](https://github.com/mrdoob/three.js)，MIT 授權
- 製作日期：2026 年 12 月 1 日至 2 日
