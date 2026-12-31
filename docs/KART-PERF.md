# 卡丁車效能：量法與前後數字（2026-11-20，`feat/kart-perf-replay`）

擁有者 2026-11-20：「繼續開發」。卡丁車 chunk 約 425／600 kB；#104 電競畫風之後中畫質慢了 6–11%；之後又加了技術賽道場景（#115）、夜間車燈（#117）、17＋3 台車與變身、14 種道具特效。朋友多半用手機玩，實機幀數沒量過。這份文件記**怎麼量**、**量到什麼**、**改了什麼**，之後再改畫面時照同樣的方法量前後。

## 1. 量法

- **腳本**：`scripts/kart-fps.mjs`。開真的頁面（`/kart?autopilot`），選單開一場**電腦車道具賽**（7 台電腦車、困難、3 圈），玩家用測試自動駕駛；`--warmup` 秒後開始數，數 `--seconds` 秒。**不鎖幀**（`--disable-frame-rate-limit --disable-gpu-vsync`），所以 fps 是「這台機器最多畫多快」，用來比前後，不是手機的實際幀數。
  - `--track all`：12 張內建賽道；`--screens desktop,phone,small`：1280×720@1、手機橫向 844×390@3、小手機 667×375@2；`--qualities low,medium,high`；`--json out.json` 存每一列。
  - 每列：fps、**平均每幀 draw calls 與三角形**（整個數的區間平均，含陰影與後處理的每一個 pass）、GPU 上的 geometries／textures／programs、實際的 pixel ratio、**每幀 JS 時間**（`requestAnimationFrame` 回呼從頭到尾，含物理、電腦車、畫面的 CPU 端）、JS heap。
- **頁面上的數字**：`window.__kartSpike.render`（最近一幀，0.5 秒更新：calls、triangles、geometries、textures、programs、pixelRatio）、`jsMs`（平滑後的每幀 JS ms）、`totals`（累計的幀數、calls、triangles、JS ms，腳本拿區間差）。`Scene.ts` 把 `renderer.info.autoReset` 關掉，每幀開頭自己歸零，所以陰影、bloom 的每個 pass 都算到。
- **找成本**：Chrome DevTools 的 Performance 錄 5 秒（或 CDP `Profiler`，`vite build --minify false` 看得到函式名）；draw call 的分類是暫時把 `renderer.renderBufferDirect` 包起來，照物件所屬的最上層群組與材質種類計數（這次的一次性分析，沒有留在程式裡）。
- **前後對照**：「前」是 `main` 的 `9b97c01` 只加上量測用的計數（`git archive` 到別的資料夾建置），「後」是這個分支；兩個建置用同一個靜態伺服器輪流量，同一台機器（Intel UHD Graphics 770 內顯，ANGLE D3D11）。**這台機器同時有別的工作在跑，fps 的絕對值會飄 ±20%**；draw calls、三角形、geometries 不受影響，比較可靠。

```bash
npm run build && node scripts/kart-fps.mjs --base http://localhost:<port> \
  --qualities low,medium --screens phone --track all --warmup 5 --seconds 8 --json after.json
```

## 2. 量到的成本（優化前，手機 844×390@3、中畫質、河濱）

| 項目 | 每幀 | 說明 |
| --- | --- | --- |
| 粒子（煙、火花、噴射的火） | **約 370 個 draw call** | 每一顆都是一個 three.js `Sprite`，一顆一個 draw call；8 台車的池子共 1,358 個 Sprite 掛在場景上，每幀都要走一遍矩陣更新 |
| 每台車 | **52–73 個 draw call** | `flatten` 只合併「同一個材質」的零件；每台車約 20 個材質（`colour()` 每次都新建一個），變身的每個鉸鏈、車手的每個關節是各自的群組，乘起來 |
| 自己車的陰影 | 59 個 draw call | 陰影 pass 把車的每個零件再畫一次 |
| 賽道 | 73＋陰影 32 | 本來就大量用 InstancedMesh，這次不動 |
| JS | 每幀 8–11 ms（低畫質 7–8 ms） | 前幾名：Sprite 與零件的 `updateMatrixWorld`、three.js 的每個 draw call 成本（`setProgram`、uniforms、VAO 綁定）、物理的 `collideWalls`（8 台車 × 每步全部牆面） |
| 場景物件 | 2,191 個 | 其中 1,358 個是 Sprite |

中畫質的 GPU 成本主要在後處理（HDR 半浮點緩衝 4× MSAA、bloom 4 層）與 1.5 倍解析度；低畫質是 CPU（draw calls 與 JS）卡住。

## 3. 做了什麼（照投報率）

1. **粒子合批**（`src/kart/art/particles.ts`）：一個 instanced 四邊形，一批一個 draw call，每顆粒子是一個 instance（中心、大小、顏色、透明度、旋轉）。shader 照 three.js 的 Sprite（同樣面向鏡頭、同樣的大小、霧、色彩空間、tone mapping），所以**畫面不變**。每台車兩批（煙：一般混色；火花與噴射的火：加法混色），撞擊特效（`hitArt.ts`）兩批（星星、光暈）。同顏色的煙在一般混色下前後順序不影響結果（數學上對稱），所以不用排序。**粒子 370 → 最多 16 個 draw call，場景物件 2,191 → 約 680。**
2. **車的烤漆合併**（`kartParts.ts` 的 `createPaintMaterial`、`flatten(…, paint)`）：每種「烤漆」（`colour()` 做的標準材質、碳纖維）記下自己的顏色、粗糙度、金屬度、自發光、環境反射強度、有沒有碳纖維紋，寫進合併後幾何的**頂點屬性**；一個群組裡所有的烤漆合成**一個** mesh、用一個共用材質，shader 是 three.js 自己的 `MeshStandardMaterial`，只把那幾個值從 uniform 改讀頂點（`onBeforeCompile`）。光照、反射、碳纖維紋一模一樣。**每台車 52–73 → 27–46 個 draw call。**
3. **遠處的車用簡化版**（`KartModel.detail(far)`）：別的車在建的時候多做一份「靜止的自己」（變身關、開各一份），所有零件按材質合併成幾個 mesh，掛在底盤上（所以還是會浮動、壓彎、抬頭）；離鏡頭超過 22／32／45 m（低／中／高，±2 m 的緩衝）就換成這份。差別只有車手的手和頭不動、變身瞬間切換，在那個距離是一兩個像素。**遠處每台車約 10–12 個 draw call。**
4. **自己的車的陰影用替身**：同樣合併成**一個** mesh（只有位置，關、開各一份），不寫顏色也不寫深度，只投影子；零件本身不投影子。**陰影 59 → 1 個 draw call**（主畫面多 1 個不寫任何東西的 draw）。
5. **撞牆檢查先看外框**（`shared/kart/walls.ts`）：每面牆的外框算一次（每份牆的陣列一次），車離外框超過半徑＋1 mm 就跳過那面牆，不算最近點。被跳過的牆在原本的算法裡也一定不會推車（距離 ≥ 半徑），**結果逐位元相同**（`flatGolden`、`branchGolden` 不變）；8 台車 × 每步幾百面牆的計算大多省掉。
6. **動態解析度**（`src/kart/resolution.ts`）：每秒算一次平均幀數；低於 50 就把 pixel ratio 降一級（×0.85，最低是該畫質的 60%），之後 30 秒內不再升回那一級；連續 4 秒 ≥ 57 才升一級。跟得上的機器永遠停在該畫質原本的解析度（**高畫質在好機器上一個像素都不會少**）；處理器畫圖（瀏覽器測試）時不啟用。目前的值在 `__kartSpike.render.pixelRatio`。

沒有做的（評估過）：

- **每幀零配置**：GC 在 profile 裡只佔約 1%，這次不動；粒子與牆檢查已經不再每幀建物件。
- **後處理按畫質關**：低畫質本來就沒有後處理；中畫質的 bloom 是 #104 的畫風本身，關掉就回到 #104 之前的樣子，所以改用動態解析度保幀數。
- **把賽道場景、車款模型、音樂拆成 lazy chunk**：見 §5。

## 4. 前後數字

（「前」＝`main` `9b97c01`＋計數；「後」＝這個分支。7 台電腦車、道具賽、熱身 5 秒後數 8 秒；fps 不鎖幀。）

### 4.1 手機橫向 844×390@3，12 張賽道

| 畫面 | 賽道 | 畫質 | fps 前 → 後 | draw calls 前 → 後 | 三角形 前 → 後 | geometries 前 → 後 | JS ms/幀 前 → 後 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 844x390@3 | riverside | low | 67 → 133 | 697 → 271 | 148k → 145k | 579 → 535 | 10.2 → 4.8 |
| 844x390@3 | riverside | medium | 46 → 79 | 795 → 318 | 217k → 220k | 574 → 533 | 14.8 → 8.4 |
| 844x390@3 | harbour | low | 83 → 136 | 537 → 289 | 153k → 154k | 620 → 509 | 7.9 → 4.7 |
| 844x390@3 | harbour | medium | 48 → 82 | 751 → 389 | 279k → 280k | 628 → 520 | 14.5 → 8.8 |
| 844x390@3 | tamkang | low | 62 → 127 | 700 → 284 | 215k → 213k | 596 → 545 | 10.6 → 5.1 |
| 844x390@3 | tamkang | medium | 40 → 84 | 845 → 346 | 325k → 328k | 657 → 566 | 16.7 → 8.1 |
| 844x390@3 | oldstreet | low | 68 → 133 | 635 → 312 | 150k → 148k | 702 → 603 | 9.6 → 4.8 |
| 844x390@3 | oldstreet | medium | 53 → 79 | 643 → 398 | 248k → 256k | 715 → 646 | 12.6 → 8.8 |
| 844x390@3 | guanyin | low | 76 → 142 | 574 → 241 | 144k → 146k | 567 → 498 | 8.6 → 4.4 |
| 844x390@3 | guanyin | medium | 46 → 87 | 685 → 300 | 209k → 217k | 576 → 534 | 14.4 → 7.7 |
| 844x390@3 | mangrove | low | 78 → 126 | 776 → 263 | 153k → 156k | 548 → 547 | 9.1 → 5.0 |
| 844x390@3 | mangrove | medium | 51 → 77 | 958 → 314 | 283k → 285k | 597 → 541 | 13.6 → 8.8 |
| 844x390@3 | fort | low | 80 → 130 | 694 → 267 | 146k → 149k | 561 → 544 | 8.9 → 5.1 |
| 844x390@3 | fort | medium | 57 → 70 | 761 → 297 | 220k → 226k | 584 → 558 | 12.3 → 9.7 |
| 844x390@3 | danhai | low | 80 → 107 | 694 → 280 | 130k → 130k | 620 → 620 | 8.5 → 5.8 |
| 844x390@3 | danhai | medium | 51 → 62 | 810 → 352 | 225k → 227k | 657 → 638 | 13.3 → 10.3 |
| 844x390@3 | datun | low | 78 → 116 | 696 → 247 | 184k → 183k | 556 → 531 | 8.6 → 5.3 |
| 844x390@3 | datun | medium | 50 → 74 | 799 → 284 | 282k → 286k | 555 → 533 | 13.5 → 8.7 |
| 844x390@3 | wharf | low | 69 → 100 | 633 → 243 | 159k → 161k | 573 → 530 | 9.4 → 6.0 |
| 844x390@3 | wharf | medium | 47 → 62 | 776 → 315 | 243k → 244k | 608 → 564 | 13.5 → 10.2 |
| 844x390@3 | lanes | low | 56 → 113 | 817 → 256 | 169k → 170k | 593 → 553 | 12.0 → 5.5 |
| 844x390@3 | lanes | medium | 51 → 74 | 899 → 309 | 259k → 261k | 580 → 545 | 13.6 → 8.9 |
| 844x390@3 | works | low | 58 → 90 | 709 → 296 | 172k → 170k | 592 → 545 | 11.0 → 7.1 |
| 844x390@3 | works | medium | 45 → 64 | 785 → 337 | 249k → 255k | 593 → 527 | 13.8 → 10.0 |
| **平均** | 手機 × 12 張 | low | 71 → 121 | 680 → 271 | | | 9.5 → 5.3 |
| **平均** | 手機 × 12 張 | medium | 49 → 74 | 792 → 330 | | | 13.9 → 9.0 |

### 4.2 小手機 667×375@2 與桌機 1280×720，三張代表賽道、三種畫質

| 畫面 | 賽道 | 畫質 | fps 前 → 後 | draw calls 前 → 後 | 三角形 前 → 後 | geometries 前 → 後 | JS ms/幀 前 → 後 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 667x375@2 | riverside | low | 76 → 180 | 625 → 248 | 143k → 142k | 564 → 506 | 8.9 → 3.6 |
| 667x375@2 | riverside | medium | 57 → 104 | 727 → 321 | 215k → 218k | 571 → 539 | 11.8 → 6.5 |
| 667x375@2 | riverside | high | 44 → 75 | 848 → 333 | 234k → 233k | 624 → 536 | 15.4 → 9.0 |
| 667x375@2 | oldstreet | low | 84 → 161 | 564 → 335 | 147k → 149k | 680 → 569 | 7.8 → 4.0 |
| 667x375@2 | oldstreet | medium | 56 → 101 | 785 → 343 | 251k → 249k | 743 → 616 | 12.1 → 6.6 |
| 667x375@2 | oldstreet | high | 54 → 69 | 728 → 412 | 293k → 297k | 706 → 616 | 12.4 → 10.2 |
| 667x375@2 | works | low | 106 → 124 | 574 → 297 | 166k → 170k | 579 → 577 | 6.3 → 5.2 |
| 667x375@2 | works | medium | 58 → 82 | 712 → 361 | 249k → 256k | 583 → 576 | 11.5 → 7.9 |
| 667x375@2 | works | high | 45 → 62 | 814 → 372 | 269k → 269k | 615 → 474 | 14.3 → 10.2 |
| 1280x720@1 | riverside | low | 85 → 147 | 633 → 248 | 145k → 147k | 557 → 512 | 8.1 → 4.4 |
| 1280x720@1 | riverside | medium | 56 → 82 | 721 → 327 | 214k → 221k | 580 → 545 | 12.1 → 8.2 |
| 1280x720@1 | riverside | high | 70 → 71 | 736 → 328 | 231k → 235k | 564 → 536 | 9.9 → 9.6 |
| 1280x720@1 | oldstreet | low | 94 → 149 | 457 → 304 | 141k → 148k | 688 → 580 | 6.9 → 4.4 |
| 1280x720@1 | oldstreet | medium | 60 → 74 | 519 → 372 | 237k → 258k | 711 → 587 | 11.0 → 8.7 |
| 1280x720@1 | oldstreet | high | 53 → 68 | 760 → 385 | 296k → 295k | 757 → 631 | 13.1 → 9.8 |
| 1280x720@1 | works | low | 67 → 104 | 725 → 273 | 168k → 168k | 602 → 533 | 9.7 → 6.0 |
| 1280x720@1 | works | medium | 51 → 66 | 782 → 352 | 250k → 251k | 582 → 494 | 12.6 → 10.0 |
| 1280x720@1 | works | high | 41 → 76 | 761 → 390 | 267k → 273k | 575 → 477 | 15.2 → 8.9 |
| **平均** | 2 種畫面 × 3 張 | low | 85 → 144 | 596 → 284 | | | 7.9 → 4.6 |
| **平均** | 2 種畫面 × 3 張 | medium | 56 → 85 | 708 → 346 | | | 11.9 → 8.0 |
| **平均** | 2 種畫面 × 3 張 | high | 51 → 70 | 774 → 370 | | | 13.4 → 9.6 |

## 5. chunk

`npm run budget -- --chunks`（gzip）：

| | 前（`9b97c01`） | 後 |
| --- | --- | --- |
| 卡丁車全部 lazy chunk 合計（預算 600 kB） | 425.7 kB | 434.2 kB |
| 其中進比賽一定載的 `kartModel`（three.js＋模型＋賽道場景）＋`Scene` | 163.3＋54.4 kB | 164.7＋55.5 kB |
| 房間的卡丁車首屏 `KartScreen`（預算 150 kB） | 145.3 kB | 145.8 kB |

多的 8.5 kB 是粒子合批、遠處車、動態解析度（約 2.5 kB，進比賽就載），以及重播檔（`ReplayShare` 1.0 kB、`/kart/replay` 1.9 kB、`replayBlob`／`replayFile` 的驗證，都只在用到時才載）。房間首屏只多了 0.5 kB：重播的打包與驗證放在 `replayBlob.ts`、字串放在 `i18n.replayFile.ts`，首屏只錄不打包，所以不帶它們；`ITEM_IDS` 搬到 `itemIds.ts`，驗證不必連帶載入道具規則與賽道。

**拆 lazy chunk 的評估**（各檔單獨 minify＋gzip 的大小）：

| 候選 | 大小 | 結論 |
| --- | --- | --- |
| 各賽道專屬場景（tamkangArt 6.0、harbourArt 5.9、oldStreetArt 3.8、localArt＋localPlan 4.8、worksArt 2.8、lanesArt 2.7、festival 2.6、wharfArt 2.5、skillKit／skillWalls／skillCues 7.3、cornerArt 1.8） | 合計約 40 kB（同一個 chunk 裡壓縮後約 30 kB） | **2026-11-21 做了，見 §7**。當時的評估：值得，但這次不做。一場比賽只用到其中一兩個，可省進比賽首屏約 25 kB（約 kartModel＋Scene 的 11%）。要先把 `createKartScene` 改成非同步（或每個入口先 `await` 載入賽道場景）：入口有 `startSpikeLoop`（計時賽、電腦車、房間比賽、大獎賽）、`startWatchLoop`（觀戰、重播）、編輯器 3D 預覽，漏一個就是少了場景。列在 NEXT 當下一步 |
| 車款模型（kartBodies 4.1、moreBodies 3.9、bikeBodies 1.8、itemBodies 1.5） | 約 11 kB | 不拆：一場 8 台車通常橫跨好幾個系列，省不到多少，還多一次往返 |
| 音樂與環境音（songs、sequencer、musicPlayer、ambience） | 約 6 kB，`musicPlayer` 已經是自己的 chunk | 不拆：已經夠小 |
| three.js 本身 | 約 120 kB | 不能拆：第一幀就要 |

## 7. 拆 lazy chunk：建場景改成先載完再建（2026-11-21，`feat/kart-lazy-chunks`）

擁有者 2026-11-21：「繼續開發」。房間的卡丁車首屏 146.4／150 kB 長期黃色警告；之後還有新賽道、新車、新配樂要加。做法與程式的形狀在 `ARCHITECTURE.md` §4.52；這裡記數字。

**房間首屏**（不改行為，只搬模組）：首屏的錄影器 `useRaceRecorder` → `replay.ts` → `shots.ts` 只為了一個 `KART_RADIUS` 就把整個物理（`physics.ts`、`classic.ts`、`walls.ts`，6.5 kB）帶進首屏；`useFinishHold` 只為了 `CELEBRATE_SECONDS` 帶進整個導播（0.8 kB）；`replay.ts` 的 `shotsAt`（只有播放用）帶進投射物的路徑（1.6 kB）。改成 `shared/kart/kartRadius.ts`、`src/kart/race/celebrate.ts`、`shared/kart/replayShots.ts` 三個葉子模組（原本的地方 re-export，物理與 golden 不變）。

**比賽**：引擎（three.js＋場景＋迴圈）、賽道專屬場景（10 張賽道各自的區塊）、車款模型（第一批 6 台跟引擎，另外三個車系各一個 chunk）、配樂（7 首各一個 chunk）都是 lazy chunk，進比賽前在載入畫面一起下載，到齊才建場景。

`npm run build && npm run budget -- --chunks`（gzip，zh-TW）：

| | 前（`a5bb590`） | 後 |
| --- | --- | --- |
| 房間的卡丁車首屏 `KartScreen`（上限 150，警告線 140） | **146.4 kB**（warn） | **137.9 kB**（ok） |
| 單機 `/kart` 首屏（選單；之前三.js 與整個引擎都在裡面） | **456.0 kB** | **226.8 kB**（載入畫面與選單先出來，引擎隨後） |
| `/kart` 開一場河濱計時賽，總共下載 | 456.0 kB | 433.3 kB |
| 房間進比賽總共下載：河濱（沒有專屬場景） | 481.9 kB | 461.4 kB |
| 同上：漁港 | 481.9 kB | 467.0 kB |
| 同上：高架廠區（技術賽道，場景最多） | 481.9 kB | 470.8 kB |
| 同上：紅樹林（四張在地賽道之一） | 481.9 kB | 466.0 kB |
| 卡丁車全部 chunk 合計（上限 600） | 450.0 kB | 474.8 kB |
| chunk 數 | 約 73 | 約 110 |

- 各賽道專屬場景（後）：漁港 5.6、淡江 5.8、老街 3.6、在地四張 2.8＋共用的 plan 1.8、碼頭 5.8、巷弄 5.9、廠區 6.0（後三張共用 skillKit／skillWalls／skillCues）kB；車系：moreBodies 4.0、bikeBodies 1.8、itemBodies 1.5 kB；每首歌約 0.3 kB。
- **合計多了約 25 kB**：拆成多個 chunk 每個都從頭壓縮，共用的字典沒了（平均每多一個 chunk 約 0.6 kB），加上載入器、載入畫面、預先下載約 3 kB。玩家實際下載的只會少：進一場比賽少 11–20 kB，`/kart` 的第一個畫面少一半。three.js 本身用 `vite.config.ts` 的 `codeSplitting.groups` 固定成一個 chunk（`three`）：賽道場景與車系只 import 它的核心類別，打包器原本會把它切成兩塊、多約 1 kB。
- 試過沒用的：把 skillKit／skillWalls／skillCues 與在地賽道的 plan／art 用 `codeSplitting.groups` 各併成一塊——group 預設連相依一起拉，結果把 three.js 整個拉進去（170 kB），不能用。

## 9. 房間首屏回到 135 以下；駕訓班、挑戰、編輯器的字串各自 lazy（2026-11-22，`feat/kart-fixes-budget`）

擁有者 2026-11-22「全照建議」：房間的卡丁車首屏 139.7／140 kB 又貼著警告線。**量過才知道**：#131 說是挑戰的字串併進 `KART_MESSAGES` 造成的，但 `KART_MESSAGES`（`shared/kart/i18n.ts`）從來不在房間首屏（它跟 `RaceView` 一起在首屏之後）；#131 前後首屏 139.0 → 139.7 kB 的 0.7 kB 是打包器重切共用 chunk（`Standings`、`net.ts` 分出來）。首屏裡真正能拿掉的是**錄影器**與**觀戰名次表**：

- 錄影器 `useRaceRecorder` 原本靜態帶進 `replay.ts`（錄影器＋播放的工具函式）、`net.ts`（frame 格式）、`team.ts`：改成首屏只留一個小殼，真正的錄影（`src/kart/watch/raceTape.ts`）是 lazy chunk，掛上就開始下載；到之前收到的 frame 與 view 依序排隊，到了照順序交給它（上限 20 000 筆，下載失敗就這場沒有重播，比賽照常）。比賽本身（three.js）比它大得多也晚得多，所以實際上不會漏錄。
- 觀戰名次表 `Standings`（＋`broadcast.ts`）只在「比賽中、自己沒車、沒開即時觀看」才出現，改成 lazy。

字串的部分照擁有者的建議也做了，省的是 `/kart` 首屏與進比賽要等的字串，不是房間首屏：駕訓班（`i18n.school.ts`）、挑戰（`i18n.challenge.ts`）、賽道編輯器（`i18n.editor.ts`）不再併進 `KART_MESSAGES`，各由自己的 lazy 畫面（`SchoolView`、`ChallengeView`、`EditorPage`）`registerMessages`；選單入口、駕訓班邀請、比賽中的技巧提示、分享賽道連結這幾句搬到 `i18n.menu.ts`（仍併進 `KART_MESSAGES`）。`check-i18n` 的 `KART_PARTS` 逐一比對這三個檔，key 不得和 `KART_MESSAGES` 重複，`shared/kart/i18n.*.ts` 沒併進也沒列進去就擋。

`npm run build && npm run budget -- --chunks`（gzip，zh-TW）：

| | 前（`bdd81cb`） | 後 |
| --- | --- | --- |
| 房間的卡丁車首屏 `KartScreen`（上限 150，警告線 140） | **139.7 kB**（ok，差 0.3 到警告） | **133.6 kB** |
| 　其中錄影器 `useRaceRecorder`＋`replay`＋`net`＋`team` | 4.9 kB | 0.8 kB |
| 　其中 `Standings`＋`broadcast` | 1.9 kB | 0 |
| 單機 `/kart` 首屏（選單） | 234.6 kB | 224.0 kB |
| 　其中卡丁車字串 `shared/kart/i18n.ts` chunk | 25.3 kB | 14.7 kB |
| 房間首屏之後才載的（比賽、觀戰、重播） | 155.1 kB | 151.1 kB |
| 卡丁車全部 chunk 合計（上限 600） | 506.2 kB | 508.9 kB |

## 8. 之後再量

- 改了畫面（新賽道、新車、新特效）就跑一次 §1 的指令，前後各一份 JSON，貼到 PR。看 draw calls 與 JS ms；fps 只在同一台、沒有別的工作時才比。
- **實機**：擁有者手上的手機開 `/kart/spike`，統計面板的 fps、drawing buffer；或接 USB 用 Chrome 的 `chrome://inspect` 看 `__kartSpike.render` 與 `jsMs`。

## 10. 聲音依畫質分級、車身細節（2026-11-22，#145，`feat/kart-wall-slide-landing`）

### 10.1 聲音（#105，`src/kart/audio/tiers.ts`）

WebAudio 的成本在音訊執行緒，手機上和畫面搶 CPU。`AUDIO_TIERS` 照畫質給：

| | 低 | 中 | 高 |
| --- | --- | --- | --- |
| 同時的一次性聲音（撞牆、噴射的爆音、變身、道具） | 4 | 8 | 16 |
| 環境音的持續層（最大聲的幾層） | 1 | 2 | 全部（最多 4） |
| 偶爾的聲音（海鷗、鈴、路過的車、沖床） | 不響 | 有 | 有 |
| 引擎、環境音的參數多久動一次 | 每 3 幀 | 每 2 幀 | 每幀 |
| 引擎的第二支鋸齒波 | 沒有 | 有 | 有 |

超過上限的一次性聲音直接不放（`voiceBudget`，照音訊時鐘算還在響的）；參數本來就是 `setTargetAtTime` 滑過去，每 3 幀動一次聽不出來。低畫質一台車少一個振盪器，河濱的環境音從 2 層變 1 層、鳥叫不排程。觀戰與重播的 `createCuePlayer(quality)` 也照分級。

摩托車的引擎（#108，`kartAudio.ts` 的 `ENGINE_VOICES.bike`）多一個點火脈衝的 LFO 與一個渦輪高音的振盪器（卡丁車沒有），低畫質一樣拿掉第二支鋸齒波。

### 10.2 車身細節（#99，`src/kart/art/bodyDetail.ts`）

低畫質什麼都不載（沒有貼圖、shader 沒有 bump）；中：256 px 的高度圖（面板縫線、螺絲）當 bump map、塗裝貼紙磨損；高：512 px 加刮痕與細顆粒、64 px 的 2/2 斜紋碳纖。一個畫質一張貼圖、整頁共用（所有車都用同一張），GPU 記憶體最多約 0.25 MB。

**量到的成本**（`scripts/kart-fps.mjs`，1280×720@1、河濱、7 台電腦車、正式建置用同一個靜態伺服器輪流量，各兩次；這台機器同時有別的工作，fps 的絕對值會飄）：

| | 中畫質 fps | 高畫質 fps | textures |
| --- | --- | --- | --- |
| 沒有細節（同一份程式把 `BODY_DETAIL` 都改成 off） | 66 / 63 | 58 / 56 | 65–69 |
| 有細節 | 75 / 78 | 73 / 59 | 68–70 |

差別在雜訊之內（有細節的那組反而比較快，是機器負載的起伏）；draw calls、三角形不變（同一個合併後的材質，只多一張貼圖）。chunk：比賽引擎 263.4 → 265.9 kB、`/kart` 首屏 226.1 → 227.0 kB（車庫預覽也用細節，`bodyDetail.ts` 進了選單的 chunk）、卡丁車總量 512.3 → 516.0／600 kB；房間首屏 134.6 kB 不變。

截圖：`node scripts/kart-shots.mjs --quality low|medium|high --views close`（新增的近拍視角）。

## 11. 第二輪：重新量、暫停不重畫、水面頂點、賽道零件與面板 lazy、renderer 洩漏（2026-11-23，#160，`feat/kart-perf-2`）

擁有者 2026-11-22：「整夜繼續開發」「電競化專業化」，朋友多半用手機玩。#124 之後又加了障礙物（#143）、立體交叉與傾斜彎（#144）、車身貼圖與聲音分級（#145）、觀音山地標與真的海（#150）、滿版等待室 8 個 3D 車手（#151）、頒獎台與暫停模糊（#152）、高台（#156），卡丁車 chunk 合計 567.8／600 kB。程式的形狀在 `ARCHITECTURE.md` §4.80；這裡記量法與數字。

### 11.1 量法（`scripts/kart-fps.mjs` 新增的部分）

- **GPU 記憶體**：init script 包住 WebGL（`bufferData`、`texImage2D`／`texImage3D`／`texStorage2D`、`generateMipmap`、`renderbufferStorage(Multisample)`、三種 `delete*`、`WEBGL_lose_context.loseContext`），照內部格式算位元組；不含畫布本身的 drawing buffer。每列多一欄 `gpu`（MB）。任何 renderer 都算得到（比賽、頒獎台、等待室）。
- `--track all` 多了 `zhuwei`、`breakwater`（14 張）。
- `--pause 4`：數完比賽後先數 2 秒「比賽中」，按 Esc，再數 4 秒「暫停中」。
- `--scene podium`（一圈的比賽跑完、頒獎台出來後數）、`--scene lobby`（API 開房、主持人補 7 台電腦車，數主持人的頁面；要 Worker，所以用 `npm run preview`）、`--scene soak --races 8`（一圈賽連跑 N 場：頒獎台跳過 → 結果畫面 → 「再來一場」；每場結果畫面 `HeapProfiler.collectGarbage` 兩次後記 JS heap、GPU、DOM 節點、監聽器）。這幾種的 fps 是頁面自己的 `requestAnimationFrame` 次數、draw calls 是包住的 WebGL 計數、JS 時間是 DevTools 協定的 `ScriptDuration`。
- 找洩漏：連跑幾場前後各拍一次 heap snapshot（`HeapProfiler.takeHeapSnapshot`），照建構子比數量與大小；再用 `vite build --minify false` 的建置，從 GC root 往下找到留下來的物件的路徑（這次的一次性腳本，沒有留在程式裡）。
- **前後**：「前」＝`main` `1aaf07e` 的正式建置（`dist` 複製一份），「後」＝這個分支；同一台機器（Intel UHD 770 內顯，ANGLE D3D11）、同一個 `vite preview`（port 9100）輪流量。**fps 不鎖幀、機器上同時有別的工作，絕對值會飄 ±20%**（低畫質什麼都沒改也 155 → 180）；draw calls、三角形、GPU 記憶體才是可以比的。高畫質的 GPU 記憶體跟著動態解析度（`pr`）走，同一個場景 1.44 與 2 之間差 40 MB。

```bash
npm run build && npm run preview -- --port 9100
node scripts/kart-fps.mjs --base http://localhost:9100 --qualities low,medium,high --screens phone --track all --warmup 5 --seconds 8 --json phone.json
node scripts/kart-fps.mjs --base http://localhost:9100 --qualities medium,high --screens phone --track riverside --pause 4
node scripts/kart-fps.mjs --base http://localhost:9100 --qualities medium,high --screens phone,desktop --scene lobby --seconds 5
node scripts/kart-fps.mjs --base http://localhost:9100 --qualities medium --screens desktop --scene soak --races 8
```

### 11.2 和 #124 比：哪裡退步了

#124 之後的手機中畫質平均：draw calls 330 → **300**、JS 每幀 9.0 → 7.9 ms（同一台機器，但 #124 量的時候負載比較重，fps 不比）。新加的東西大多用了 instancing 或合併，**沒有 draw call 的退步**。找到的退步：

| 項目 | 量到的 | 原因 |
| --- | --- | --- |
| 高畫質的水面 | 漁港 403k、觀音山 316k、碼頭 292k、河濱 274k 個三角形（中畫質 278k／213k／248k／210k） | `seaWater.ts` 兩邊都照長邊切到 220 × 220：觀音山 1.5 km 的河、漁港 3 km 的海、河濱 2 km 長的窄河都是 97 000 個三角形，大部分在霧裡或比一個像素還遠 |
| 暫停 | 手機中畫質暫停中每幀 310 個 draw call、JS 7.9 ms，跟比賽中一樣（暫停時世界不動，畫面卻每幀重畫，再被 CSS 模糊） | #152 只停了時鐘 |
| 連續比賽的 JS heap | 每場 +0.35 MB、DOM 節點 +2.3，8 場沒有趨平（GPU 每場結束都歸零，沒有 GPU 洩漏） | 見 11.4 |
| 比賽中第一次出現的 shader | 漁港高畫質 profile 裡 `getProgramInfoLog` 3.7%：道具、特效第一次出現時編譯 shader，three.js 讀編譯記錄會讓這一幀等 GPU 編完 | three.js 預設 `checkShaderErrors` |
| 竹圍高架的 JS | 中畫質 profile 裡立體交叉的 `groundOnLevels` 約 8%（每段路 `Math.hypot`） | 物理與畫面共用，改了會動到 golden；**這次不動**，記在 NEXT |

等待室與頒獎台**沒有退步**：手機的等待室畫完就不畫（0 draw call），電腦每 33 ms 畫 8 格、每幀約 15 個 draw call、JS 0.2 ms；頒獎台約 110 個 draw call、JS 2 ms、GPU 3 MB。

### 11.3 做了什麼

1. **暫停時不重畫**（`KartScene.hold`）：單機暫停時畫一幀就停，畫布尺寸變了才再畫一次。
2. **水面依邊長、依遠近切格**（`seaWater.ts`）：賽道範圍外加 150 m 內每 12 m 一列（原本 12–15 m，近處沒有變粗），往外每列 ×1.4、最寬 240 m。浪的公式與 shader 不變。
3. **renderer 洩漏**（`art/sharedTextures.ts`）：見 11.4。
4. **正式建置不讀 shader 編譯記錄**（`renderer.debug.checkShaderErrors = false`，只在 `import.meta.env.PROD`）。
5. **手機跟不上時拿掉 MSAA**（`resolution.ts` 的 `starved`、`post.ts` 的 `shed`）：動態解析度已經在最低（該畫質的 60%）還連續 3 秒低於 50 fps 才做，這場比賽不再恢復；跟得上的機器永遠走不到。這台電腦量不到（一直跟得上），只有單元測試。
6. **chunk**：見 11.6。

評估過、沒做的：遠處地標 LOD（觀音山中畫質 213k 和河濱 210k 差不多，地標不是成本）；障礙物與高台 instancing（`obstacleArt` 本來就是 InstancedMesh，防波堤屋頂 draw calls 和其他圖同級）；車身貼圖共用與 mipmap（#145 起就是一個畫質一張、有 mipmap）；等待室不可見時停（本來就停：`document.hidden`、卡片不在畫面上、手機畫完就停）；後處理按裝置關 bloom（高畫質會變樣，改用上面第 5 點只拿掉最貴的 MSAA）。

### 11.4 記憶體：連續比賽留下舊的 renderer

`--scene soak`（電腦 1280×720、中畫質、河濱一圈、7 台電腦車，每場結果畫面量）：

| 第 N 場後 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| JS heap 前（MB） | 14.9 | 15.6 | 16.1 | 16.5 | 16.8 | – | – | – |
| JS heap 中間（只改了 chunk 與畫面，MB） | 14.9 | 15.6 | 16.0 | 16.5 | 16.9 | 17.2 | 17.3 | 17.6 |
| JS heap 後（MB） | 14.7 | 15.5 | 16.0 | 16.4 | 16.5 | 16.9 | 17.1 | 17.5 |
| DOM 節點 前／後 | 262／312 | 265／267 | 267／269 | 270／270 | 272／271 | –／272 | –／273 | –／274 |
| GPU（每場結束） | 0 MB | 0 MB | 0 MB | 0 MB | 0 MB | 0 MB | 0 MB | 0 MB |

heap snapshot 的差（第 1 場到第 4 場）：+2 875 個 native 物件（約 390 kB）、每場多 6 組 three.js `WebGLState` 的 closure（`setMask`、`setLocked`、`setClear`、`reset` × 顏色／深度／模板 × 每場兩個 renderer：比賽與頒獎台）。從 GC root 找下去：three.js r186 的 `DFGLUTData.js` 有一張模組層級的查表貼圖（標準材質的鏡面光照用，`getDFGLUT()`，沒匯出），每個畫過標準材質的 renderer 都在它的 `_listeners.dispose` 掛一個 `onTextureDispose`，那個 closure 抓著整個 renderer 的 state。我們的車身細節貼圖（`bodyDetail.ts`，整頁共用）是同一種情形。renderer 本身 `dispose()` 加 `forceContextLoss()`，GPU 那邊都放掉了，JS 這邊卻永遠留著。

修法：比賽、頒獎台、車庫預覽、等待室的 renderer 在 `dispose` 開頭呼叫 `releaseSharedTextures(renderer, scene)`：從畫過的材質的 uniforms 找到那張查表（`dfgLUT`，找到一次就記住），連同車身細節一起 `dispose()`。three.js 的 `dispose()` 只釋放各 renderer 的 GPU 副本並移除監聽，貼圖本身照用，還在畫的 renderer 下一幀重新上傳（16×16 與 256／512 px，一次）。修完 heap snapshot 裡的 `setMask` closure 從 22 個降到 0（只剩函式名稱字串），DOM 節點每場 +2.3 → +1。

**JS heap 還是每場 +0.4 MB**：再拍一次 snapshot 照種類分（第 1 場到第 5 場）：V8 編譯過的程式碼（`code`）+1.1 MB、Blink 的樣式與字型快取（`ComputedStyle`、`FontCache`）幾十 kB、陣列 +72 kB。程式碼是 JIT 隨著跑過的路徑越來越多而編譯的，會趨平；不是我們留住的物件。8 場（約 6 分鐘）後 17.5 MB，手機上不構成問題；之後若要再追，從 `code` 以外的部分看。

監聽器（`JSEventListeners`）8 場都是 190，沒有漏移除的監聽。

### 11.5 前後數字

（7 台電腦車、困難、道具賽、熱身 5 秒後數 8 秒；fps 不鎖幀。高畫質的漁港、觀音山、碼頭、河濱是加上「依遠近切格」之後另外量的一輪。）

#### 手機橫向 844×390@3，14 張賽道

| 畫面 | 賽道 | 畫質 | fps 前 → 後 | draw calls 前 → 後 | 三角形 前 → 後 | GPU MB 前 → 後 | JS ms/幀 前 → 後 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 844x390@3 | riverside | low | 166 → 206 | 208 → 205 | 135k → 135k | 19.6 → 19.9 | 3.78 → 3.11 |
| 844x390@3 | harbour | low | 156 → 165 | 279 → 291 | 156k → 157k | 20.5 → 20.4 | 4.16 → 3.95 |
| 844x390@3 | tamkang | low | 164 → 193 | 262 → 269 | 208k → 209k | 24.4 → 24.8 | 3.95 → 3.43 |
| 844x390@3 | oldstreet | low | 124 → 143 | 289 → 292 | 137k → 137k | 19.8 → 19.9 | 5.38 → 4.73 |
| 844x390@3 | guanyin | low | 171 → 207 | 217 → 202 | 142k → 140k | 20.3 → 20.3 | 3.62 → 3.03 |
| 844x390@3 | mangrove | low | 183 → 223 | 225 → 211 | 146k → 142k | 21.5 → 18.7 | 3.43 → 2.78 |
| 844x390@3 | fort | low | 160 → 191 | 228 → 237 | 141k → 142k | 19.6 → 20.2 | 3.89 → 3.32 |
| 844x390@3 | danhai | low | 136 → 155 | 232 → 232 | 156k → 153k | 23 → 20.4 | 4.65 → 4.1 |
| 844x390@3 | datun | low | 169 → 200 | 232 → 232 | 179k → 180k | 20.8 → 21.8 | 3.68 → 3.15 |
| 844x390@3 | wharf | low | 134 → 151 | 209 → 227 | 157k → 160k | 23.6 → 24.3 | 4.67 → 4.19 |
| 844x390@3 | lanes | low | 177 → 199 | 221 → 222 | 161k → 162k | 22.8 → 23.5 | 3.56 → 3.18 |
| 844x390@3 | works | low | 124 → 152 | 226 → 224 | 175k → 173k | 25.3 → 23.8 | 5.05 → 4.24 |
| 844x390@3 | zhuwei | low | 153 → 168 | 205 → 206 | 128k → 126k | 19.2 → 18.9 | 4.05 → 3.79 |
| 844x390@3 | breakwater | low | 150 → 171 | 218 → 227 | 164k → 163k | 20 → 19.2 | 4.22 → 3.77 |
| 844x390@3 | riverside | medium | 90 → 110 | 269 → 243 | 210k → 208k | 76.5 → 76.8 | 7.27 → 5.97 |
| 844x390@3 | harbour | medium | 80 → 93 | 351 → 358 | 278k → 278k | 78.3 → 77.7 | 8.68 → 7.8 |
| 844x390@3 | tamkang | medium | 83 → 97 | 333 → 329 | 323k → 323k | 81.8 → 82.2 | 8.16 → 6.99 |
| 844x390@3 | oldstreet | medium | 72 → 85 | 359 → 360 | 226k → 227k | 78.1 → 78.3 | 9.38 → 7.99 |
| 844x390@3 | guanyin | medium | 98 → 100 | 286 → 283 | 213k → 213k | 76.8 → 77.7 | 6.76 → 6.58 |
| 844x390@3 | mangrove | medium | 102 → 98 | 281 → 276 | 274k → 273k | 76.1 → 75.5 | 6.48 → 6.64 |
| 844x390@3 | fort | medium | 95 → 89 | 294 → 278 | 219k → 217k | 77.7 → 77 | 7.32 → 7.49 |
| 844x390@3 | danhai | medium | 76 → 82 | 322 → 302 | 236k → 234k | 77.8 → 79 | 8.55 → 7.82 |
| 844x390@3 | datun | medium | 89 → 102 | 299 → 293 | 284k → 284k | 78.3 → 78.1 | 7.35 → 6.44 |
| 844x390@3 | wharf | medium | 80 → 88 | 274 → 291 | 248k → 251k | 79.8 → 82.3 | 7.9 → 7.28 |
| 844x390@3 | lanes | medium | 101 → 102 | 285 → 288 | 251k → 254k | 78.5 → 80.6 | 6.47 → 6.41 |
| 844x390@3 | works | medium | 87 → 90 | 296 → 297 | 267k → 268k | 80.5 → 81.5 | 7.54 → 7.22 |
| 844x390@3 | zhuwei | medium | 59 → 114 | 252 → 268 | 185k → 187k | 59.3 → 73.4 | 10.58 → 5.65 |
| 844x390@3 | breakwater | medium | 82 → 112 | 296 → 305 | 245k → 247k | 73.8 → 73.9 | 7.85 → 5.89 |
| 844x390@3 | riverside | high | 53 → 57 | 289 → 311 | 274k → 230k | 118.1 → 100.2 | 13.78 → 13.32 |
| 844x390@3 | harbour | high | 59 → 65 | 348 → 350 | 403k → 319k | 120.3 → 118.6 | 12.29 → 12.2 |
| 844x390@3 | tamkang | high | 57 → 65 | 377 → 345 | 355k → 352k | 145.9 → 146.1 | 13 → 12.14 |
| 844x390@3 | oldstreet | high | 53 → 55 | 382 → 356 | 261k → 261k | 100.8 → 142.3 | 12.78 → 13.34 |
| 844x390@3 | guanyin | high | 64 → 55 | 270 → 303 | 316k → 232k | 138.9 → 138.8 | 11.15 → 13.97 |
| 844x390@3 | mangrove | high | 51 → 49 | 287 → 302 | 305k → 305k | 136.4 → 95.1 | 15.37 → 15.27 |
| 844x390@3 | fort | high | 42 → 54 | 339 → 277 | 236k → 230k | 138.7 → 137.3 | 19.18 → 15 |
| 844x390@3 | danhai | high | 45 → 52 | 360 → 349 | 254k → 253k | 139.8 → 116.3 | 16.28 → 14.26 |
| 844x390@3 | datun | high | 45 → 49 | 322 → 325 | 302k → 302k | 116.1 → 139.8 | 17.43 → 16.05 |
| 844x390@3 | wharf | high | 51 → 58 | 308 → 299 | 292k → 270k | 99.3 → 119 | 13.77 → 11.92 |
| 844x390@3 | lanes | high | 54 → 65 | 298 → 285 | 275k → 272k | 117 → 139.4 | 13.87 → 11.62 |
| 844x390@3 | works | high | 44 → 53 | 318 → 313 | 285k → 285k | 89 → 118.1 | 16.03 → 13.33 |
| 844x390@3 | zhuwei | high | 72 → 57 | 262 → 264 | 199k → 201k | 113.1 → 137.3 | 8.69 → 12.14 |
| 844x390@3 | breakwater | high | 54 → 69 | 285 → 330 | 259k → 265k | 96.1 → 137.8 | 12.83 → 10.13 |
| **平均** | 844x390@3 low × 14 | | 155 → 180 | 232 → 234 | 156k → 156k | 21 → 21 | 4.1 → 3.6 |
| **平均** | 844x390@3 medium × 14 | | 85 → 97 | 300 → 298 | 247k → 248k | 77 → 78 | 7.9 → 6.9 |
| **平均** | 844x390@3 high × 14 | | 53 → 57 | 318 → 315 | 287k → 270k | 119 → 128 | 14.0 → 13.2 |

#### 小手機 667×375@2 與桌機 1280×720，三張賽道

| 畫面 | 賽道 | 畫質 | fps 前 → 後 | draw calls 前 → 後 | 三角形 前 → 後 | GPU MB 前 → 後 | JS ms/幀 前 → 後 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 667x375@2 | riverside | low | 184 → 288 | 196 → 182 | 133k → 132k | 19.5 → 20 | 3.38 → 2.16 |
| 667x375@2 | zhuwei | low | 150 → 206 | 193 → 189 | 125k → 125k | 19 → 18.8 | 4.17 → 3.09 |
| 667x375@2 | breakwater | low | 163 → 189 | 208 → 222 | 163k → 165k | 20 → 20 | 3.93 → 3.46 |
| 667x375@2 | riverside | medium | 121 → 121 | 254 → 248 | 209k → 209k | 66 → 65.6 | 5.51 → 5.48 |
| 667x375@2 | zhuwei | medium | 100 → 106 | 246 → 250 | 184k → 184k | 61.3 → 61.3 | 6.34 → 6.09 |
| 667x375@2 | breakwater | medium | 94 → 101 | 290 → 299 | 244k → 246k | 61.9 → 62.4 | 6.92 → 6.58 |
| 667x375@2 | riverside | high | 72 → 75 | 253 → 266 | 272k → 225k | 103.8 → 120.1 | 9.3 → 9.28 |
| 667x375@2 | zhuwei | high | 73 → 73 | 268 → 267 | 199k → 201k | 116.4 → 116.5 | 8.8 → 8.73 |
| 667x375@2 | breakwater | high | 76 → 77 | 306 → 279 | 261k → 259k | 98.8 → 98.7 | 8.47 → 8.3 |
| 1280x720@1 | riverside | low | 186 → 196 | 190 → 197 | 132k → 134k | 18.9 → 19.8 | 3.4 → 3.22 |
| 1280x720@1 | zhuwei | low | 157 → 165 | 201 → 199 | 126k → 126k | 19.3 → 19 | 4.04 → 3.87 |
| 1280x720@1 | breakwater | low | 151 → 159 | 228 → 218 | 163k → 164k | 19.2 → 19.8 | 4.24 → 4.08 |
| 1280x720@1 | riverside | medium | 99 → 93 | 248 → 241 | 209k → 207k | 89.1 → 71.6 | 6.65 → 6.97 |
| 1280x720@1 | zhuwei | medium | 88 → 90 | 250 → 253 | 186k → 185k | 85.8 → 85.2 | 7.26 → 7.02 |
| 1280x720@1 | breakwater | medium | 79 → 88 | 288 → 280 | 245k → 246k | 85.9 → 85.7 | 8.21 → 7.44 |
| 1280x720@1 | riverside | high | 82 → 84 | 277 → 272 | 274k → 225k | 116.9 → 115.4 | 8.47 → 8.4 |
| 1280x720@1 | zhuwei | high | 80 → 82 | 255 → 255 | 198k → 199k | 111.2 → 111.5 | 8.01 → 7.95 |
| 1280x720@1 | breakwater | high | 74 → 81 | 285 → 288 | 260k → 260k | 111.8 → 95 | 8.73 → 7.96 |
| **平均** | 667x375@2 low × 3 | | 166 → 228 | 199 → 198 | 140k → 141k | 20 → 20 | 3.8 → 2.9 |
| **平均** | 667x375@2 medium × 3 | | 105 → 109 | 263 → 266 | 212k → 213k | 63 → 63 | 6.3 → 6.0 |
| **平均** | 667x375@2 high × 3 | | 74 → 75 | 276 → 271 | 244k → 228k | 106 → 112 | 8.9 → 8.8 |
| **平均** | 1280x720@1 low × 3 | | 165 → 173 | 206 → 205 | 140k → 141k | 19 → 20 | 3.9 → 3.7 |
| **平均** | 1280x720@1 medium × 3 | | 89 → 90 | 262 → 258 | 213k → 213k | 87 → 81 | 7.4 → 7.1 |
| **平均** | 1280x720@1 high × 3 | | 79 → 82 | 272 → 272 | 244k → 228k | 113 → 107 | 8.4 → 8.1 |

#### 暫停、頒獎台、等待室

| 畫面 | 場景 | 畫質 | 前：fps／每幀 draw calls／每幀 JS ms | 後 |
| --- | --- | --- | --- | --- |
| 844x390@3 | 河濱比賽中 | 中 | 112／268／6.6 | 129／255／5.7 |
| 844x390@3 | 河濱**暫停中** | 中 | 95／**310**／**7.9** | 773／**0**／**0.4** |
| 844x390@3 | 河濱比賽中 | 高 | 60／261／13.6 | 82／246／9.8 |
| 844x390@3 | 河濱**暫停中** | 高 | 61／**292**／**13.1** | 575／**0**／**0.7** |
| 844x390@3 | 頒獎台 | 中／高 | 345／106／2.1、382／112／2.1 | 332／113／2.6、381／107／2.2（沒改） |
| 844x390@3 | 等待室 8 位車手 | 中／高 | 0 draw call（畫完就停）、GPU 6.7／8.3 MB | 同（沒改） |
| 1280x720@1 | 等待室 8 位車手 | 中／高 | 每幀 16／15、JS 0.2 ms、GPU 6.8／8.0 MB | 14／15、0.2 ms（沒改） |

暫停中「fps」變高是因為頁面的 `requestAnimationFrame` 還在跑但什麼都不畫；手機上這等於 GPU 休息、電池省下來。

### 11.6 chunk

`npm run build && npm run budget -- --chunks`（gzip，zh-TW）：

| | 前（`1aaf07e`） | 後 |
| --- | --- | --- |
| **從選單進一場比賽要等的**（新的一列，上限 480：`/kart` 頁面＋引擎＋最重的賽道專屬場景＋賽道零件＋所有車系，不含主站） | **383.9 kB** | **368.6 kB** |
| 單機 `/kart` 首屏（選單，含主站） | 251.4 kB | 235.1 kB |
| 比賽引擎 `spikeLoop` 與它靜態帶的（不含主站） | 293.2 kB | 286.1 kB |
| 　其中 `Scene` chunk | 30.9 kB | 25.9 kB |
| 　其中 `SpikePage` chunk | 12.2 kB | 7.1 kB |
| 河濱（最常跑、沒有零件）進比賽要下載的卡丁車 chunk（不含主站） | 369.7 kB | 347.6 kB |
| 卡丁車全部 chunk 合計（上限 600） | 567.8 kB | 573.8 kB |
| 房間的卡丁車首屏 `KartScreen`（上限 150） | 137.0 kB | 137.0 kB（−16 B） |

- **合併 `main`（#159 首屏瘦身）之後再量一次**：房間首屏 135.4 → 135.4 kB、`/kart` 首屏 251.8 → 235.5 kB、從選單進比賽 368.6 kB、全部 chunk 合計 565.7 → 571.8 kB（+6.1）。
- **拆了什麼**：賽道零件（岔路、高台、立體交叉、會動的障礙物、夜燈）合成一個 chunk `trackParts`（6.6 kB），只有用到的賽道才載；選單面板（車庫、對戰電腦、大獎賽、調校、操作設定、設定、觸控設定）合成一個 chunk `menuPanels`（7.5 kB），第一次打開才載；測試用的 `?autopilot=<driver>` 要的電腦車大腦用到才載。頒獎台、駕訓班、挑戰、編輯器、各賽道專屬場景、車系、配樂本來就是 lazy（#128、#134、#152）；海的 shader（`seaWater` 2 kB）河濱也要，留在引擎。
- **「主 chunk 536 → 480」怎麼對應**：交辦時說的 536 kB 是預算表的「卡丁車全部 chunk 合計」那一列（現在 567.8）。那一列把每個 lazy chunk 都加起來（編輯器、駕訓班、挑戰都算），**拆 lazy chunk 不會讓它變小，只會因為每個 chunk 各自壓縮而變大**（這次 +6.0 kB；先拆成 12 個小 chunk 時是 +13.5，合成兩個才降到 +6.0）。玩家真的要等的是「從選單進一場比賽」那些，所以預算多一列只算這個、上限 480：從 383.9 降到 368.6，離上限 111 kB。合計那一列 600 照舊（剩 26 kB），要不要改成只報不擋，列在 NEXT 給擁有者決定。
- **房間首屏沒有變大**（−16 B）：`KartScreen` 預先下載比賽 chunk 的清單（Vite 的 preload 名單）多了幾個共用 chunk 的檔名（`course`、`meta`、`skill`、`trackCues`：打包器因為匯入的組合變了而把它們從大塊裡分出來），和其他地方省下的抵銷。

## 12. 「卡丁車全部 chunk 合計」改成只報不擋（2026-11-23，`feat/kart-online-browse`）

擁有者照 #160（§11.6）的建議拍板：`scripts/check-budget.mjs` 的合計那一列照樣印出（`info kart, every chunk together: … (not limited)`），**不再讓 CI 失敗**；卡丁車擋的是「從選單進一場比賽」那列（上限 480 kB）。

- **理由**：合計把每個 lazy chunk 都加起來：編輯器、駕訓班、挑戰、排行榜、這次的線上對戰頁，一般玩家一場比賽一個都不會下載。功能變多它一定變大，而**把東西拆成 lazy chunk（正確的做法）只會讓它更大**（每個 chunk 各自壓縮，§11.6 實測 +6 kB）。拿它當上限，等於逼下一個功能去塞別人的 chunk、或乾脆不拆。玩家真的會等的是「從 `/kart` 選單進比賽」：頁面＋引擎＋最重的賽道專屬場景＋賽道零件＋所有車系，那一列照擋 480。各款桌遊與大廳的首屏上限都不變；房間的卡丁車首屏（`KartScreen`，150）也不變。
- **數字**（`npm run build && npm run budget -- --chunks`，gzip，zh-TW；前＝`main` `1e60e7a`）：

| | 前 | 後 |
| --- | --- | --- |
| 卡丁車全部 chunk 合計 | 581.4 kB（上限 600） | 589.0 kB（只報） |
| 　其中新的線上對戰頁 `OnlineView`（lazy，`/kart?online` 才載） | — | 7.3 kB |
| 從選單進一場比賽（上限 480） | 369.8 kB | 370.0 kB |
| `/kart` 首屏（選單） | 236.1 kB | 236.3 kB |
| 房間的卡丁車首屏 `KartScreen`（上限 150） | 135.5 kB | 135.5 kB |
| 大廳（上限 103） | 101.9 kB | 102.0 kB |

- 房名的檢查（`shared/roomName.ts`）刻意不放在 `nickname.ts`／`protocol.ts` 裡：那兩個檔在大廳首屏，打包器會把線上對戰頁用到的匯出一起留在入口 chunk。
- 合計之後如果真的長到不合理（例如某次把 three.js 打包兩份），`--chunks` 的清單一眼看得出來；CI 不再替它把關，靠 PR 本文寫數字（`NEXT.md` §3 第 3 點）。

## 13. 車手骨架與車身動態的成本（2026-11-23，`feat/kart-models-anim`）

`ARCHITECTURE.md` §4.86。前＝`main` `5eb85e7` 的正式建置，後＝這個分支，同一台機器（Intel UHD 770 內顯，ANGLE D3D11）、同一個 `vite preview`（port 9800）輪流量；1280×720@1、河濱、7 台電腦車、道具賽，熱身 5 秒後數 8 秒，fps 不鎖幀（**機器上同時有別的工作，fps 會飄 ±10–20%**，draw calls 比較可靠）。

| 畫質 | fps 前 → 後 | draw calls 前 → 後 | 三角形 前 → 後 | JS ms/幀 前 → 後 |
| --- | --- | --- | --- | --- |
| 低 | 192 → 178 | 194 → 185 | 133k → 133k | 3.32 → 3.50 |
| 中 | 104 → 98 | 236 → 258 | 207k → 214k | 6.36 → 6.98 |
| 高 | 78 → 72 | 248 → 283 | 223k → 233k | 9.01 → 9.30 |

- 低畫質的車手合併成靜止的幾個 mesh，沒有光暈與導流板，所以 draw calls 比之前少；中畫質每台近處的車多上臂／前臂兩組（左右共 4）、方向軛 1、光暈 1；高畫質再多兩片導流板。
- 骨架每幀的成本是近處每台車：幾個 4×4 矩陣、兩次兩骨 IK、一個 `driveJoints`；遠處（LOD）與低畫質不算。
- 從選單進比賽 371.1 → 374.8 kB（上限 480，`npm run budget`）：骨架、動作與車身動態約 3.7 kB，沒有拆 lazy（比賽一定要用）。
- 量法：`node scripts/kart-fps.mjs --base http://localhost:9800 --qualities low,medium,high --warmup 5 --seconds 8`。

## 14. 車手蒙皮、腿與手指、等待室即時 3D 的成本（2026-11-23，`feat/kart-driver-skin`）

`ARCHITECTURE.md` §4.91。前＝`main`（`b14a133`，合併 #170 後再量一次 `fccf81a`）的正式建置，後＝這個分支，同一台機器（Intel UHD 770 內顯，ANGLE D3D11）、一次只開一個 `vite preview` 輪流量；1280×720@1、河濱、7 台電腦車、道具賽，熱身 5 秒後數 8 秒。**量的時候同一台機器上還有其他工作（別的分支在跑 e2e 與模擬），fps 與 JS ms 飄得很大**（同一個 `main` 兩次：低 177／140 fps、中 89／79），draw calls 與三角形才可靠。

| 畫質 | draw calls 前 → 後 | 三角形 前 → 後 | fps 前 → 後（各兩次，噪音大） |
| --- | --- | --- | --- |
| 低 | 177–194 → 191–195 | 133–135k → 135k | 140–177 → 123–171 |
| 中 | 260–274 → 239–254 | 213–217k → 242–253k | 79–89 → 67–77 |
| 高 | 289–302 → 277–295 | 235–236k → 268–283k | 67–79 → 55–72 |

- **draw calls 少了**（中、高）：四肢從每個關節每種材質一個 draw 變成全部合成一個蒙皮 mesh。**三角形多了約 3 萬**：每隻手 7 種手勢都在 mesh 裡（沒顯示的縮成一點，仍算三角形，手指已減到 4 邊、中間節不封口），加上平滑的袖子與腿。低畫質不變（剛體、合併、不動）。
- **JS**：在 Node 量 8 台車手每幀的 `update`（腿 IK、手勢）＋矩陣＋骨架，中、高約 0.1＋0.12＋0.02 ms；瀏覽器上量到的 JS ms 增加大部分在噪音裡，剩下是 three.js 每台車每幀上傳一張骨頭貼圖（`skeleton.update`）。
- **建車**：蒙皮先數頂點、直接寫進 typed array；遠處（LOD）的合併版本用 `bakeSkinned` 把目前姿勢烤成靜態，沒顯示的手勢不放進去。
- **頒獎台**（高）：draw calls 120–135 → 108–110；**等待室**（8 位、高）：桌機每秒 draw calls 8.1–9.2k → 8.1k（照舊每張 30 fps）；手機橫拿（844×390@3）原本只在有變化時畫（0 calls/s），現在即時：約 2.4–2.5k calls/s、JS 約 8–10% 的時間。e2e 在 CPU 降速 4 倍下量頁面本身每秒約 48 幀（`e2e/kart-driver-skin.spec.ts`）。
- **從選單進比賽** 380.2 → 385.5 kB（上限 480，`npm run budget`）：three.js 的 `SkinnedMesh`／`Skeleton`／`Bone` 與腿、手勢、蒙皮的程式；比賽一定要用（中、高畫質每台車都有），所以沒有拆 lazy，也沒有用預算外的 chunk 繞過去。等待室的步調（`lobbyPacing.ts`）在等待室自己的 lazy chunk。
- 量法：`node scripts/kart-fps.mjs --base http://localhost:<port> --qualities low,medium,high --warmup 5 --seconds 8`、`--scene podium`、`--scene lobby --screens desktop,phone`。

## 15. 量卡頓，不只量平均：長幀、隨時間的變化、延遲（2026-11-30，ROADMAP Q1，`feat/smooth-q1-measure`）

擁有者 2026-11-30：「畫面卡頓延遲」是最要緊的問題，「跑一跑會卡卡延遲不順」。前面幾節只量平均 fps 與每幀平均 JS，看不到單一長幀，也看不到「越跑越卡」。這一節加了量法，量整場三圈，找出長幀從哪裡來、會不會隨時間累積，並修了兩個「幀與幀之間」的來源。

### 15.1 量法

- **頁面端**（`src/kart/jank.ts`）：只有頁面在比賽開始前設了 `window.__kartJank = true` 才記（`kart-fps.mjs --scene jank` 會設）；正式玩家每幀只多一個 null 檢查。開著時：
  - 每幀的**實際間隔**（`requestAnimationFrame` 時間戳差）放進環狀緩衝（32 768 幀），和**上一幀**的 JS 時間、其中 `scene.draw` 的時間、比賽階段（開場、倒數、比賽中、完賽）。間隔歸給上一幀：那一幀的工作就是這段間隔的主要內容。
  - **長幀**（間隔 > 33 ms）整筆留下：比賽秒數、上一幀新增的 shader program／geometry／texture 數（`renderer.info`）、JS heap 有沒有變小（> 1 MB 算一次回收）、上一幀與兩幀之間發生的事（`jankMark`／`jankFirst`：第一次出現的道具、命中特效種類、噴射種類、撞牆、GO、建別人的車、建幽靈車、建道具與命中特效、載入的 JS chunk）。
  - 瀏覽器的 long task（PerformanceObserver，> 50 ms，React、回收、計時器）另外存，腳本拿來對時間。
  - 每 5 秒記一次頁面拿著的東西：JS heap、geometries、textures、programs、場景物件數（整棵樹）、DOM 元素數。
- **腳本**：`node scripts/kart-fps.mjs --scene jank`，從載入頁面到完賽（選單 → 載入 → 團體鏡頭 → 倒數 → GO → 三圈），**鎖 vsync**（不加 `--disable-gpu-vsync`，螢幕 60 Hz，量的是玩家看到的間隔；`--uncapped` 才不鎖）。輸出：載入時最長的間隔、開場與比賽中的 p50／p95／p99／最長／> 33／> 50 ms 幀數、比賽中**每 10 秒一段**（`--segment`）的同樣數字、每 5 秒拿著的東西、從 GO 到完賽每秒幾次 HUD 交給 React、每秒 JS 總時間（DevTools `ScriptDuration`）與其中幀內的部分、長幀原因排名。`--cpu 4`：CDP `Emulation.setCPUThrottlingRate` 4×，模擬中階手機；`--room`：多人房（房主＋7 台房間電腦車，要 Worker：`npm run preview`）。
- **原因分類**（照順序取第一個成立的）：新 shader program → 載入 chunk → 新 geometry／texture（上傳）→ 第一次建或出現的東西 → GC → 幀內 JS 佔間隔一半以上（再分畫圖與物理／電腦車／HUD）→ 間隔內有 long task（幀外：React、計時器）→ 都沒有（GPU、合成器，或幀外 < 50 ms 的工作）。
- **CPU profile**（一次性，沒留在程式裡）：`vite build --minify false`、CDP `Profiler` 取比賽中 15 秒，照函式與「哪個 task 進來的」（幀、計時器、React 排程）加總。
- 機器：Intel UHD 770 內顯（ANGLE D3D11），Chromium headless。「前」＝這個分支只加量測（`dist` 複製一份），「後」＝加上 15.3 的兩個修正；同一個 `vite preview` 輪流量。困難 7 台電腦車、道具賽、3 圈。

```bash
npm run build && npm run preview -- --port 9100
node scripts/kart-fps.mjs --base http://localhost:9100 --scene jank --laps 3 --screens phone --qualities medium --track riverside,harbour
node scripts/kart-fps.mjs --base http://localhost:9100 --scene jank --laps 3 --screens phone --qualities low --track riverside --cpu 4
node scripts/kart-fps.mjs --base http://localhost:9100 --scene jank --laps 3 --screens phone --qualities low --track riverside --room --cpu 4
```

### 15.2 量到的（修正前）

| 情境 | 開場最長 ms / > 33 | 比賽中 p50 | p95 | p99 | 最長 | > 33 | > 50 | HUD 次/秒 | JS ms/秒（全部 / 幀內） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 手機 844×390@3 河濱 中 | 983 / 5 | 16.7 | 16.8 | 16.8 | 67 | 5 | 2 | 30 | 420 / 304 |
| 手機 漁港 中 | 933 / 5 | 16.7 | 16.8 | 16.8 | 33 | 33 | 0 | 35 | 545 / 403 |
| 手機 竹圍高架 低 | 1417 / 2 | 16.7 | 16.7 | 16.8 | 67 | 4 | 1 | 20 | 397 / 254 |
| 桌機 1280×720 河濱 中 | 1017 / 7 | 16.7 | 16.7 | 16.8 | 100 | 6 | 1 | 29 | 399 / 283 |
| 多人房 手機 河濱 中 | 1733 / 8 | 16.7 | 16.8 | 16.8 | 117 | 14 | 2 | 30 | 390 / 282 |
| **CPU 4×** 手機 河濱 低 | 2350 / 53 | **33.3** | 50.1 | 83.3 | 183 | 1824 | 254 | 20 | 775 / 481 |
| **CPU 4× 多人房** 手機 河濱 低 | 2783 / 107 | **50** | **133** | **200** | **283** | 1627 | **889** | 12 | 725 / 380 |

（比賽中約 2 分鐘、6 000–7 900 幀；CPU 4× 只有 1 900–3 500 幀，就是 16–29 fps。）

**隨時間的變化**：整場三圈沒有任何東西在長。JS heap 在 45–110 MB 之間鋸齒（每秒約 2–3 MB 的短命物件，回收得掉，沒有往上爬）；geometries 前 20–60 秒從約 220 長到約 610（道具、特效、遠近兩版的車第一次出現），之後不動；programs 31 → 49 同樣只在前段；場景物件約 1 110–1 140（粒子池是固定的）、DOM 元素 234 → 254（名牌與提示，不再長）。煞車痕與甩尾痕是每台車固定大小的環（`effects.ts`），粒子池固定，網路的時鐘樣本與別人車的插值緩衝都有上限，房間的道具事件只留最後幾筆。**每 10 秒一段的長幀數不會越來越多**：本機 1× 除了第一段幾乎都是 0；CPU 4× 單機每段 150–196 個（平的，從頭卡到尾）；CPU 4× 多人房每段 78–196 個，但 p50 在 20–60 秒段落到 83–133 ms，是一陣一陣的（見下）。

所以「跑一跑會卡卡」在這台機器上重現不出「累積」，重現得出的是：**中階手機（CPU 4×）整場都跟不上**，以及**多人房房主的電腦車一陣一陣搶走整段時間**。手機實機的發熱降頻也會讓「後半場比較卡」，這裡量不到。

**長幀原因排名**（各情境合計，照多出來的毫秒）：

1. **CPU 跟不上（幀內畫圖＋幀外工作）**：CPU 4× 的「都沒看到」與「幀內畫圖」兩類佔了九成以上。profile（CPU 4×，單機低畫質）每秒：three.js 畫圖 389 ms（`setProgram`、uniform、`updateMatrixWorld`、`projectObject`）、瀏覽器原生（WebGL 指令）255 ms、**電腦車 127 ms（`setInterval` 16 ms，幀外）**、**React 97 ms（幀外，RaceView 整頁重畫，styled-components 重算 class）**、別人的車 51 ms、坡道的 `groundAt` 53 ms（物理）、牆 `collideWalls` 23 ms、煞車痕每幀重寫整條透明度並上傳（`fadeSkids` 21＋`bufferSubData` 33 ms）。
2. **多人房房主的電腦車追趕**：`roomBots.ts` 落後時最多一次追 2 秒（7 台車 × 120 步）在一個計時器 task 裡跑完；CPU 4× 一次 100–280 ms，這段時間畫面完全不動，下一輪又落後，形成一陣一陣的卡（long task 256 次、多出 28.8 s）。
3. **開場第一幀建 7 台別人的車＋道具特效**：倒數第一幀 0.9–1.7 s（CPU 4× 2.1–3.0 s），在開場團體鏡頭開始前；房間還同時載入 `kartRun`、`roomBots` chunk。
4. **第一次編譯 shader**：GO 那一幀（`boost:start`，起跑噴射）33–217 ms，開場與倒數各幾個 33–150 ms；比賽中第一次出現的噴射種類、道具（`boost:mini`、`boost:n2o`、`shot:puddle`、`shield`）在 CPU 4× 各 50–150 ms 一次。
5. **GC**：本機 1× 整場 0–3 次（33–100 ms）；CPU 4× 50–65 次（33–100 ms）。
6. **上傳 geometry／texture**：開場與比賽前 10 秒，CPU 4× 23–39 次 33–83 ms。

**延遲**：物理是固定步長（`shared/kart/clock.ts`，每幀最多追 `MAX_FRAME_SECONDS`，不會無限追），按鍵在下一個物理步讀到、同一幀畫出；CPU 4× 單機整場的牆鐘時間與 1× 一樣（119 vs 121 s），沒有物理落後的 spiral。延遲感來自幀間隔本身：CPU 4× 單機 p95 50 ms、多人房 p95 133 ms，按鍵到畫面最慢就是兩三個這樣的間隔。動態解析度在 CPU 跟不上時沒有幫助（它降的是 GPU 的像素），CPU 4× 時一直在降，但幀數不變。rAF（畫面）與 `setInterval`（電腦車、房間電腦車、RaceView 每秒幾次的名次）混用，是 15.3 第 2 點的原因。

### 15.3 這次修的（幀與幀之間的工作）

1. **HUD 只有速度變了，最多每 100 ms 交給 React 一次**（`spikeLoop.ts` 的 `SPEED_EVERY_MS`）：速度幾乎每幀都變，每次都是整個比賽畫面（RaceView）重畫一次，在兩幀之間跑。集氣、噴射、道具、連段等其他欄位一變還是立刻交出去。速度表每秒更新 10 次。**HUD 每秒 20–35 次 → 8–9 次。**
2. **多人房房主的電腦車，畫面顯示時每個計時器最多跑 8 步**（133 ms 的比賽，`botRace.ts` 的 `maxStepsPerRun`、`roomBots.ts`）：落後的部分在之後的幾輪追回（每 16 ms 最多追 133 ms，8 倍速），不再一次追 2 秒；分頁在背景時（不畫面）照舊一次追完，電腦車跟得上房間。每一步的計算不變，電腦車的結果（步數、輸入）一樣，只是分到幾個 task 裡。單機的電腦車本來就最多追 250 ms，不動。

兩個都不碰物理（`flatGolden`、`branchGolden` 不變）。

| 情境 | 比賽中 p50 前 → 後 | p95 | p99 | 最長 | > 33 | > 50 | 幀數 | HUD 次/秒 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 手機 河濱 中 | 16.7 → 16.7 | 16.8 → 16.7 | 16.8 → 16.8 | 67 → 83 | 5 → 6 | 2 → 1 | 6 615 → 6 049 | 30 → 9 |
| 手機 漁港 中 | 16.7 → 16.7 | 16.8 → 16.7 | 16.8 → 16.8 | 33 → 33 | 33 → 2 | 0 → 0 | 7 635 → 7 873 | 35 → 9 |
| 多人房 手機 河濱 中 | 16.7 → 16.7 | 16.8 → 16.7 | 16.8 → 16.8 | 117 → 50 | 14 → 4 | 2 → 0 | 6 902 → 7 008 | 30 → 9 |
| CPU 4× 手機 河濱 低 | **33.3 → 16.7** | 50.1 → 50 | 83.3 → 66.6 | 183 → 167 | 1824 → 1631 | **254 → 112** | 3 470 → 4 169 | 20 → 8 |
| CPU 4× 多人房 手機 河濱 低 | **50 → 33.3** | **133 → 50** | **200 → 67** | **283 → 167** | 1627 → 2218 | **889 → 206** | **1 902 → 4 134** | 12 → 8 |

（幀數是比賽中整場；本機 1× 的差別在雜訊裡，只有「HUD 次數」與長幀少了幾個是確定的。CPU 4× 多人房 > 33 變多，是因為幀數多了一倍：從 16 fps 變成約 34 fps，原本的 83–133 ms 變成 33–50 ms。）

### 15.4 還沒修的（Q2、Q3）

- **Q2 開場預熱**：開場第一幀建 7 台別人的車與道具特效（0.9–3 s），GO 的起跑噴射與第一次出現的道具、命中特效編 shader（33–217 ms）。做法：載入時（`kart-race` 的 loading 畫面還在時）就照名單建好別人的車與 `itemArt`／`hitArt`，倒數前 `renderer.compileAsync(scene, camera)`，噴射、變身、道具、命中特效先暫時放進場景（看不見的位置）一起編，再拿掉；量法照這一節（`--scene jank`，看「開場最長」與 `shader`／`first` 兩類）。
- **Q3，照投報率**（CPU 4× 每秒的毫秒）：
  1. **three.js 畫圖的 CPU 端**（389 ms）：低畫質 draw call 還是約 190–270，每個 draw 的 `setProgram`、uniform 是主要成本；先看遠處的車與路邊物件能不能再合併、手機低畫質關陰影 pass。
  2. **單機電腦車搬進 rAF**（127 ms，現在是 `setInterval` 16 ms，和畫面錯開時一幀要等兩次）：在 `frame` 開頭跑 `race.advance`，成本一樣，但不再插在兩幀之間；不動電腦車每一步的結果。
  3. **React 剩下的重畫**（HUD 改完約剩三分之一）：RaceView 每次重畫都重算 styled-components 的動態 class；把 HUD 拆成自己訂閱的小元件。
  4. **煞車痕**（54 ms）：只更新新的與正在淡出的那幾段，不要每幀重寫並上傳整條。
  5. **GC**：每幀建的小物件（`corners`、`look`、`trial` 的 view）；本機 1× 整場 0–3 次，優先度最低。
  6. 坡道的 `groundAt`（53 ms）與 `collideWalls` 是物理，改了要逐位元對 golden，放最後。

## 16. 比賽中每幀的 CPU：電腦車進 rAF、HUD 不再重畫整頁、煞車痕只送變的段（2026-11-30，ROADMAP Q3 第一輪，`feat/smooth-q3-race-cpu`）

照 §15.4 的投報率做了 §15.4 Q3 的第 2、3、4 項，加上 `groundAt` 不再每段配置物件。物理結果不變（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過）、畫面外觀不變。

### 16.1 做了什麼

1. **電腦車每幀跑一次，不再用 16 ms 的 `setInterval`**（`src/kart/bots/eachFrame.ts`，單機的 `BotRaceView`、挑戰的 `ChallengeView`，以及多人房房主的 `roomBots.ts`）：`requestAnimationFrame` 裡呼叫 `race.advance(now)`，步數照舊由 `botRace.ts` 的時鐘決定（60 Hz 固定步長），所以每一步的計算與結果都不變；畫面顯示時一幀最多 8 步（133 ms），落後的部分下幾幀追回（同 §15.3 第 2 點）；分頁隱藏時（沒有 rAF）才開計時器，照舊能追。計時器在畫面顯示時完全不開，兩幀之間不再被電腦車插隊。
2. **HUD 改成自己訂閱**（`src/kart/hudStore.ts`）：迴圈交出的 HUD 不再是 `RaceView` 的 state，而是一個小 store；只有 `Hud`、BOOST 按鈕（`TouchControls`，而且只在按鈕外觀變時）、噴射遮罩、隊伍量表自己訂閱、自己重畫。`RaceView` 整頁（含所有 styled-components 的動態 class）不再因速度、集氣、噴射剩餘量重畫。量測加了 `RaceView` 自己的 render 次數（`jank.ts` 的 `renders`，`kart-fps.mjs` 印「race-screen renders/s」）。
3. **煞車痕只寫、只送正在變的段**（`src/kart/art/effects.ts`）：煞車痕是每台車一個環（自己 6 000 段、別人 1 200 段）。以前只要還有痕跡，每幀把整個環的透明度重算並整條上傳（自己的車一幀 384 kB，八台車都是）。現在新鋪的一段在鋪的時候寫好透明度並用 `addUpdateRange` 只送那 12／16 個數；每幀只重算「正在淡出」的那一段（依鋪的順序是連續的，最多兩段範圍），保持全黑的新段與已經淡完的舊段不碰。`tests/kart/skidMarks.test.ts` 跑 5 200 幀（含環被蓋過、中間停鋪讓痕跡淡完），逐段比對透明度與舊做法逐位元相同，且每個變了的數都在送出的範圍內（舊程式也過同一個比對）。
4. **`groundAt`**（`shared/kart/terrain.ts`）：最近段的高度與坡度改存成數字，最後才組一個物件；以前每找到更近的一段就配置一個物件（每個物理步好幾個）。同樣的算式、同樣的順序，golden 逐位元相同。沒有做「快取上一段索引」：那會改變搜尋，不保證逐位元相同。

沒做的（第 4 項的其他部分）：靜態賽道物件 `matrixAutoUpdate=false`——賽道佈景有十幾個模組各自有動畫（水、燈塔、摩天輪、障礙物），沒有逐一確認哪些不動之前不敢關；畫面外的車跳過動畫——會讓回到畫面時的動畫狀態跳一下，不算「外觀不變」。

### 16.2 前後數字（CPU 4×，手機 844×390@3，困難 7 台、道具賽、3 圈）

同一個 `vite preview` 輪流換 `dist`（前＝`main` 加上 render 計數，後＝這個分支）。**這次量的時候機器很吵**：另一個 agent 同時在跑、記憶體只剩幾百 MB，同一個設定前後兩次可以差到 p50 33 ↔ 50 ms，最後一輪還被系統因記憶體不足中止，有兩組只剩一邊。漁港與竹圍的前後兩次在換 `dist` 時有一次舊的 preview 沒關掉，標籤對調了：用「race-screen renders/s」辨認（前約 9 次/秒，後約 2 次/秒，這個數字和機器忙不忙無關），下表已照辨認結果放。

| 情境 | p50 前 → 後 | p95 | p99 | 最長 | > 50 ms 幀 | 比賽中幀數 | RaceView render/秒 | JS ms/秒（全部） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 單機 河濱 低 | 50.1 → **33.4** | 99.9 → **66.6** | 116.7 → **83.3** | 233 → 183 | 890 → **260** | 1 720 → 2 567 | 9.4 → **2.2** | 815 → 792 |
| 單機 大屯（坡道）低 | 50 → **33.5** | 83.3 → **66.7** | 116.7 → **83.4** | 250 → 233 | 822 → **419** | 2 153 → 2 627 | 9.8 → **1.7** | 811 → 797 |
| 多人房 河濱 低 | 49.9 → 50 | 83.3 → **66.8** | 100 → 99.9 | 250 → 200 | 599 → 744 | 2 493 → 2 299 | — → 2 | 703 → 705 |
| 單機 河濱 中 | 66.6 → 66.7 | 100 → 116.6 | 133 → 150 | 350 → 233 | 947 → 1 057 | 1 645 → 1 448 | — → 2.1 | 842 → 838 |

（多人房與中畫質的「前」是同一天稍早單獨量的那次，不是輪流量的，機器負載不同，只能看趨勢；多人房 大屯的「後」與中畫質的輪流「前」被中止。）

讀法：

- **確定的**：`RaceView` 整頁重畫從每秒約 9 次降到約 2 次（剩下的是名次、道具、提示等真的會變的東西）。這個數字不受機器負載影響。
- **單機低畫質**兩張圖都是 p50 從 50 回到 33 ms（約 20 → 30 fps）、p95 從 83–100 降到 67 ms、> 50 ms 的幀少一半到七成。電腦車不再插在兩幀之間是主要原因：以前 16 ms 的計時器在 CPU 跟不上時剛好落在下一幀要開始前，整幀被往後推一格（vsync 下就是 33 → 50 ms）。
- **JS 總量**幾乎不變（約 −1～−3 %）：電腦車的工作是搬家不是變少；React 與煞車痕省下的大約是每秒幾十 ms 量級，在這台機器的雜訊裡。§15 的 profile 估計：React 剩下的重畫約 30–60 ms/秒、煞車痕 54 ms/秒（重算 21＋上傳 33）大部分省掉、`groundAt` 的配置只少了 GC 壓力。這次記憶體不足，沒有重跑 profile 拆每一項的實際 ms（16.3 第 1 點）。
- **多人房**與**中畫質**看不出差別：多人房的瓶頸是畫圖（房主 CPU 4× 時畫圖本身就超過 33 ms），中畫質更是如此；這兩個要靠 Q3 的下一輪（three.js 畫圖的 CPU 端）。

### 16.3 下一步

1. 機器空的時候重量一次（同一張表，輪流量，至少各兩次），並用 §15.1 的 CPU profile 拆出 React、煞車痕、電腦車、`groundAt` 各自的 ms/秒。
2. **Q3 第二輪：three.js 畫圖的 CPU 端**（§15 的 389 ms/秒，現在最大）：低畫質手機關陰影 pass、遠處車與路邊物件再合併減 draw call；靜態賽道物件 `matrixAutoUpdate=false`（先列出每個佈景模組會動的物件，只凍結其他的）。
3. GC：每幀建的小物件（`corners`、`look`、`trial` 的 view）。

## 17. three.js 畫圖的 CPU 端：拆開、少換 shader、少畫幾筆、藏起來的不算位置（2026-11-30，ROADMAP Q3 第二輪，`feat/smooth-q3-draw-cpu`）

### 17.1 先拆開（CPU profile）

`kart-fps.mjs --scene jank` 多了 `--profile 15`（GO 後 20 秒起取 15 秒的 CDP Profiler，照函式算「含呼叫的」ms/秒，加上自身時間前 40 名；`--callers a,b` 印這些函式是誰叫的），每列也印比賽中每幀的 draw call 數（包住的 WebGL，所有 pass）。build 用 `vite build --minify false`，手機 844×390@3、CPU 4×、河濱、困難 7 台、1 圈。另外暫時在 `node_modules/three` 加計數（沒留下）：每幀每個材質的 draw 數、`setProgram` 判定要換 shader 的次數與原因。

| ms/秒（CPU 4×，含呼叫） | 低 前 | 低 後 | 中 前 | 中 後 |
| --- | --- | --- | --- | --- |
| `Scene.draw`（我們的整幀畫圖） | 393 | 351 | 485 | 416 |
| `WebGLRenderer.render`（含陰影、後處理） | 383 | 336 | 471 | 401 |
| `renderObjects`（主場景每個 draw） | 270 | 240 | 297 | 255 |
| 其中 `setProgram`（shader、uniform） | 169 | 135 | 219 | 181 |
| 其中 `getProgram`＋`getParameters`（重新找 shader） | 32＋18 | **0** | 46＋25 | **22＋10** |
| `updateMatrixWorld`（整棵樹的位置） | 36 | 24 | 40 | 23 |
| `projectObject`（裁切、排序） | 66 | 60 | 65 | 51 |
| 瀏覽器原生（WebGL 指令，`(program)`） | 237 | 249 | 187 | 192 |
| 每幀 draw call | 192 | 177 | 233 | 212 |

（前後是不同時間各量一次，機器負載不同；看相對大小與「重新找 shader」這種與負載無關的數。）

找到的：

1. **每幀 10–20 次「重新找 shader」**：three.js 對「透明＋雙面」的材質畫兩次（先背面再正面），每次改 `material.side` 都把材質版本加一，下一次畫就重算整組 shader 參數與 cache key（`getProgram`、`getParameters`）。我們這種材質有速度線、噴射火焰、噴射光帶（每台車兩條）、震波環、漁港燈籠光柱，全是**加法混合、不寫深度**。另外中畫質：陰影 pass 共用的深度材質在「instanced」與「一般」物件之間輪流換（每幀 2 次），駕駛的蒙皮四肢與車身共用同一個 paint 材質、「蒙皮」與「不蒙皮」輪流換（每幀 2 次）。
2. **畫了看不到的東西**：別人的車從來不鋪發光甩尾痕，但那條網格每幀照畫（每台 1 筆）；煞車痕全部淡完也照畫；某些密度下數量 0 的 instanced 物件（看台找不到位置）照樣設 shader 畫 0 個（河濱低畫質 4 筆）；起跑拱門 14 段各自一個材質（14 筆，中畫質陰影再 14 筆）。
3. **藏起來的也算位置**：`updateMatrixWorld` 不管 `visible`，每幀走整棵樹（約 1 100 個物件，其中車約 600–900 個）。遠處的車藏起近版（低畫質每台約 20 個、中畫質約 65 個，含駕駛骨架），近處的車藏著遠版（2 組約 26 個），還是每幀算位置。賽道佈景只有 130–280 個物件（會動的只有摩天輪等），凍結靜態佈景的效益估計每秒幾 ms，這輪沒做。
4. 其他照大小：瀏覽器原生 190–250（跟 draw 數走）、`groundAt` 約 45（其中畫圖端 `roadHeight`、`pitchOf`、高度保持約 27）、別人車的動畫 12、`collideWalls` 18。陰影 pass 本身（中畫質）約 15 筆、含遍歷約 47 ms/秒，不大。

### 17.2 做了什麼（外觀不變）

1. **加法混合、不寫深度的雙面材質一次畫完**（`forceSinglePass`：`effects.ts` 火焰、光帶、震波；`speedLines.ts`；`harbourArt.ts` 燈籠光柱）：加法與順序無關，畫面相同，每幀少 10–20 次重新找 shader、少 5–10 筆 draw。`tests/kart/drawCost.test.ts` 檢查：沒有還會被畫兩次的透明雙面材質，而且開了一次畫完的都是加法、不寫深度。
2. **陰影的 instanced 物件有自己的深度材質**（`trackArt.ts`，與 three.js 內建的那個一樣的 `MeshDepthMaterial`），**駕駛蒙皮四肢有自己的 paint 材質**（`kartModel.ts`，同參數同 shader；遠版合併時照舊和車身 paint 併成一筆，`kartParts.ts` 的 `mergeAs`）。加上第 1 點，**每幀重新找 shader 的次數從 10–20 次變 0**（暫時計數量的，河濱中、大屯低與中）。
3. **看不到的不畫**：甩尾發光痕與煞車痕沒有東西顯示時 `visible = false`（`effects.ts`）；賽道上數量 0 的 instanced 物件藏起來（`trackArt.ts`）；起跑拱門 14 段併成一個網格，各段顏色放進頂點色（白色材質乘頂點色＝原本各段材質的顏色，32 位元精度相同，測試逐段比對）（`festival.ts`）。
4. **藏起來的移出樹**（`kartModel.ts` 的 `detail`）：遠處的車把只有近版網格的部分（不含帶噴射火焰的噴嘴、不含之後加上去的東西）從車架上拿下，換上遠版；回到近處再放回去、拿下遠版。被拿下的不算位置，放回的那一幀由車架帶著重算。測試檢查來回一次後樹上的東西一樣、噴嘴一直在。

物理沒動（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過）。

### 17.3 前後數字（CPU 4×，手機 844×390@3，困難 7 台、道具賽、2 圈）

同一個 `vite preview` 輪流換 `dist`（前＝`origin/main`，後＝這個分支），前、後、前、後各量一輪，每組 2 次取中位數。量之前記可用記憶體：第一輪「前」只有 2.4 GB、另一個 agent 的 node 程序 7 個（機器忙），其他三輪 3.9–4.2 GB、node 2–4 個，所以第一輪的「前」偏差。draw call 與每秒 JS 跟負載關係小，先看這兩欄。

| 情境 | p50 前 → 後 | p95 | > 50 ms 幀 | 比賽中幀數 | draw call／幀 | JS ms/秒（全部） |
| --- | --- | --- | --- | --- | --- | --- |
| 單機 河濱 低 | 25 → **16.7** | 66.7 → **33.4** | 199 → **24** | 2 429 → 3 398 | 186 → **165** | 764 → 705 |
| 單機 大屯 低 | 25 → **16.7** | 66.8 → **33.4** | 302 → **25** | 2 425 → 4 046 | 188 → **160** | 778 → 689 |
| 單機 河濱 中 | 58 → **16.7** | 91.7 → **50** | 512 → **97** | 1 365 → 2 747 | 219 → 219 | 819 → 776 |
| 單機 大屯 中 | 41.7 → **16.7** | 91.7 → **41.7** | 460 → **56** | 1 882 → 3 506 | 219 → **200** | 826 → 763 |
| 多人房 河濱 低 | 25 → 16.7 | 58.3 → 50 | 138 → 130 | 2 789 → 3 310 | 180 → **165** | 678 → 652 |
| 多人房 大屯 低 | 33.2 → **16.7** | 50 → 50 | 87 → 77 | 3 362 → 3 818 | 186 → **168** | 684 → 654 |
| 多人房 河濱 中 | 33.3 → 41.7 | 58.4 → 66.7 | 171 → 306 | 2 390 → 2 092 | 221 → 212 | 725 → 717 |
| 多人房 大屯 中 | 33.4 → 33.3 | 66.8 → 58.4 | 410 → 297 | 2 263 → 2 605 | 221 → **205** | 739 → 715 |

各次：單機的後兩次都比兩次前好（例如河濱 低 > 50 ms：前 343、54，後 34、14；河濱 中：前 649、375，後 67、126），第二輪（兩邊機器都空）也是。多人房 河濱 中 的兩次後是 538、73，前是 226、116，雜訊比差別大，看不出變好或變壞。

讀法：

- **確定的**：每幀重新找 shader 10–20 → 0 次；draw call 少 8–15 %（河濱 中 沒少：這張圖的拱門與看台在中畫質本來就在，少的被當時場上的道具、特效抵掉，profile 那次是 233 → 212）；每秒 JS 少 3–11 %；`updateMatrixWorld` 少 1/3 到 1/2。
- **單機**低、中畫質都回到 p50 16.7 ms，> 50 ms 的幀少七到九成（含第一輪「前」偏高的部分；只看第二輪也是 54 → 14、150 → 20、375 → 126、275 → 53）。
- **多人房**：低畫質 p50 回到 16.7、其他欄差不多；中畫質看不出差別。房主除了畫圖，還跑 7 台房間電腦車與房間同步，長幀多半是「幀外的 long task」，下一步要拆的是那一塊。

### 17.4 下一步

1. 多人房房主的幀外工作（房間電腦車、同步訊息、React），用 `--profile --room` 拆。
2. draw call 還有約 160–220：每台車的路面光暈＋頭燈光（2 筆×8，加法、可併成一個 instanced）、遠版車還有 7–11 筆（同參數只差顏色的材質可用頂點色併）、道具箱（外殼＋核心每個 2 筆，可 instanced，透明外殼要每幀排序）、大屯的蒸氣（15 個各自材質）。
3. 畫圖端的 `groundAt`（約 27 ms/秒）：每台車每幀量高度、俯仰、側傾好幾次，可以只在位置變時重算。
4. 靜態賽道佈景凍結位置：效益小（佈景只佔樹的一成多），排在後面。

## 18. 開場前預熱：建好、編好、上傳好才拿掉載入畫面（2026-11-30，ROADMAP Q2，`feat/smooth-q2-prewarm`）

§15.2 的第 3、4 點：開場第一幀建 7 台別人的車與道具特效（CPU 4× 2–3 s），GO 的起跑噴射與第一次出現的道具、命中特效才編 shader、才上傳 geometry／貼圖。這一節把這些都搬到載入畫面還在的時候，分段做、每段讓出一幀。

### 18.1 做了什麼

1. **`KartScene.prewarm(plan, progress)`**（`Scene.ts`，做法在 `art/warm.ts`）：
   - 照名單先建好別人的車（房間在 `loading` 時 `net.others()` 已經把每台車放在格位上，所以名單就是它，id、車款、駕駛、服裝都對得上，`others()` 之後直接沿用）、道具賽的 `itemArt`／`hitArt`（道具箱、護盾、鏡子各一個、每種 shot 一個，放好後再拿掉）、可能出現的幽靈車。一台車一段。
   - 場景的子物件切成約 160 個 mesh 一片：每片先 `renderer.compileAsync(片, camera, scene)`（`KHR_parallel_shader_compile`，驅動在背景編；沒有 `compileAsync` 就 `compile`），**render target 設成比賽畫場景用的那一個**（有後處理時是 `post.ts` 的場景緩衝，沒有時是 canvas），program 的快取鍵（色彩空間、tone mapping、燈數、材質本身，#186 之後與材質一一對應）才會和比賽時一樣；再畫一次這一片：裡面藏起來的全部打開（噴射火焰、粒子批次、遠版車、陰影替身）、不做視錐裁切，用 scissor 只畫 1 個像素，觸發 geometry 與貼圖上傳，畫完把每個 `visible`／`frustumCulled` 還原。別人的車再切到遠版做一次。**含燈的物件不動**（燈數是每個 program 的鍵，改了會多編一套）。最後照常畫一整幀（後處理的 shader 也編好）。
   - 團體鏡頭的角度（`pickGroupAngle`，對整個賽道打很多條射線，CPU 4× 約 1.4 s，原本在倒數第一幀）也在這時算，一個角度一幀（`director.ts` 的 `groupAngleSteps`）。
2. **載入畫面等預熱做完**：`startSpikeLoop`／`startWatchLoop` 多了 `onWarm`；給了就不畫、不前進，進度交給頁面，`KartLoading` 的進度條接在下載之後（`kartLoad.ts` 的 `withWarm`）。房間（含單機對電腦）的「loaded」等預熱完才送，所以團體鏡頭不會開在還在建車的畫面上；預熱完後再在載入畫面後面畫 3 幀，讓比賽畫面第一次 render（計時、開場卡片等幾十個元件，CPU 4× 約 1.4 s）也在載入畫面後面。
3. **四種模式同一套**：多人房、單機對電腦（都是 `RaceView`）、重播、觀戰（`watchLoop` 用第一幀的車與道具當名單）。計時賽、駕訓、挑戰、編輯器試跑沒給 `onWarm`：預熱照樣在旁邊跑（畫在 1 個像素或場景緩衝裡，看不到），不擋畫面。用處理器畫圖時（沒有 GPU，瀏覽器測試）只建車與道具，不先編譯與畫：軟體編譯每個 shader 很慢，e2e 的觀戰者會晚到比賽結束。
4. **量法**（`jank.ts`、`kart-fps.mjs --scene jank`）：多記 GO 前一刻與最後一幀 GPU 拿著的 programs／geometries／textures（GO 後新增幾個）、每一個「第一次」那幀的間隔（不只長幀）、GO 前後 2 秒的長幀、從按開始到 GO 的秒數、預熱花的時間與每段的時刻；「載入」的長幀算到載入畫面拿掉為止。

不碰物理（`flatGolden`、`branchGolden` 照舊過）、不改外觀（預熱畫的東西都在 1 個像素或下一幀會整個重畫的場景緩衝裡）。`tests/kart/warm.test.ts`：畫完每個 `visible`、`frustumCulled`、render target、scissor 都還原，燈不被打開或藏起來，compile 用的是比賽的 render target。

### 18.2 前後數字（CPU 4×，手機 844×390@3，困難 7 台、道具賽、1 圈，單機對電腦）

同一台機器、一次只開一個 `vite preview`，前（`origin/main` 加上 18.1 第 4 點的量法）、後、前、後輪流，每組 2 次取中位數。可用記憶體第一輪「前」3.6 GB（另一個 agent 的 node 7 個），其他 4.4–4.5 GB。

| 情境 | 開場最長幀 前 → 後 (ms) | 開場 > 50 ms | GO ±2 s 最長 | 第一次噴射／道具／命中那幀 | GO 後新編 program／geometry／texture | 按開始到 GO (s) |
| --- | --- | --- | --- | --- | --- | --- |
| 河濱 低 | 3 708 → **83** | 18.5 → 3 | 242 → 133 | 200／84／142 → **117／50／42** | 9／177／10 → **0／0／0** | 17.1 → 15.1 |
| 大屯 低 | 4 683 → **75** | 23 → 2 | 250 → 142 | 167／75／25 → **92／50／42** | 7／145／9 → **0／0／0** | 16.8 → 15.2 |
| 河濱 中 | 4 292 → **108** | 25.5 → 16 | 217 → 150 | 217／100／100 → **100／59／50** | 9／171／10 → **0／0／0** | 17.8 → 16.7 |
| 大屯 中 | 6 250 → **117** | 33.5 → 16.5 | 208 → 133 | 175／67／67 → **125／25／42** | 7／161／10 → **0／0／0** | 19.9 → 17.2 |

（「前」的開場最長幀就是倒數第一幀：建車＋算團體鏡頭角度＋第一次 render；載入畫面這時已經拿掉，玩家看到的是凍住的格位。預熱本身 CPU 4× 2.8–3.7 s，分成十幾段，每段 ≤ 約 330 ms，進度條一直在動。）

讀法：

- **確定的**：GO 之後不再編任何 shader、不再上傳 geometry 或貼圖（四個情境、兩次都是 0）；開場（團體鏡頭與倒數）的最長幀從 3.7–6.3 s 變成 75–117 ms。
- **按開始到 GO 反而少 1–2.7 s**：以前「loaded」在建好場景後馬上送，房間的開場計時已經開始，第一幀卻凍了 3–6 s，等於開場被吃掉一段又要等；現在載入畫面多留約 3 s，但開場一開始就是順的。
- 第一次噴射那幀還有 90–125 ms：program 都已經在了（0 個新編），剩下的是 GO 那一刻同時發生的事（起跑、電腦車開動、HUD 第一次換、音效），屬於 Q3 的幀內與幀外工作。GO ±2 s 的 > 33 ms 幀數沒少（64–77），那是 CPU 4× 本來就跟不上的一般幀。

### 18.3 下一步

1. 多人房（`--room`，要 Worker）再量一次確認「loaded」延後後所有人的開場還是同時（設計上一樣：房間等最後一個 loaded 才開始）。
2. GO 那一刻的 90–150 ms：拆 GO 幀裡的電腦車開動、HUD 與音效（Q3）。
3. 載入前段還有一個 2–3 s 的長幀（引擎 chunk 解析與建賽道），在預熱之前；可以把 `createKartScene` 的賽道建構也切段。

## 19. 每幀少配置、GO 那一幀拆開、建場景切段（2026-12-01，ROADMAP Q3 第三輪，`feat/smooth-q3-gc-go`）

§15.4 第 5 點（GC）、§18.3 第 2、3 點。物理結果不變（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過）、畫面與建出來的場景不變。

### 19.1 量法（加的）

- `kart-fps.mjs --scene jank --heap 15`：GO 後 20 秒起 15 秒的**取樣配置剖析**（CDP `HeapProfiler.startSampling`，每 4 kB 取一次，連被回收的也算），照函式與呼叫鏈印每秒配置幾 kB。build 用 `vite build --minify false`。
- `--moments`：從按開始到 GO 後 2 秒錄 CPU profile，切出 GO 那一幀與之後 0.5 s 最長的兩幀各自的函式；`/kart` 頁面自己的載入另錄一段，照「沒有 idle 的連續忙碌」切出最長的幾段。
- `jank.ts` 多記比賽中每一次回收（相鄰兩幀 JS heap 少了 1 MB 以上，`gcs`）與其中落在長幀的（`gcsLong`），以及 GO 那一幀的間隔與 JS 時間。

### 19.2 每幀配置（GC）

剖析（CPU 4×，河濱低畫質，困難 7 台道具賽）每秒配置 **12.9 MB**，前幾名：每台車的特效 `effects.update` 1.45 MB（後輪兩角每幀新陣列與物件、每幀新建的 `throwSpark` 閉包、噴射火焰粒子每顆一個 `toWorld` 物件、緞帶每個點兩個陣列字面值、熱浪物件）、電腦車每步兩次的 `othersOf`（每台別的車一個物件，含 `...{ y }` 展開）1.29 MB、`nearestRoadPoint` 的 `forEach` 閉包（被捕捉的最近距離每次改都是新的 number）0.67 MB、速度線每條每幀兩個陣列字面值 0.35 MB、`speedCapFor` 每幀為每台車算兩整份 tuning、`raceProgress` 的閉包與陣列。物理本身（`stepClassic`、`groundAt` 每步回傳新狀態）沒動。

改法：模組或實例層級的暫存（後輪兩組角輪流用、永遠不寫到「上一段是從哪裡鋪的」那一組；噴射口、熱浪、別人的車的位置各一個可重寫的物件；`throwSpark` 提到外層）、陣列字面值改成直接寫進 typed array（同樣的值、同樣的 float32 轉換）、`forEach` 改 `for`（同樣的加法順序）、電腦車的 `othersOf` 重用同一個清單與物件（讀的人都是當下讀完不留：碰撞、拖吊、看前方）、`speedCapFor` 每款車算一次存起來、`raceProgress` 沒有分岔的賽道直接用數字算（同樣的算式）。

結果：**每秒配置 12.9 → 8.9 MB（−31 %）**；剩下最多的是物理回傳的新狀態（`stepClassic`、`groundAt`、`settleTerrain` 合計約 1.5 MB/秒）、電腦車的路線判斷（`pursuit`、`turnAhead`，`roadDirection` 回傳物件）、three.js 自己的 uniform 比較。

比賽中的回收次數（`gcs`，1 圈約 45 秒，四輪前後輪流各 4 次中位數）沒有跟著明顯變少：河濱低 35.5／40 → 28.5／39、大屯低 32／46 → 29／40（前兩個數是第 1–2 輪、後兩個是第 3–4 輪），中畫質在雜訊裡。落在長幀的回收（`gc` 類長幀）也差不多（低畫質每場 8–22 次）。V8 的新生代會隨配置速度自己調大小，配置少三成不一定少三成次數；每次回收在 CPU 4× 只造成 33–50 ms 的一幀，而 CPU 4× 本來每幀就在 33–50 ms，回收不是主要的卡頓來源。

### 19.3 GO 那一幀

`--moments` 切出來（CPU 4×，河濱低，兩次）：GO 那一幀本身 17–33 ms；之後的「第一次起跑噴射」那幀 67–100 ms、再下一兩幀 83–100 ms。這幾幀的內容與一般比賽中的幀一樣：畫圖（`Scene.draw` 32–35 ms）、瀏覽器原生（WebGL 指令，21–27 ms）、等 vsync／GPU（idle 13–21 ms）、電腦車 2 ms 上下；**HUD 的 React、音效（`setTargetAtTime` 等 < 2 ms）、電腦車開動都不到幾 ms**，shader 與上傳自 #188 起是 0。多出來的是起跑噴射的火焰、火花、光圈第一次大量出現（GPU 填色）加上 vsync 把 40 ms 推成 50、83 ms。所以這一輪沒有把什麼「提前」：能提前的（編譯、上傳、建車）#188 已經提前了，剩下的是一般畫圖成本。

### 19.4 載入前段長幀：建場景切段

- `createKartScene` → `kartSceneSteps`（generator）：renderer 照舊在第一段（沒有 WebGL 的頁面一樣當場知道），之後在賽道各部分、車漆的天空、自己的車之間讓出。`buildTrackArt` → `trackArtSteps`（每個 `// ──` 段落之間，加上高度場前的幾個計畫）、`buildHillGround` → `hillGroundSteps`（每 1 500 個頂點）、`buildFestival` → `festivalSteps`、`localPlan` → `localPlanSteps`、`scatter` → `scatterSteps`（每 1 500 次嘗試；大屯的草 900 株是單一最大塊）。原本的同步函式都還在（`drain` 一次跑完），編輯器、觀戰與測試建出來的完全一樣；generator 只是在中間停，順序、亂數都不變。
- `startSpikeLoop`：第一段同步跑，其餘用 `runSteps` 每幀最多做約 40 ms 再讓出（`art/steps.ts`），建好才進原本的迴圈（`runSpikeLoop`）。建到一半離開：把剩下的跑完再 `dispose`。
- 團體鏡頭的角度（§18）原本一個角度一段（CPU 4× 0.4–0.9 s），改成一台車的視線一段，同樣用 `runSteps`。
- Node 量每一塊（1×、測試環境）：河濱最大一塊 118–282 → 46–49 ms（盛會佈置），大屯 436–646 → 39–53 ms（原本是在地計畫的草）；整個 `trackArtSteps` 總時間不變。

`kart-fps` 的「載入最長幀」（從進 `/kart` 到預熱完）沒有跟著變小（河濱低 734 → 759、大屯低 459 → 392、河濱中 1 150 → 1 209、大屯中 508 → 433 ms，第 3–4 輪中位數）：現在剩下的最長幀是**第一次畫**——`/kart` 選單後面的自由跑與比賽第一次的車漆天空（PMREM）在同一幀同步編 shader（profile：`WebGLUniforms` 的 `onFirstUse` 500–700 ms），不是建賽道。建賽道本身在 profile 上從一整段 0.7–1.5 s 變成每段 ≤ 約 40 ms＋最大一塊。

### 19.5 前後數字（CPU 4×，手機 844×390@3，困難 7 台、道具賽、1 圈）

同一個 `vite preview`、一次一個，前（`origin/main` 加上 19.1 的量法）、後輪流。量的時候機器很忙（另外的 agent 開著約 30 個 Chromium 程序，可用記憶體 2.6–5.2 GB），同一個設定前後兩次可差到 p50 16.7 ↔ 50 ms；下表是第 3–4 輪（四種情境，各 2 次中位數）。

| 情境 | 比賽中回收 前 → 後 | 其中長幀 | GO 那幀 (ms) | 第一次噴射那幀 | 載入最長幀 | p50 | p95 | > 50 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 河濱 低 | 40 → 39 | 8.5 → 10 | 17 → 50 | 42 → 125 | 734 → 759 | 16.7 → 16.7 | 33.4 → 50 | 19 → 72 |
| 大屯 低 | 46 → 40 | 9 → 15.5 | 34 → 17 | 75 → 75 | 459 → 392 | 16.7 → 25 | 33.4 → 50 | 10 → 68 |
| 河濱 中 | 23.5 → 23.5 | 5.5 → 6.5 | 50 → 59 | 75 → 92 | 1 150 → 1 209 | 16.7 → 25 | 50 → 50 | 45 → 87 |
| 大屯 中 | 22.5 → 25.5 | 6 → 10 | 109 → 84 | 109 → 100 | 508 → 433 | 25 → 25 | 67 → 58 | 134 → 98 |

讀法：第 4 輪「後」的兩次正好碰上機器最忙（比賽中幀數 1 380–1 420 vs 其他 1 900–2 200），把後的中位數拉壞；只看第 3 輪兩邊幾乎一樣。另外做了一次 A-B-B-A（河濱低，後／前／前／後）：比賽中回收 32、31 vs 30、39 次；幀內 JS 488、452 vs 525、484 ms/秒（後少約 6 %）；p50 33.3、33.3 vs 33.3、16.8，> 50 ms 65、203 vs 72、91（最後一次後碰上機器忙，幀數只有 1 078）。**確定的只有：每秒配置少 31 %、建場景不再是一整段長任務；比賽中的幀間隔、回收次數、GO 那幾幀在這台忙碌的機器上看不出差別，也沒有變壞的跡象（每秒 JS 在雜訊內）。**

### 19.6 還剩什麼

1. **第一次畫的同步編譯**：`/kart` 選單後面的自由跑沒有預熱就畫（計時賽、駕訓、挑戰也是），第一幀與車漆天空的 PMREM 各同步編一次 shader（CPU 4× 0.5–1.4 s）。可以讓這些模式也等 `compileAsync` 完再畫第一幀（要決定這段時間畫面顯示什麼）。
2. 物理每步回傳新狀態（約 1.5 MB/秒）：要逐位元對 golden，收益只在 GC 次數，排在後面。
3. GO 那幾幀：起跑噴射第一次的 GPU 填色；可以在倒數最後一秒先讓噴射火焰以 0 長度畫幾幀，但這是外觀時機的改動，先不做。

## 20. 沒有預熱的模式也先預熱：計時賽（`/kart` 選單後面的自由跑）、駕訓班、挑戰、編輯器試跑、重播與觀戰的建場景（2026-12-01，ROADMAP Q2 補充，`feat/smooth-q2-solo-prewarm`）

§19.6 第 1 點。§18 的預熱只有給了 `onWarm` 的模式（多人房、單機對電腦、重播、觀戰）會等；其他模式第一幀照畫，`prewarm` 在旁邊跑也來不及，第一幀同步編整個場景的 shader。

### 20.1 做了什麼

1. **每個模式都等預熱完才畫第一幀**（`spikeLoop.ts`：`warming` 一律從 true 開始；`onWarm` 只決定有沒有人聽進度）。計時賽與 `/kart` 選單（`SpikePage`）、駕訓班（`SchoolView`）、挑戰的任務與獎牌賽（`ChallengeView` 兩處）、編輯器試跑（`TestRun`）都給 `onWarm`，載入畫面在預熱完之前不拿掉，進度條接在下載之後（`withWarm`，和 §18 同一套）。換賽道、畫質、車款時 `SpikePage` 把進度歸零、再顯示一次載入畫面（以前是空白畫布）。這些模式用的是 `prewarm` 的輕量版本：沒有別人的車、不是道具賽就不建道具，只 `compileAsync`＋每片 1 像素畫一次＋最後一整幀；計時賽的幽靈車照 §18 建好。
2. **車漆天空（PMREM）先在背景編**（`art/kartParts.ts` 的 `kartEnvironmentSteps`）：`PMREMGenerator.fromScene` 會畫 5 個 program（房間的天頂、面板、背景盒、模糊、GGX 濾鏡），以前在建場景的那一段同步編。現在先用 `compileAsync` 把它們交給驅動（render target 與 tone mapping 和 `fromScene` 一樣，program 的鍵才對得上；模糊與 GGX 的材質要讀 three 0.186 的私有欄位，讀不到或沒有 `compileAsync` 就照舊同步），把 promise `yield` 出去；`runSteps` 等它好了（期間畫面照常有幀）才做 `fromScene`。`drain`（編輯器、大廳、頒獎台、測試）不等，結果一樣。`art/steps.ts` 的 `Steps` 因此可以 `yield` promise。
3. **重播與觀戰也切段建場景**（`watch/watchLoop.ts`）：原本 `createKartScene` 一次建完（一整段長任務），改成和比賽一樣 `kartSceneSteps`＋`runSteps`，PMREM 也在背景編。
4. **量法**：`jank.ts` 多記第一個畫在畫面上的幀（`shown`）與那幀畫之前 GPU 拿著的東西（`atShown`）；`kart-fps.mjs --scene entry`（`--entry menu|school|challenge`）：從進頁（或按下開始）到第一幀後 3 秒的最長幀、> 50 ms 幀數、到第一幀的時間、第一幀之後新編的 program／geometry／texture。

物理沒動（`tests/kart` 全過，golden 照舊），外觀沒動（預熱畫的都在 1 個像素或下一幀整個重畫的緩衝裡；環境貼圖用同樣的場景、同樣的參數做）。e2e 用處理器畫圖時照 §18 只建不編。

### 20.2 前後數字（CPU 4×，手機 844×390@3）

同一台機器、一次一個 `vite preview`，前（`origin/main` 加上 20.1 第 4 點的量法）、後、前、後輪流，各 2 次；可用記憶體 4.5–5 GB。格子裡是兩次的值。

**進入（`--scene entry`）**：最長幀 → 第一幀後新編 program；到第一幀 (s)

| 入口 | 畫質 | 最長幀 前 → 後 (ms) | 第一幀後新編 program 前 → 後 | 到第一幀 前 → 後 (s) |
| --- | --- | --- | --- | --- |
| 計時賽 河濱 | 低 | 750／850 → **383／383** | 29 → **0** | 2.5／3.0 → 3.6／3.7 |
| 計時賽 大屯 | 低 | 867／783 → **417／417** | 28 → **0** | 2.9／2.7 → 3.7／3.9 |
| 計時賽 河濱 | 中 | 1 233／1 117 → **400／400** | 38 → **0** | 2.9／2.6 → 3.7／6.2 |
| 計時賽 大屯 | 中 | 1 083／1 117 → **367／450** | 36 → **0** | 3.0／4.9 → 4.3／5.0 |
| 駕訓班 第一課 | 低 | 600／633 → **433／367** | 27 → **0** | 1.4／1.4 → 2.0／2.3 |
| 駕訓班 第一課 | 中 | 1 033／983 → **383／433** | 38 → **0** | 1.7／2.3 → 2.6／2.6 |
| 挑戰 第一關 | 低 | 783／900 → **400／417** | 35 → **0** | 2.0／2.7 → 2.7／2.9 |
| 挑戰 第一關 | 中 | 1 050／1 050 → **583／450** | 48 → **0** | 2.1／2.0 → 3.6／4.1 |

（計時賽是直接開 `/kart?track=…`，含頁面本身與引擎 chunk 的載入；駕訓、挑戰從按下開始算。）「前」的最長幀就是第一幀（同步編 27–48 個 program，0.6–1.2 s，玩家看到凍住的畫面）；「後」第一幀之後最長 33–167 ms，最長幀移到第一幀之前、載入畫面還在的時候。

**單機對電腦（`--scene jank --laps 1`，困難 7 台道具賽）**：載入最長幀 河濱低 683／750 → **500／383**、大屯低 683／800 → **400／383**、河濱中 1 050／1 100 → **433／400**、大屯中 1 217／1 100 → **400／383** ms（`/kart` 選單後面的自由跑與車漆天空不再同步編）；GO 後新編 program 前後都是 0；按開始到 GO 前 11.9–15.5 s、後 12.4–16.2 s（雜訊內）。

讀法：

- **確定的**：所有入口第一幀之後新編 program 都是 0（前 27–48 個）；進入的最長幀 0.6–1.2 s → 0.37–0.58 s，中畫質降最多。
- **代價**：到第一幀晚了約 0.6–1.5 s（中畫質個別一次 3 s，機器忙）：以前第一幀很早出來，但它本身就凍住 0.6–1.2 s，之後幾幀也還在上傳；現在等到能順順畫才拿掉載入畫面，進度條一直在動。
- 剩下的 370–580 ms 長幀在第一幀之前（引擎 chunk 解析、React 首次掛上頁面與 HUD、建自己的車），不是 shader。

### 20.3 還剩什麼

1. 第一幀之前的 0.4–0.6 s 長任務：用 `--moments` 的 load profile 切開，看是 chunk 解析、`SpikePage` 首次 render 還是建自己的車，能切段的再切。
2. 大廳等待室、頒獎台、車庫預覽的小場景（`lobbyStage`、`podiumStage`、`previewStage`）仍同步做環境貼圖與第一次畫；不在比賽路上，排在後面。
## 21. 少畫幾筆：路面光、遠版車的燈與漆、蒸氣、道具箱各併成一筆（2026-12-01，ROADMAP Q3 第四輪，`feat/smooth-q3-fewer-draws`）

§17.4 第 2、3 點。物理不動（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過），預設畫質下外觀不變（下面每一項寫了為什麼一樣、哪裡可能有極小差別）。

### 21.1 做了什麼

| 項目 | 前 → 後（筆／幀） | 做法 | 為什麼畫面一樣 |
| --- | --- | --- | --- |
| 每台車的路面光暈＋頭燈光 | 每台 2 筆（8 台 16 筆）→ **全場 1 筆** | `art/kartPools.ts`：一個 `InstancedMesh`，每個光是一個 instance，位置＝車的矩陣 × 光在車上的位置與大小（每幀畫之前 `place()`），顏色與透明度放進 instance 屬性 `poolTint`（材質是白色、1，shader 乘上去＝原本材質的數字）。比賽場景（`Scene.ts`）的每台車都放進這一批；podium、等待室、車庫照舊各自一筆。 | 加法混合、不寫深度，順序不影響結果。和其他透明物件的排序改用整批的中心（`renderOrder` 同為 0），理論上與非加法的透明物件（煙）重疊處的先後可能不同，肉眼看不出。 |
| 遠版車的燈（噴嘴口、核心、亮線、尾燈、頭燈） | 每台 5 筆 → 1 筆 | `kartParts.ts` 的 `createLitSetMaterial`：一個無光照材質，每個頂點帶 `litSlot`，fragment 讀 `litColours[slot]`；這個 uniform 陣列就是近版那 5 個材質的 `color` 物件本身，所以煞車、噴射、油門的顏色變化照舊。 | 同樣的 `MeshBasicMaterial` 算式（白色 × 槽的顏色，不 tone map），顏色是同一個 float32。 |
| 遠版車自己一個漆的零件（碳纖、霓虹面板、金屬等，`flatten` 時同群組只有一個、沒併進共用漆） | 每台 3–4 筆 → 併進共用漆（0 筆） | `mergeTree` 多了 `regroup`：有 `markPaint` 的材質改用共用漆，零件的顏色、粗糙度、金屬度、自發光、反射、編織寫進頂點屬性（`markPaintPiece`）。 | 共用漆本來就是「每個頂點讀自己的數字的 MeshStandardMaterial」。唯一差別是中、高畫質共用漆有細節凹凸，這些零件原本沒有：`paintEnv.y` 用 −1／−2 標記「原本沒有凹凸」，shader 的凹凸乘上 `step(0, paintEnv.y)`（原本的 0／1 不變，乘 1 是同一個數）。 |
| 大屯的蒸氣（5 個噴口 × 3）、工業區的煙（3 × 4） | 15／12 筆 → 1 筆 | `art/puffs.ts`：`InstancedMesh`，每團的透明度放進 instance 屬性 `puffOpacity`（材質透明度 1 × 屬性＝原本的數字）。 | 同一個顏色的半透明互相疊，`c·a₂ + (c·a₁ + d(1−a₁))(1−a₂)` 對 a₁、a₂ 對稱，順序不影響。 |
| 道具箱（外殼＋核心） | 畫面上每個箱子 2 筆（視野內常有 8–16 個箱子）→ 2 筆 | `itemArt.ts`：外殼、核心各一個 `InstancedMesh`；外殼半透明而且寫深度，**每幀照與鏡頭的距離由遠到近排 instance**（three.js 原本也是逐個由遠到近畫），隱藏的箱子不放。每個箱子底下路面的高度只在箱子位置變時才重算。 | 同樣的 Lambert 材質與矩陣；排序用距離（three.js 用投影後的深度），只有兩個箱子在畫面上重疊、且距離與深度的先後不同時才有差別。 |
| 畫圖端的 `groundAt` | — | `Scene.ts` 的 `liftOf`：每台車的高度、俯仰、側傾只在位置、方向、速度變時才重算（格位上等、完賽後、同一幀畫兩次）；要算時地面只找一次，俯仰與側傾共用（`terrain.ts` 新增 `pitchOn`／`rollOn`，`pitchOf`／`rollOf` 改成呼叫它們，結果相同）。物理端不動。 | 只是少算，數字一樣。 |

新加的 instanced 物件都在場景裡，#188 的預熱（`art/warm.ts`）切片時照常涵蓋，沒改 `warm.ts`。`tests/kart/drawCost.test.ts` 加了三個測試：全場的光是一個 instanced mesh、位置跟著車、車拿掉後不畫；遠版車的燈只剩一筆而且讀 5 個材質的顏色、自己一個漆的零件併進共用漆並標記沒有凹凸；蒸氣一筆、每團自己的透明度。遠版車每台：低畫質 11 → 4 筆、中畫質 13 → 5 筆（加上原本的路面光 2 筆移進全場那一批）。

### 21.2 前後數字（CPU 4×，手機 844×390@3，困難 7 台、道具賽、1 圈）

前＝`origin/main` `6b4eee8`，後＝這個分支，都用 `vite build --minify false`；一次只開一個 `vite preview`（**換 `dist` 一定要重開 preview**：Cloudflare 的 preview 在啟動時記住資產清單，只換資料夾會把新的 JS 檔當成找不到、回 `index.html`，頁面整片黑）。輪流量：前 2、後 1、後 2、前 3、後 3（第一輪「前」碰上 Defender 掃描、CPU 87–100 %，比賽中只有 300–500 幀，不列）。可用記憶體 3.6–4.2 GB，但量的時候機器負載起伏大：同一個設定比賽中的幀數從 930 到 2 440 都有（幀數少＝那次機器忙），p50／p95／> 50 ms 跟著幀數走，所以先看 draw call 與每秒 JS。

| 情境 | draw call／幀 前 → 後 | JS ms/秒（全部） 前 → 後 | > 50 ms 幀 前 → 後（各次） |
| --- | --- | --- | --- |
| 單機 河濱 低 | 180、182 → **132、138、130**（−27 %） | 608、674 → 584、731、735 | 14、68 → 18、63、69 |
| 單機 大屯 低 | 167、166 → **133、128、132**（−21 %） | 638、707 → 565、758、704 | 56、103 → 11、81、71 |
| 單機 河濱 中 | 209、223 → **180、174、169**（−19 %） | 711、725 → 662、782、787 | 120、108 → 26、195、193 |
| 單機 大屯 中 | 212、207 → **174、162、162**（−20 %） | 675、704 → 669、798、783 | 40、55 → 34、187、203 |
| 多人房 河濱 中 | 219、213 → **174、172、174**（−20 %） | 663、658 → 613、641、645 | 187、175 → 38、166、217 |
| 多人房 大屯 中 | 216、214 → **167、171、170**（−21 %） | 639、671 → 615、657、673 | 92、220 → 50、178、296 |

p50 前後都是 16.7 ms（機器空的那幾次）到 33–50 ms（機器忙的那幾次）；「後 1」那一輪機器最空（幀數 1 800–2 440），六個情境 p50 都是 16.7、p95 33–50、> 50 ms 11–50 幀，是這幾天量到最好的一輪，但「後 2、後 3」碰上機器忙，看不出能歸給這個分支的差別。

CPU profile（大屯 中、單機，GO 後 20 秒起 15 秒，各一次）：

| ms/秒（含呼叫） | 前 | 後 |
| --- | --- | --- |
| 每幀 draw call | 201 | **164** |
| `WebGLRenderer.render` | 411 | 403 |
| `renderObjects` | 267 | 264 |
| 其中 `setProgram` | 174 | 169 |
| `updateMatrixWorld` | 25 | 21 |
| `groundAt`（自身，物理＋畫圖） | 47 | **38** |
| 瀏覽器原生（`(program)`） | 177 | 205 |

讀法：

- **確定的**：draw call 每幀少 19–27 %（每台車少 2 筆路面光、遠處每台再少 6–8 筆，大屯少 14 筆蒸氣，道具箱只剩 2 筆）；`groundAt` 少約 9 ms/秒。
- **少掉的多半是便宜的那幾筆**：併掉的是無光照、加法或單色的小網格，`setProgram`、`renderObjects` 只少 2–3 %，在一次 profile 的雜訊內。剩下的 draw call 是車身共用漆（`MeshStandardMaterial`＋環境貼圖）、駕駛、賽道佈景，每筆的 uniform 上傳比被併掉的貴。
- 幀間隔：這台量測機在這段時間負載起伏太大，前後的差別淹沒在雜訊裡；沒有變壞的跡象（每秒 JS 與 profile 的畫圖時間都在雜訊內）。

### 21.3 還剩什麼

1. 剩下的 draw call（低 130、中 165–180）：近處每台車照材質還有 10–15 筆（車身漆、碳纖、兩張貼花、燈、噴嘴光暈、駕駛）；兩張貼花（號碼、車標）可以做成一張貼圖集併成一筆，近版的燈也可以用 21.1 的燈槽材質併成一筆。
2. `setProgram` 每筆的成本（約 1 ms/秒／筆，CPU 4×）主要是 `MeshStandardMaterial` 的 uniform：同一種材質連續畫時 three.js 已經跳過大部分，可以讓車身漆依材質排序（`renderOrder` 或 `Scene` 的不透明排序）讓同材質連在一起。
3. 多人房房主的幀外工作（§17.4 第 1 點）仍是多人房中畫質長幀的大宗。

## 22. 第一幀之前的長幀、小場景（車庫預覽、等待室、頒獎台）也先編好再畫（2026-12-01，ROADMAP Q2 最後補充，`feat/smooth-q2-small-scenes`）

§20.3 的兩點。物理沒動（`tests/kart` 全過）、外觀沒動（預熱畫的都在 1 個像素裡；環境貼圖同場景同參數）。

### 22.1 量法（加的）

- `kart-fps.mjs --scene entry --moments`：從進頁（或按開始）到第一幀後 3 秒錄 CPU profile，切出最長的幾段「沒有 idle 的連續忙碌」，各列函式（self／inclusive）。
- `--scene small --small garage|podium|lobby`：小場景打開時的最長幀與 > 50 ms 幀數（頁面自己的 rAF 間隔）。`garage`：`/kart` 自由跑跑起來 3 秒後按「車庫」（窄畫面先開選單）；`podium`：1 圈單機賽跑完到頒獎台出現後 4 秒；`lobby`：房間頁輸入暱稱進等待室，再加 7 台電腦車。`--screens upright` 是直拿手機 390×844@3。

### 22.2 第一幀之前 0.4–0.6 s 的長幀，拆開來是什麼

`--moments`（CPU 4×，844×390@3，河濱低畫質，計時賽）：

| 長幀 | 內容 | 處理 |
| --- | --- | --- |
| **約 500 ms** | 車漆天空 PMREM 的 `fromScene`：GGX 濾鏡第一次畫時 `WebGLUniforms` 等了 420–450 ms。§20 的「先在背景編」其實沒編到：模糊與 GGX 是用空的 `BufferGeometry` 編的，program 的鍵算進了 mesh 的屬性，`fromScene` 用自己的 LOD 平面時又編了一套（`renderer.info.programs` 從 5 個變 7 個） | 改用 PMREMGenerator 自己的 `_lodMeshes` 編；編好後每個材質先畫 1 個像素（ANGLE 的 Direct3D 在第一次畫時才為 render target 格式與頂點屬性做 GPU 自己的 shader），用 WebGL 2 fence 等 GPU 追上再 `fromScene`（`kartParts.ts` 的 `rehearse`、`gpuCaughtUp`） |
| 200–230 ms | 頁面載入：賽道 chunk 在 import 時就建好所有賽道的 spec（`zhuwei`／`oldstreet` chunk 的模組本體 130–140 ms，`gatesClearOf`、`roadDepth`）＋ `SpikePage`／`KartLoading` 第一次 render（其中 i18n `format` 約 50 ms） | **沒動**：要把 `shared/kart/tracks` 改成用到才建，牽動伺服器與編輯器，另開一批 |
| 約 200 ms | 高度場（`hillGroundSteps`）一段 1 500 個頂點，CPU 4× 一段 200 ms | 每段 300 個頂點（結果逐位元相同，只是多停幾次） |
| 約 120 ms | 賽道貼圖一次畫 8 張（柏油與草的顆粒是幾千個點） | `trackTextureSteps`：一張一段，同樣的種子與順序 |
| 150–180 ms | 預熱的最後幾段與第一次整幀 | 照舊（§18、§20） |

另外 `compileRoots` 編完後先對 GPU 上每個 program 取一次 uniforms（`takeUniforms`）：three 第一次用一個 program 時的查詢會等 GPU 程序把之前的指令做完，一個接一個畫時每個都在等前一個的 Direct3D 編譯；先一起取完，畫的時候就不用等。

### 22.3 小場景

三個小場景各有自己的 renderer，以前打開時同步做環境貼圖（PMREM，同 22.2 第一列）、同步建車、第一次畫時同步編 shader。改成（`art/stageWarm.ts`）：

- 環境貼圖用 `kartEnvironmentSteps`＋`runSteps` 一段一幀（`environmentLater`）；地板、台階等用到它的材質等它好了才建。
- 每台車、每個台子先 `readyToDraw`：`compileAsync`（場景自己的燈）→ 在小場景自己的下一幀畫面之前畫 1 個像素（`drawRoots`，藏起來的也畫，幾何與貼圖上傳；在 rAF 外畫的話透明 canvas 會只剩那 1 個像素）→ fence 等 GPU → 才放進畫面。
- 等的時候顯示的東西：**車庫**是透明 canvas，看到面板本來的光暈；換車時舊的那台留著直到新的好了。**等待室**每張卡片的平面圖（`KartArt`）一直在，canvas 第一次畫上去（`data-drawn`）才藏起來（直拿手機的大圖也一樣）；車一幀最多建一台。**頒獎台** canvas 在第一次畫之前 `visibility: hidden`，看到頁面本來的天空色；三台車一幀建一台、各自編好才上台。頒獎的時間軸照舊從建台子算起，與名牌同步。

### 22.4 前後數字（CPU 4×，低畫質）

同一台機器、一次一個 `vite preview`（正式 build），前（`origin/main` 加上 22.1 的量法）、後、後、前輪流，各 2 次；可用記憶體 2.9–4.4 GB（第一輪「前」時另有一支單元測試在跑）。格子是兩次的值。

| 情境 | 畫面 | 最長幀 前 → 後 (ms) |
| --- | --- | --- |
| 計時賽進入（第一幀之前） | 844×390@3 低 | 483／400 → **417／283** |
| 計時賽進入（第一幀之前） | 844×390@3 中 | 517／383 → **383／267** |
| 車庫打開 | 844×390@3 | 817／800 → **167／217** |
| 車庫打開 | 390×844@3 | 500／467 → **183／183** |
| 等待室打開 | 844×390@3 | 1 317／583 → **267／217** |
| 等待室打開 | 390×844@3 | 883／250 → **383／233** |
| 等待室加 7 台電腦車 | 844×390@3 | 250／183 → **150／100** |
| 等待室加 7 台電腦車 | 390×844@3 | 217／83 → **183／117** |
| 頒獎台出現 | 844×390@3 | 1 383／950 → **150／133** |
| 頒獎台出現 | 390×844@3 | 350／450 → **83／167** |

讀法：

- **確定的**：車庫與頒獎台打開時的單一長幀（0.35–1.4 s，就是同步做環境貼圖＋同步編 shader）不見了，剩 83–217 ms；等待室打開最長 0.6–1.3 s → 0.22–0.38 s。
- 計時賽進入第一幀之前的最長幀 0.4–0.5 s → 0.27–0.42 s：PMREM 那一段（約 500 ms）沒了；剩下的最長幀是頁面載入（賽道 chunk 的模組本體＋第一次 render），兩次差很多是機器的雜訊。
- 剩下比較大的是**建一台車**（`buildKartModel`，CPU 4× 第一台 110–230 ms，車庫、等待室、頒獎台都是），純 CPU，要把建車切段才會再少。
- 後的「第一幀出現時間」也沒有變晚（3.0–4.9 s vs 前 3.5–6.1 s）。

### 22.5 還剩什麼

1. 賽道定義在 import 時就全部建好（`shared/kart/tracks` 的 chunk，CPU 4× 130–200 ms）：改成用到才建。
2. `buildKartModel` 切段（小場景與比賽預熱都用得到）。

## 23. CPU 跟不上時自動降低畫面負擔（2026-12-01，ROADMAP Q3 第五輪，`feat/smooth-auto-quality`）

擁有者：「卡丁車跑一跑會卡卡延遲不順」，朋友多半用手機。§3 第 6 項的動態解析度（`resolution.ts`）只降 pixel ratio，也就是 GPU 的負擔；§15 量到中階手機（CPU 4×）卡在 CPU，降解析度幫不上。這一輪在它旁邊加了 CPU 側的自動降級（`src/kart/shed.ts`），目標是中階手機不必自己去選畫質。物理不動（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過）。

### 23.1 怎麼判斷（`shed.ts`，純邏輯，`tests/kart/shed.test.ts` 鎖住）

- 每一幀把「幀間隔」（rAF 時間戳差）與「這一幀的 JS 時間」（`spikeLoop` 的 `workMs`）交給 `KartScene.pace`；每滿 1 秒算一次。超過 250 ms 的間隔（切到背景、卡住、載入）不算；暫停時（`hold`，不畫）那幾幀不算。
- **慢的一秒**：幀間隔 p75 > 20 ms，**而且** JS 佔了這一秒的一半以上（不是 JS 佔大半的慢，是 GPU 的事，留給動態解析度）。
- **跟得上的一秒**：幀間隔 p75 ≤ 18 ms。60 Hz 跟得上是 16.7、120 Hz 是 8.3，偶爾一個長幀（GC、第一次的 shader）不會讓 p75 超過。
- **降一級**：連續 3 秒慢。降完 3 秒冷卻（新一級的幀先量，不算），所以一級接一級至少隔 6 秒。
- **升一級**：連續 15 秒跟得上。剛逃離的那一級 45 秒內不准回去；回去之後馬上又得降（來回跳），下一次封鎖加倍（最多 6 分鐘）。
- **跟得上的機器永遠停在 0 級**：0 級就是該畫質原本的樣子，高畫質在好機器上一個像素、一個效果都不少。
- 玩家手動選的畫質是上限：只會從那個畫質往下降，從不升過它。
- 設定「**自動調整畫質以保持順暢**」（`kart-settings-auto-quality`，預設開，`settings.ts` 的 `autoQuality`）：關掉就立刻回 0 級、之後完全不降；比賽中改也即時生效。處理器畫圖（瀏覽器測試的 SwiftShader）時跟動態解析度一樣不啟用。
- 目前的級別在 `__kartSpike.render.shed`；`--scene jank` 的輸出多一行「shed」：最後停在哪一級、每次換級的比賽秒數、換級那一幀與之後兩幀中最長的間隔（`jank.ts` 的 `sheds`）。

### 23.2 各級內容（照每幀 CPU 成本，`SHEDDING`）

| 級 | 拿掉什麼 | 怎麼切（都不建新東西、不編新 shader） |
| --- | --- | --- |
| 0 | 不拿 | — |
| 1 | 陰影貼圖每 2 幀才重畫一次（陰影 pass＝賽道的投影物件＋自己車的替身再畫一次） | `renderer.shadowMap.autoUpdate = false`，每 N 幀設 `needsUpdate`。陰影貼圖與它自己的矩陣一起保留，所以靜止的影子在世界裡的位置不變，只有會動的東西影子慢一兩幀 |
| 2 | ＋煙、火花、噴射火焰減半 | `KartEffects.thin(0.5)`：只改噴發量的倍數（乘在特效等級的倍數上） |
| 3 | ＋別人的車在 60 % 的距離就換遠版（中畫質 32 → 19 m） | `farAt` 只是一個數字；遠版在 #188/#193 的預熱就建好、編好 |
| 4 | ＋關 bloom（7 個 pass） | `post.glowing(false)`：跳過 bright／down／up 的 pass，最後一 pass 的 `strength` uniform 設 0（不換 program） |
| 5 | ＋陰影每 4 幀、粒子剩 1/4、遠版距離 40 %（中畫質 13 m） | 同上，數字更小。「真的降到低畫質」（關陰影、關後處理、少佈景）要重新編所有材質或重建賽道，那一幀會卡上百 ms 到秒，所以不做；5 級是不重建能拿到最接近低畫質的設定 |

低畫質本來就沒有陰影與後處理，1、4 級對它只是空的一步（照樣有冷卻）。動態解析度照舊各自運作。

### 23.3 前後數字（CPU 4×，手機 844×390@3，中畫質，困難 7 台、道具賽、2 圈）

前＝`origin/main` `b4d8825`，後＝這個分支，都是 `npm run build`；一次只開一個 `vite preview`，換 `dist` 就重開（§21.2）。順序：後 1 → 前 1 → 後 2 → 前 2 → 後 3（後 2 的單機與前 2 的單機第一次被下面的量測腳本問題吃掉，重跑）。可用記憶體 7 GB、量之前 CPU 負載 0–11 %，但**同一個設定在不同輪之間 p50 從 16.7 跳到 83 ms**（前 2 的多人房整輪都在 83 ms），這台機器在這段時間的起伏比這一輪的差別大得多。

每格：比賽中 p50 / p95 / > 50 ms 幀數；後面括號是穩定後停在哪一級。

| 情境 | 前 1 | 前 2 | 後 1 | 後 2 | 後 3 |
| --- | --- | --- | --- | --- | --- |
| 單機 河濱 | 16.7 / 33.4 / 11 | 50 / 83.3 / 377 | 16.7 / 50.1 / 185（5） | 33.3 / 116.6 / 388（5） | 16.7 / 50.1 / 157（5） |
| 單機 大屯 | 16.7 / 33.4 / 32 | 33.2 / 50.1 / 173 | 16.7 / 33.4 / 21（1 → 0） | — | 16.7 / 50.1 / 166（5） |
| 多人房 河濱 | 16.7 / 33.4 / 36 | 83.2 / 133.4 / 778 | 16.7 / 33.4 / 34（4） | 50 / 83.3 / 524（5） | |
| 多人房 大屯 | 33.3 / 83.3 / 384 | 83.3 / 150 / 889 | 16.7 / 33.4 / 48（5） | 16.7 / 50 / 149（5） | |

| | 前 | 後 |
| --- | --- | --- |
| draw call／幀（整場平均，含降級前） | 163–175 | 144–166（到 4–5 級的場次 144–157，約 −10～15 %） |
| 幀內 JS ms/秒 | 461–528 | 459–498 |
| 換級那一幀與之後兩幀最長 | — | 17–100 ms（多半 33–67；這台機器 CPU 4× 平常的 p99 就是 50–100 ms） |
| 1×（單機，河濱、大屯） | — | p50 16.7、p95 16.7、> 50 ms 0；**整場 0 級、一次都沒降** |

讀法：

- **確定的**：降級與升級照設計運作。CPU 4× 時開場（團體鏡頭）就開始降、每 6–12 秒一級，2 圈內停在 4–5 級；大屯單機「後 1」那一次機器空，降一級後 15 秒都跟得上、45 秒的封鎖過了就升回 0 級。換級沒有額外的長幀（全是切開關與數字，沒有新 program、沒有上傳）。1× 跟得上，永遠停在 0 級。
- **看不出來的**：降級後幀間隔有沒有變好。到 4–5 級的場次 draw call 少 10–15 %、幀內 JS 不變，跟 §21 一樣：剩下的 CPU 主要不是這幾級拿掉的東西（陰影 pass 的投影物件多是 instanced、粒子已經合批、遠版車只省幾筆便宜的 draw）。在這台忙碌起伏的量測機上，幀間隔的差別淹沒在輪與輪之間的雜訊裡。
- 這台機器 CPU 4× 中畫質大約 25–30 % 的幀落在 33 ms（剛好在 p75 的門檻上），所以一定會往下降；真的手機有沒有變順、降到幾級，要看實機（見 PR 的試玩方法，`__kartSpike.render.shed` 也能在遠端偵錯裡看）。

量測腳本修正：`/kart?autopilot` 的選單後面有一場自由跑，它自己有一個 loop 與 jank 紀錄；機器快的時候自由跑先到 GO，腳本就量到它（比賽中只有 10–30 幀，接著「完賽」）。這個問題前後兩個建置都會發生，現在點「開始」前先記下舊的 `__kartSpike`，等到新的那一個才開始量。腳本也會印出頁面錯誤與 console error。

### 23.4 下一步

1. **實機**：中階 Android 手機跑一場，看 `__kartSpike.render.shed` 停在幾級、玩起來有沒有比較順。若實機也是一路降到 5 級卻沒有變順，代表這幾級拿掉的東西不是瓶頸。
2. **更有效的一級**：穩定 30 fps（跟不上 60 時，每隔一個 rAF 才跑一幀、物理用固定步長照常追），把忽快忽慢的 16／33／50 ms 換成平均的 33 ms，CPU 也省一半；代價是按鍵到畫面最多多 16 ms。先在實機確認前面幾級不夠再做。
3. 剩下的畫圖成本（§21.3）：車身漆依材質排序、近版的燈與貼花合併。

## 24. 穩定 30 fps：跟不上 60 時，不均勻的幀換成平均的 33 ms（2026-12-01，ROADMAP Q3 第六輪，`feat/smooth-steady-30`）

擁有者：「卡丁車跑一跑會卡卡不順」。§23 的結論：中階手機（CPU 4×）降到最後一級，幀內 JS 仍不變，幀間隔在 16／33／50 ms 之間忽快忽慢——不均勻的幀比穩定的低幀率更像「卡」。這一輪照 §23.4 第 2 點加了「穩定 30」：只在每第二個 vsync 畫一幀。物理不動（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過），外觀不動。

### 24.1 怎麼做（`src/kart/pacer.ts`，`tests/kart/pacer.test.ts` 鎖住）

- **畫哪一幀**：rAF 照常每個 vsync 來；穩定 30 時，從上一個畫的幀算起經過幾個 vsync（rAF 時間戳差 ÷ vsync，四捨五入，所以時間戳有半個 vsync 以內的抖動不影響），到了 `every` 個才畫。60 Hz 是每 2 個、90 Hz 每 3 個、120 Hz 每 4 個、144 Hz 每 5 個（`vsyncsPerFrame`：整數個 vsync 裡最接近 30、不低太多）。畫晚了（工作超時、下一個 rAF 晚一個 vsync 才來）就從那一幀重新算，不會連畫兩幀追。
- **vsync 多長**：從最近 120 個 rAF 間隔裡最短的一群（第 10 百分位以下 1.4 倍以內的平均）估，**只往下修**：估得比實際短（例如 120 Hz 螢幕切到 60 Hz）照樣每 33 ms 畫一幀；估得比實際長就完全不 pace，而跟不上 60 的機器間隔多半是 2、3 個 vsync，會把它估成 33 ms（第一次量就遇到：CPU 3× 一場估成 31.6 ms，`every` 變 1）。
- **沒畫的那幾幀什麼都不做**：`spikeLoop.ts` 的 rAF 一開頭就問 pacer，不畫就 return：不跑物理、不讀輸入、不畫。下一個畫的幀拿整段經過的時間進 `advanceClock`，照固定步長跑兩步（同樣的步、同樣的結果）；鏡頭（`followCar` 本來就是 `1 - e^(-rate·t)`）、特效、別人的車的插值、HUD 都照經過的時間算。陰影隔幾幀重畫一次（§23 的 1–5 級）在穩定 30 時改成隔一半的幀，一秒重畫的次數跟 60 時一樣。動態解析度（`resolution.ts`）在穩定 30 時拿幀長的一半去算，33 ms 準時的幀不會被當成「跟不上」而降解析度。
- **電腦車**（`bots/eachFrame.ts`）不受影響，照常每個 rAF 跑：它照自己的時鐘算該跑幾步，在沒畫的那幾個 vsync 跑剛好用掉空檔。
- **測試時鐘**（`testClock.ts`，e2e 的 `kartClock`）與處理器畫圖（SwiftShader）時永遠不 pace：shed 在那裡本來就是 null。

### 24.2 什麼時候啟用

- **自動**（預設）：§23 的 `shed.ts` 多一級 `STEADY_LEVEL`（6）：降到 5 級後仍「慢」（幀間隔 p75 > 20 ms 且 JS 佔一半以上，連續 3 秒）就進穩定 30；畫面內容同 5 級。回 60 要更久：穩定 30 時一秒算「跟得上」是 JS 佔 ≤ 25 %（每 33 ms 的幀 JS ≤ 約 8 ms，放進 60 Hz 的 16.7 ms 還有餘裕），連續 30 秒（`STEADY_RESTORE_AFTER`），而且剛進 30 的 45 秒內不准回去（§23 的封鎖，來回跳就加倍）。穩定 30 時「慢」的門檻是 p75 > 40 ms（落後 30）。
- **設定「幀率」**（`kart-settings-frame-rate`，`settings.ts` 的 `frameRate`）：自動（預設）／60／穩定 30。選 60 永遠不進 30（正在 30 會立刻回 5 級）；選 30 一直 30（shed 照 30 的標準判斷要不要降畫面）。比賽中改即時生效。「自動調整畫質」關掉時自動模式也不進 30（選 30 仍然 30）。
- 目前狀態：`__kartSpike.render` 的 `shed`（6＝自動進了穩定 30）、`steady30`、`frameRate`、`vsyncs`（每幾個 vsync 一幀）、`vsyncMs`。

### 24.3 量法補充

`kart-fps.mjs --scene jank` 多了 `--rate auto|60|30`（比賽前寫進設定），輸出多一行：比賽中幀間隔的**標準差**與**落在 1／2／3／4 個以上 vsync 的比例**（60 Hz：≤ 25、25–41.7、41.7–58.3、> 58.3 ms），以及最後一次換級之後（`settled`）的同樣數字，和比賽結束時的 `__kartSpike.render`。按鍵到畫面照 Q4（`KART-NETCODE.md` §27）：每 0.4–0.8 秒按一下方向鍵，從 keydown 到讀到它的那一幀畫完。

### 24.4 數字（手機 844×390@3，中畫質，困難 7 台、道具賽、2 圈，河濱＋大屯各一場）

同一個建置（這個分支）、同一個 `vite preview`，`--rate 60`（60 硬撐，shed 照常降 0–5 級）與 `--rate 30`（穩定 30）輪流，每組 2 次。這段時間量測機很忙（Defender、另一個 agent 的測試；開跑時 CPU 負載 7–97 %，標在表裡），輪與輪之間的差別常常比兩種設定之間大。每格是兩場（河濱／大屯）。

**1×**（單機，`--rate auto`）：p50 16.7、sd 1.5–1.9 ms、1 vsync 99.2 %、> 50 ms 0–2 幀；**整場 0 級、沒進 30**。同機強制 `--rate 30`（河濱 1 圈）：p50 33.3、**sd 0.5 ms、99.9 % 剛好 2 個 vsync**、> 50 ms 1 幀——pacing 本身是準的。

| 1× 按鍵到畫面 | p50 | p95 |
| --- | --- | --- |
| 60（自動，沒進 30） | 13.6–14.2 ms | 21.7–24.1 ms |
| 穩定 30 | 20.2 ms | 37 ms |

多 6 ms（p50）、13 ms（p95），在「最多多 1 個 vsync（16.7 ms）」以內。

**CPU 2×**（量測機在這裡介於 30 與 60 之間，最像擁有者說的情況）：

| 輪（負載） | 設定 | p50 | sd | 1／2／3／4+ vsync % | > 50 ms | 按鍵到畫面 p50／p95 |
| --- | --- | --- | --- | --- | --- | --- |
| 1（26 %） | 60 | 16.7／16.7 | 5.0／23.9 | 92／8／0.2／0.1；58／33／2.5／6.4 | 5／188 | 23／34；34／154 |
| 1（93 %） | 30 | 183／33.3 | 232／**2.2** | 0／6／5／89；**0／99／1.2／0.1** | 452／6 | 342／1239；32／50 |
| 2（97 %） | 60 | 16.7／16.7 | 35.7／29.8 | 67／16／5／12；71／16／6／7 | 286／227 | 35／187；36／211 |
| 2（85 %） | 30 | 33.3／33.3 | **13.8／31.7** | **0／89／7／4；0／81／9／11** | 101／211 | 36／71；36／120 |

（30 第 1 輪的河濱那場開跑時機器 93 % 忙，整場 p50 183 ms，是機器不是設定；同一輪大屯那場就是乾淨的 33 ms。）

**CPU 3× 與 4×**：量測機這段時間在 3× 以上**連 30 都撐不住**（p50 50–100 ms、大部分幀 3–4 個 vsync 以上），兩種設定的分佈差不多，穩定 30 幫不上：

| 情境 | 設定 | p50 | sd | 1／2／3／4+ vsync % | > 50 ms | 按鍵到畫面 p50 |
| --- | --- | --- | --- | --- | --- | --- |
| 3× 單機 | 60 | 17–50 | 11–98 | 13–70／19–33／3–27／0.5–49 | 36–498 | 26–122 |
| 3× 單機 | 30 | 33–50 | 17–61 | 0–1／36–53／18–31／18–46 | 371–439 | 52–86 |
| 4× 單機 | 60 | 50–67 | 24–43 | 4–25／9.5–21／15–30／37–64 | 549–807 | 67–95 |
| 4× 單機 | 30 | 67–100 | 21–46 | 1–4／2–13／7–32／51–90 | 630–736 | 74–136 |
| 4× 多人房 | 60 | 50–67 | 18–33 | 0.6–3／8.5–11／18–39／49–70 | 772–936 | 41–53 |
| 4× 多人房 | 30 | 67 | 20–26 | 1–3／6–10／20–28／62–69 | 798–923 | 44–50 |

4× 自動（河濱 3 圈）兩次：第一次 60 秒降到 6 級（穩定 30），但之後 p50 仍 50 ms（這一次在 24.1 的 vsync 估計修正之前，可能估成 33 ms 而沒有真的 pace）；修正後的第二次停在 4 級——那一次長幀的主因是「幀外的 long task（React、瀏覽器）」多出 40 秒，幀內 JS 佔不到一半，shed 照設計不降（不是 JS 的慢，降畫面幫不上）。

讀法：

- **確定的**：pacing 準（1× 強制 30 時 99.9 % 剛好 2 個 vsync、sd 0.5 ms），1× 自動不會進 30，按鍵到畫面多不到 1 個 vsync。機器在 30 與 60 之間時（CPU 2×），60 硬撐的幀 58–92 % 是 16.7 ms、其餘 33／50 ms 以上混著來（sd 5–36 ms）；穩定 30 在機器沒被吃掉的三場是 81–99 % 剛好 33 ms（sd 2–32 ms，最乾淨的一場 2.2 ms），不再 16／33／50 跳來跳去；代價是平均幀數少一半，按鍵到畫面 p50 差不多（32–36 vs 23–36 ms）。
- **看不出來的**：機器連 30 都撐不住時（這台量測機這段時間的 CPU 3×、4×），兩種設定一樣卡；剩下的長幀很多在幀外（React、瀏覽器的 long task），不是少畫幾幀能省的。
- 真的手機在哪一邊，要看實機（PR 有在設定切 60／30 比較的方法）。

### 24.5 下一步

1. **實機**：中階手機設定切「60」與「穩定 30」各跑一場，看哪個順；`__kartSpike.render` 看自動模式有沒有進 30（`shed` 6）。
2. 4× 量到的幀外 long task（React、瀏覽器，§24.4 那場多出 40 秒）：profile 看是哪個 React 更新或瀏覽器工作，拆掉或移到畫的那一幀。
3. §23.4 第 3 點（車身漆依材質排序、近版燈與貼花合併）。

## 25. 比賽中「幀外」的主執行緒時間：按來源拆開，拆掉便宜的那幾項（2026-12-02，ROADMAP Q3 第七輪，`feat/smooth-race-long-tasks`）

§24 的結論：CPU 3×–4× 連穩定 30 都撐不住，`--scene jank` 的長幀原因第一名是「幀外的 long task（React、瀏覽器）」。這一輪先把那段時間錄下來按來源分類，再照投報率拆。物理不動（`flatGolden`、`branchGolden` 與整個 `tests/kart` 照舊過），外觀與行為不變。

### 25.1 量法：`kart-fps.mjs --scene jank --trace 10`（`scripts/kart-trace.mjs`）

- GO 後 10 秒起，先數 10 秒的 **React commit 與各元件 render 次數**（頁面最先載入一個假的 React DevTools hook：每次 commit 走一遍 fiber 樹，找「這次新換上、而且有 PerformedWork」的元件）與 **DOM 變動**（MutationObserver，依最近的 `data-testid`、屬性名、元素）。走樹本身有成本，所以和下面的 trace 分開兩段。
- 接著錄 10 秒 **CDP Tracing**（`devtools.timeline`、`toplevel`、`invalidationTracking`、V8 取樣 profiler）。主執行緒切成一個個 task：有 `FireAnimationFrame` 的是「畫面那一幀」，rAF 回呼本身算幀內，同一個 task 裡回呼之後的 style／layout／paint／layerize／commit 另算一列「幀的 rendering」；其他 task 都是**幀外**，依起頭分類（timer 與它的函式、event、function call——再用取樣的堆疊命名成 `socket.onmessage`、`worker.onmessage`、React 的 `performWorkUntilDeadline`……、瀏覽器自己的）。另外印 style／layout／paint 的 invalidation 依元素、layout 次數與 dirty 物件數、React 依元件的取樣時間。trace 的取樣 profiler 啟動成本（`CpuProfiler::StartProfiling`，有時一秒上百 ms）扣掉不算。名字要 `vite build --minify false`。
- 腳本另外印「GO 後的 long task 數」（PerformanceObserver，> 50 ms）。
- 情境：手機 844×390@3、河濱、中畫質、CPU 4×、困難 7 台、道具賽、2 圈；單機與多人房（房主＋7 台房間電腦車）。前＝`origin/main` `f9f79c6`，後＝這個分支；一次一個 `vite preview`，換 dist 就重開。

### 25.2 前：幀外與幀後是什麼（CPU 4×，ms／秒，兩次）

| 來源 | 單機 | 多人房 |
| --- | --- | --- |
| rAF 回呼（幀內，參考） | 533–593 | 399–462 |
| **幀的 rendering**（回呼之後的 style、layout、paint、layerize、commit） | **138–151**（style 23–30、layout 28–31、paint＋layerize＋prepaint 42–44、commit 9、hit test 7、未標記 29–31） | **158–178**（style 35–38、layout 28–30、paint 系 40–49） |
| React（`performWorkUntilDeadline`，8–9 次/秒） | 26–33 | 36 |
| 房間電腦車 worker 的訊息（`worker.onmessage`，**142 次/秒**） | — | **48–50** |
| 房間 socket 的訊息（`socket.onmessage`，142 次/秒，其中一半是反序列化、mojo） | — | 71–72 |
| 音樂排程（`musicPlayer` 的 50 ms 計時器，限速下 9–13 次/秒） | 9–10 | 8–10 |
| 瀏覽器自己的空 task（190–230 次/秒） | 8–13 | 8 |
| 其他計時器（名次 300 ms、手把 300 ms、聲音解鎖 400 ms）、按鍵 | 3–6 | 3–5 |
| GC（獨立 task） | 0–3 | < 1 |
| **幀外合計** | **53–68** | **179–183** |

（幀外沒有任何一個 task 超過 50 ms：「> 50 ms 的 long task」其實全是**畫面那一幀自己**——rAF 回呼加上回呼之後的 rendering。§15 的 `causeOf` 把「間隔裡有 long task」記成「幀外」，是因為 PerformanceObserver 的 long task 也包括那一幀本身。）

每秒的 DOM 變動與 React（前）：

- **名牌**（`placeTags`）：每幀每個名牌寫 `display` 與 `transform`，84–157 次/秒 style 變動，每次一個 style recalc。
- **計時賽的時間**（`RaceClock`）：每幀兩個 `textContent =`，60 次/秒把文字節點拿掉再放新的；**插入節點會讓瀏覽器重看 `GlobalStyle` 的 `:root:has([data-game=…])`**（主題色），invalidation 記錄裡「HTML (Affected by :has())」56 次/秒——等於每幀整頁重算 style。
- **小地圖**：每幀改 SVG `<g transform>` 與下一個關門的 4 個屬性（值沒變也寫），每次 SVG layout＋重畫整張圖（道路、虛線）。
- **HUD**：速度每 100 ms 變一次就整個 `Hud` 重畫，帶著 20 格集氣、儲存的噴射等 22 個 `styled.i`（139–176 render/秒）。
- 多人房：房間電腦車在 worker 裡跑，**每台車的每一格 frame 各 postMessage 一次**給頁面轉送（142 次/秒），每次一個 task。房間頁的「直播中」點（`StatusTag::after`，`steps(2)` 動畫）在比賽畫面底下每幀一次 style recalc。

### 25.3 做了什麼

1. **計時賽的時間寫進原本的文字節點**（`src/kart/ui/domText.ts` 的 `writeText`，`RaceClock` 用）：改 `nodeValue`，不換節點，`:has()` 的整頁 style 重算消失（56 → 0–1 次/秒）。挑戰、編輯器試跑、計時賽共用同一個 `RaceClock`。
2. **名牌只寫變了的 style**（`placeTags`，記住每個元素上次寫的 `display`／`transform`；也不再每幀 `querySelector`）。試過讓名牌各自 `will-change: transform` 成一層：layerize 變貴、paint 沒省，拿掉了。
3. **小地圖拆層**（`Minimap.tsx`，車的層 `kart-minimap-car`，e2e 改讀它的 `style.transform`）：道路那張 SVG 之後不再變；下一個關門與別人的點放到上面一張自己一層的 SVG（關門只在過門時寫）；**自己的車**改成一個 HTML 層，用 CSS `transform`（box 的百分比，照 `xMidYMid meet` 的換算）移動、旋轉，箭頭在自己的小 SVG 裡以同樣比例畫——合成器移動，沒有 SVG layout 也沒有重畫。截圖前後對照一致。
4. **HUD 的速度不經 React**（`Hud.tsx` 的 `LiveSpeed`）：從 HUD store 訂閱，直接寫數字與 `aria-label`；`LiveHud` 用 `sameButSpeed` 比較，只差速度就不重畫。集氣格與儲存的噴射拆成 `memo` 元件（`Gauge`、`ChargeRow`），HUD 其他欄位變時也只有變的那塊重畫。`hudStore` 還是 rAF 交出，速度一樣每 100 ms 才變。
5. **房間電腦車的 worker 一個 task 說的話合成一則**（`roomBotsWorker.ts` 的 `say`／`flush`：同一個 task 裡的 frame、action 依序放進一個 `batch`，task 結束時 postMessage 一次；`roomBots.ts` 依序處理）。送出房間的順序與內容不變，只是頁面收到的 task 從 142 → 21–28 次/秒。

沒做的：音樂排程（50 ms 計時器、200 ms 預排，聲音要能在畫面卡住時照樣排，改 rAF 會斷音）；房間 socket 訊息（每台車一則，要合併得改協定）；房間頁「直播中」點的動畫（在房間頁，不是卡丁車的；每幀一次小 style recalc）；其餘 0.3–0.4 秒一次的計時器（各 < 2 ms/秒）。

### 25.4 後（CPU 4×，ms／秒；括號是每個「幀的 task」平均 ms）

| 來源 | 單機 前 → 後 | 多人房 前 → 後 |
| --- | --- | --- |
| 幀的 rendering | 138–151（5.6–6.9）→ 166（5.5） | 158–178（6.4–8.0）→ 201–205（5.8–6.6） |
| 　其中 style recalc | 23–30 → 12 | 35–38 → 13–14 |
| 　其中 layout＋paint 系 | 70–75 → 94（每幀 2.6–3.5 → 3.1） | 68–79 → 101–105（每幀 2.9–3.5 → 3.0–3.3） |
| React | 26–33（8–9 次/秒）→ 10–20（3–5 次/秒） | 36（7–9 次/秒）→ 13–22（2.5–4 次/秒） |
| 房間電腦車 worker 訊息 | — | **48–50（142 次/秒）→ 24–26（27 次/秒）** |
| 房間 socket 訊息 | — | 71–72（142 次/秒）→ 90–95（187 次/秒，見下） |
| 音樂、瀏覽器空 task、其他計時器 | 21–30 → 25–30 | 20–23 → 28–32 |
| **幀外合計** | 53–68 → 35–56 | 179–183 → 168–179 |
| React render/秒（數的那 10 秒） | styled.i 139–176、Hud 6–8 → 0、0 | 同 → 0、0 |
| DOM 變動/秒 | 名牌 87–157、時間 60（換節點）、小地圖 150 → 名牌 110–118、時間 35–41（改文字）、小地圖 17–21 | 同 |

讀法：

- **確定的**（不受機器忙不忙影響的計數）：`:has()` 整頁 style 重算 56 → 0 次/秒、style recalc 的 ms 少一半以上；React commit 8–9 → 2–5 次/秒、HUD 的 22 個 `styled.i` 不再跟著速度重畫；房間電腦車的訊息 task 142 → 27 次/秒、那一列的 ms 少一半；小地圖每幀的 SVG layout＋整張重畫沒了。
- **幀外合計**單機少 15–30 ms/秒、多人房少約 10 ms/秒——多人房「後」那兩次 trace 剛好錄到比賽最後幾秒（socket 訊息 187 次/秒，前是 142），socket 一列比前多 20 ms，把 worker 省下的 25 ms 吃掉一大半；同樣的訊息率下應少 35–45 ms/秒。
- **幀的 rendering 每幀幾乎不變**（約 5.5–6.6 ms，CPU 4×）：style 省下的被 layerize 與「未標記」的部分（`ThreadControllerImpl::RunTask` 自己的時間，看起來是畫布與合成器的交接）抵掉，剩下的 layout 主要是每幀兩個時間的文字（`#text (Text changed)` 70–80 次/秒，layout root 一律是 `#document`）。

### 25.5 幀間隔（CPU 4×，河濱中畫質 2 圈，`--rate auto`，含 trace 的那兩次）

| 情境 | p50 前 → 後 | p95 | > 50 ms 幀 | GO 後 long task |
| --- | --- | --- | --- | --- |
| 單機 | 66.6／33.5 → 33.4／50 | 116.7／100 → 83.4／116.7 | 638／403 → 315／626 | — → 650 |
| 多人房 | 50／66.7 → 49.9／50 | 116.7／133.3 → 99.9／100 | 610／690 → 523／585 | 472 → 339 |

這幾場同一台忙碌的量測機（可用記憶體 3–5 GB、背景有 Defender），單機兩次之間 p50 差一倍，前後差別在雜訊裡；多人房兩次「後」的 p95 與 > 50 ms 都比兩次「前」好一點。原本排好的「`--rate 60` 與 `--rate 30` 各兩輪輪流、不錄 trace」那 16 場，跑完 trace 之後**機器記憶體不足，整批被系統中止**，沒有量到；穩定 30 的前後比較留給下一次（25.6 第 1 點）。

### 25.6 下一步

1. ~~機器空的時候補 25.5 的 60／30 輪流（`--rate 60`、`--rate 30`，單機與多人房各兩輪，不加 `--trace`）。~~ 2026-12-05 補了，§31。
2. 幀的 rendering 剩下的：兩個時間的文字每幀觸發整頁 layout（可以把時間的格子做成固定寬的 layout 邊界，但要確認外觀一樣）；layerize／合成器交接每幀約 1.5–2 ms（CPU 4×），要看 three.js 畫布那一層。
3. ~~多人房的 socket 訊息（每台車每格一則，142–187 次/秒、70–95 ms/秒）：合併要改協定（房間一次送多台車的 frame）。~~ 2026-12-04 做了，§28。

## 26. 第二季兩張新圖不比大屯重：地面與牆的格子索引、合併 draw（2026-12-03，ROADMAP Q6，`feat/kart-season-2`）

擁有者 2026-11-30 的硬規則：新賽道在 `kart-fps --scene jank --cpu 4` 手機中畫質下，draw calls 與每幀 JS 不得高於現有最重的大屯；建場景走 `art/steps.ts` 切段、新物件被 `warm.ts` 預熱涵蓋（GO 後新編 program 0）、重複物件 instanced。

### 26.1 第一次量：新圖慢在物理，不在畫

合併 main 後第一次量（844×390@3、中畫質、CPU 4×、困難 7 台道具賽 1 圈）：北投、八里 p50 50 ms（大屯 16.7），整場回收 189–229 次（大屯 19–23），而且大多是「幀外的長 task」。profile（`--profile 15`，未壓縮建置）：`groundOfRoads` 的 `visit`、`roadDepth`、`collideWalls` 自己就佔 ~320 ms/s。原因：**有岔路或立體交叉的賽道**，每一次問地面高度都把主路＋每條岔路的每一段量一遍（500–700 段，每台車每步好幾次），每找到更深的一段就配一個新物件；`roadDepth`（`placeOnTrack`、`forkAt`）、撞牆（1 000–2 000 段牆，每台車每次檢查兩輪）也一樣是全掃。竹圍高架（main 上既有的立體交叉圖）一樣慢（p50 50、108 次回收）。

### 26.2 改了什麼（結果逐位元相同）

| 地方 | 改法 | 驗證 |
| --- | --- | --- |
| `terrain.ts` `groundOfRoads`、`groundOnLevels` | 每 32 m 一格，列出離這格「最寬半路寬＋20 m」內的路段（照全掃的順序）；只量這些。找到的最深深度 ≥ 「最寬半路寬 − 觸及距離」時，被略過的段不可能贏，答案就是全掃的；否則（離所有路很遠、格子外）照舊全掃。最佳段的數字存成變數，最後才做一個物件 | 30 張（含反向）每張 2 萬個隨機點（含路外 200 m）、高度隨機，新舊 `groundAt` 的 JSON 完全相同；有岔路的圖快 15–25 倍 |
| `branches.ts` `roadDepth` | 同樣的格子（同一條路被問過 64 次以上才建，建賽道時的一次性呼叫不建）；取最大值與順序無關 | 30 張主路＋岔路各 3 000 點、`placeOnTrack` 2 000 點，新舊相同 |
| `walls.ts` `collideWalls` | 每 24 m 一格，列出盒子離這格 10 m 內的牆（照原順序）；每一輪從開始時的格子拿清單。推出牆一次移動不到半徑；萬一這一輪漂超過 6 m，剩下的照原順序全掃。被略過的牆至少 4 m 外，碰不到 | 32 張的牆各 2 萬個隨機情況（貼牆、各種速度、空中），結果 JSON 完全相同；快 5.4 倍 |
| `crossingArt.ts` | 立體交叉的橋面、底面、地下道牆（每片一個 box，約 30 筆）→ 一個 instanced、每片自己的顏色 | |
| `forkArt.ts` | 每條岔路的路面＋兩側路緣（每條 3 筆）→ 全部岔路路面一筆、路緣一筆 | |
| `ledgeArt.ts` | 每座高台兩側牆 → 一筆；女兒牆、警示條紋兩色、窗、技術點柱子 → 一個 instanced（柱子排最後，關技術點提示時少畫那幾個）；窗改成受光（原本自發光） | |
| `obstacleArt.ts` | 柱子＋燈箱、紅綠燈、軌道＋台車各併成一筆（實例顏色）；會動的障礙物原本 `frustumCulled = false`（全場都畫），改成用整組障礙物的範圍球剔除 | |
| `cornerArt.ts` | 檢查門柱的紅白兩色 → 一筆 | |

`tests/kart/drawCost.test.ts` 多一條：北投、八里的場景 mesh 數不多於大屯（104／104 vs 105）。

### 26.3 量到的（`--fixed` 關掉自動降級，兩張圖同樣的畫面比；同一個建置、同一個 preview、輪流）

`kart-fps.mjs` 多一個 `--fixed`（設定 `autoQuality: false`）：不關的話每張圖降到不同級，draw calls 不能比。

| 844×390@3 中 CPU 4× | draw calls／幀 | JS（ms/s，全部） | JS（ms/s，幀內） | 回收（整場） | GO 後新編 program |
| --- | --- | --- | --- | --- | --- |
| 大屯，1 台電腦車（只看場景） | 122 | 630 | 531 | 25 | 0 |
| 北投，1 台 | **116** | **627** | 516 | 38 | 0 |
| 八里，1 台 | 129 | 689 | 565 | 34 | 0 |
| 大屯，7 台 | 162 | 773 | 547 | 18 | 0 |
| 北投，7 台 | **146** | 787 | **474** | 37 | 0 |
| 八里，7 台 | **156** | 813 | **493** | 33 | 0 |

修之前（同條件 7 台）：北投 163–178 筆、870 ms/s、229 次回收；八里 168–187 筆、872 ms/s、189 次回收。量測機同時有另一個 agent 在跑，同一張圖兩次之間 draw calls 差 ±10、JS 差 ±40 ms/s。

- **確定的**：北投在 draw calls 與幀內 JS 都不高於大屯；八里 7 台時 draw calls 與幀內 JS 低於大屯，1 台時（只看場景）draw calls 多 7 筆（高台的建築、岔路、推車、技術點在東側擠在一起，那一段幾乎全部同時在畫面裡）。「全部 JS」八里比大屯多約 5%（幀外的部分，回收多 10–15 次）；在量測雜訊的邊上。
- 竹圍高架、防波堤屋頂、碼頭倉庫等既有的岔路／立體交叉圖也跟著受惠（同一段程式），沒有逐張量。

### 26.4 之後

1. 八里只看場景多 7 筆：高台技術點的燈與箭頭（會閃、要能關）還是各自一筆；可以用頂點屬性做閃爍併進去。
2. `groundAt` 一般（沒岔路）賽道仍是全掃（每次約 4 µs），大屯本身也可以用同一個格子再省一點。
3. 幀外的回收：八里、北投每場比大屯多 10–15 次，沒有追到是哪裡配置。

## 27. 比賽與房間的兩個常駐小成本：音樂排程少醒一半、「直播中」點不動（2026-12-05，ROADMAP Q3 補充，`feat/smooth-idle-timers`）

§25.3「沒做的」裡的兩項，先量再決定。

### 27.1 量法

- 音樂：`kart-fps.mjs --scene jank --cpu 4 --mobile --qualities medium --trace 10 --laps 2`（單機，844×390@3、河濱），`vite build --minify false`；看「幀外」表的 `timer: tick musicPlayer` 一列（ms／秒、task／秒）。前一次、後兩次，一次一個 `vite preview`。
- 「直播中」點：`perf:idle` 的做法（陞官圖、跟 3 台電腦、手機 390×844@3、CPU 4×、400 幀的主執行緒忙碌時間），另加一個只關掉這個點動畫的變體（`[data-status]::after { animation: none }`），臨時腳本，量完刪掉；輪流量兩輪。

### 27.2 音樂排程：50 ms／預排 0.2 s → 100 ms／預排 0.25 s（改）

| | 前 | 後（兩次） |
| --- | --- | --- |
| `tick` task／秒 | 16.8（其中 7.2 次什麼都沒排） | 10.1、10.0（3.2–3.4 次沒排） |
| ms／秒（CPU 4×） | 12.4（JS 11、其他 1.4） | 10.2、9.7（JS 8.8–9.4、其他 0.7–0.9） |
| 幀外合計 ms／秒 | 41 | 40、36 |

- 每次醒來的固定成本（`refreshKartBus`、`isSoundOn`、`loadVolumes` 讀 localStorage、`mixFor`、濾波器 `setTargetAtTime`、task 本身）少一半；排音符的成本（建 oscillator、gain、filter）總量不變，只是一次排兩步左右。
- **不斷拍**：計時器晚到多久還不會漏拍＝預排 − 間隔，前後都是 150 ms（0.2 − 0.05 ＝ 0.25 − 0.1）。
- **不延遲**：換歌、換段落（最後一圈、結束）、加速濾波器原本就不等下一次醒來——`claim.set` 有變就立刻 `tick`，加速是匯流排上的濾波器，當下設；只有「已經排好的音」多留 0.05 s（換段落重新起拍時，舊段落最多再響 0.25 s 而不是 0.2 s，被淡出蓋住）。暫停是匯流排上的音量（`bus.ts` 的 `paused`），不經排程，照舊；沒有音樂（`silent`）照舊淡出；背景分頁的計時器節流行為與前相同（每秒一次，前後都會斷）。
- 沒改成 AudioWorklet／整段預排 buffer：音符是一顆顆 Web Audio 節點，搬進 worklet 等於重寫合成器；整段預排換段落、加速、音量 0 時都要取消重排，風險大，省下的只剩 10 ms／秒裡的幾 ms。

### 27.3 「直播中」點（`RoomPage` 的 `StatusTag::after`）：不改

- 動畫本來就只動 `opacity`（`pulse` keyframes，`1.2s steps(2)`），不是 box-shadow／背景／尺寸；`steps(2)` 一秒只變 1.7 次。比賽 trace 的 invalidation 裡這類 `P (Animation)` 每秒約 1 次，§25.2 說的「每幀一次 style recalc」在 §25 之後的版本看不到。
- `perf:idle`（陞官圖，400 幀，ms 主執行緒忙碌）：照舊 1272、1090；關掉這個點 1846、1243；全部動畫關掉 835、343。關掉點沒有變少（差異在雜訊裡），估計 < 1 ms／秒，遠低於 2 ms／秒的門檻；改成 transform 或比賽中暫停反而要動房間元件或加條件，不值得。

## 28. 多人房的 socket 訊息合成一則（2026-12-04，ROADMAP Q3 補充，`feat/smooth-net-batch`）

§25.6 第 3 點。房間把 1 ms 內要給同一個人的轉送 frame 合成一則（協定 22.，`RELAY_BATCH`；頁面在 socket 網址宣告 `batch=1`，舊頁面照舊一則一個）。協定、相容與量法在 [`KART-NETCODE.md`](KART-NETCODE.md) §29。

| CPU 4×，手機 844×390@3，中畫質，房主＋7 台困難電腦車（`--scene jank --room --profile 15`，各 2 次） | 前 | 後 |
| --- | --- | --- |
| 房主每秒 socket 訊息 | 139–141 | **20–21** |
| `socket.onmessage`（ms/秒，CPU profile） | 18–19 | **8–10** |
| `worker.onmessage`（房間電腦車，參考） | 10–11 | 14–15 |

- 每秒 task 少約 120 個；§25 的 trace 量到每則訊息另有約一半時間在 JS 以外（反序列化、mojo），profile 看不到，那部分也跟著次數少。
- 房間端多出的延遲：壓測轉送 p50 +1.2 ms（4.7 → 5.9 ms）、p99 反而少（52 → 18 ms）；8 人 0 個 frame 丟失。別人的車的落後與抖動在這台忙碌的機器上前後差在雜訊裡（KART-NETCODE §29.2）。
- `kart-fps.mjs` 每列多印「socket messages/s（binary）」。

## 29. 每幀的時間文字不再整頁 layout；畫布底下的兩層背景不畫（2026-12-04，§25.6 第 2 項，`feat/smooth-hud-text-layout`）

§25 之後，比賽每幀回呼後的 rendering 還有：計時的兩個時間（總時間、這一圈）每幀改字，每次 layout 都從 `#document` 開始（`Layout: #text (Text changed)` 每幀 2 次，layout root 一律 `#document`、每次 11–15 個物件要重排）；layerize 與畫布交接每幀約 1.5–2 ms。物理不動（`tests/kart` 全過），外觀不變。

### 29.1 做了什麼

1. **時間各自是自己的 layout 邊界**（`src/kart/ui/domText.ts` 的 `holdBox`、`writeHeldText`；`RaceOverlay.tsx` 的 `RaceClock`）。時間的字放進列裡那格內的一個 block（`Held`），掛上時讀它現在的大小（`getBoundingClientRect`，到 layout 的 1/64 px；computed width 只到 1/100 px，試過會讓字偏 0.01 px），寫成 `width`／`height` 加 `contain: size layout`。之後改字只重排這個 block。字數變了（過 10 分鐘）、視窗改大小時放開重讀。
   - 為什麼要多一層：Chrome 的 flex item、grid item 不管有沒有 containment 都不當 layout 邊界（跟著容器排）。第一次直接加在列的格子（flex item）上，trace 的 layout root 還是 `#document`。
   - 字型 `font.mono` 是等寬（`digits` 已有 `tabular-nums`），同字數寬度不變，所以只在字數變時重讀。
   - 沒做：**速度**（每秒最多 10 次）。它在 `align-items: baseline` 的列裡，layout containment 的盒子沒有自己的 baseline，數字與「KM/H」會對不齊；仍是整頁 layout，約 8–10 次/秒。
2. **比賽蓋滿畫面時，`body::before`／`body::after` 不畫**（`src/kart/ui/raceBackdrop.ts`，`RaceView` 一直掛、計時賽在 `trial` 出現後才掛）。兩個是 GlobalStyle 的背景光與透視格線，各自一層（格線是 3D transform 加 mask），在不透明的比賽頁底下完全看不到。層數 13 → 11。
3. `kart-fps.mjs` 多一個 `--trial`：量 `/kart?track=…` 的計時賽（autopilot 自己跑），不是跟電腦車比賽。

layerize 與畫布交接（第 2 個問題）**沒有減少**，原因：

- 每幀的 layerize（`PaintArtifactCompositor` 的完整更新）是因為**有東西每幀重畫或改了非合成的 transform**：一般賽是名牌（每幀改 `transform`，沒有自己的層）、兩種比賽都有時間的字。只是字的重畫 Chrome 可以走「只更新重畫的層」，但名牌的 transform 一變就要整個重新分層。§25 試過讓名牌各自一層（`will-change`）：layerize 更貴、paint 沒省。拿掉兩層背景後每幀 layerize 也沒變（一般賽 0.66–0.78 → 0.67–0.93 ms，計時賽 0.52–0.54 → 0.53 ms），省到的是 GPU 合成那邊（沒量）。
- 「未標記」的 `ThreadControllerImpl::RunTask` 自己的時間（每幀約 0.8–1 ms，前後一樣）看起來是 WebGL 畫布交給合成器（主執行緒上的 flush 與資源交接），JS 的取樣看不到內容。能動的只有畫布建立的參數（`desynchronized` 之類），會改變畫面送出的方式，這一輪不動。
- 要真的少掉這段，得讓 HUD 每幀不重畫（時間只到 1/10 秒、名牌畫進 WebGL），那會改外觀，留給擁有者決定。

### 29.2 外觀

本機 Playwright（844×390@2，停掉 rAF、時間與速度改成同一個字、藏起畫布與名牌、關動畫），前後各截計時賽、一般賽（3 台電腦車）、多人房（房主＋3 台房間電腦車）：HUD 每個元素的位置大小前後完全相同（多一個 `Held` 與外面那格一樣大）；多人房 0 個像素不同；計時賽只差「Menu」按鈕的掃光（動畫停在不同相位）、一般賽只差名次（那一刻的名次不同）。時鐘那塊逐像素相同。

### 29.3 數字（手機 844×390@3、河濱中畫質、CPU 4×，一般賽＝困難 7 台道具賽 2 圈，計時賽＝3 圈；`--trace 10`；前＝`origin/main` `c038eee`，後＝這個分支；前後輪流各 2 次，同一台機器、一次一個 preview）

| | 一般賽 前 | 一般賽 後 | 計時賽 前 | 計時賽 後 |
| --- | --- | --- | --- | --- |
| 回呼後的 rendering（ms/幀） | 5.8／6.8 | **4.3／5.6** | 4.5／4.5 | 7.9＊／**3.6** |
| 　其中 layout（ms/幀） | 1.27／1.55 | **0.54／0.82** | 0.98／0.99 | 1.10＊／**0.43** |
| 　其中 style recalc（ms/幀） | 1.07／1.25 | 0.45／0.63 | 0.99／1.00 | 0.77＊／0.42 |
| 　其中 layerize（ms/幀） | 0.66／0.78 | 0.67／0.93 | 0.54／0.52 | 1.22＊／0.53 |
| layout 次數/秒（從 `#document` 起的） | 41／35（全部） | 38／27（10／11） | 60／58（全部） | 22＊／60（6／9） |
| 每次 layout 要重排的物件（平均） | 13／113 | 8–9／33–45 | 15／117 | 6–8／22–38 |
| 幀間隔 p50（ms） | 49.9／50 | 33.4／33.4 | 16.7／16.8 | 33.3＊／16.7 |
| p95（ms） | 66.7／100 | 66.7／83.3 | 33.4／50 | 66.7＊／16.8 |
| > 50 ms 幀（整場） | 300／583 | 194／279 | 23／126 | 389＊／3 |

＊ 計時賽「後」第一次機器正忙（這一場 GO 後 367 個 long task、幀的 task 只有 21 個/秒，其他三場 3–42 個），每個數字都被拖高，只能看第二次。

- **確定的**（計數，不受機器忙不忙影響）：從 `#document` 起的 layout 從每幀一次（35–60 次/秒）→ 一般賽 10–11 次/秒、計時賽 6–9 次/秒（剩下的是速度與小地圖關門）；其餘的 layout root 是時間的那個 block，每次要看的物件從 110–117 → 22–45。
- 每幀 layout 約少 0.5–0.7 ms、style 少約 0.5 ms（CPU 4×）；rendering 每幀約少 1–1.5 ms。layerize 與畫布交接不變（上面的原因）。
- 幀間隔：一般賽兩次「後」都比兩次「前」好（p50 50 → 33、> 50 ms 幀少約一半），但在 CPU 4× 時一般賽本來就在 30 上下擺，雜訊大；計時賽第二次「後」是四場裡最好的一場。

### 29.4 之後

1. 速度的整頁 layout（約 10 次/秒）：要把「KM/H」改成不靠 baseline 對齊，才能同樣處理；要先確認外觀。
2. 每幀的 layerize 與畫布交接：見 29.1；要省得先讓 HUD 每幀不重畫。
3. ~~計時賽（`/kart` 的自由跑）幀外的 React：選單上的整頁 `SpikePage` 每秒重畫約 9 次（`performWorkUntilDeadline` 60–75 ms/秒，CPU 4×），是 HUD 的 state 還在頁面上（`RaceView` 已在 §25 改成 HUD store）。可以照 `RaceView` 的做法改。~~ 2026-12-05 做了，§30。

## 30. 計時賽頁比賽中不再整頁 React 重畫（2026-12-05，§29.4 第 3 項，`feat/smooth-trial-hud-store`）

§29.4：`/kart` 的計時賽（選單後面的自由跑）比賽中，整頁 `SpikePage`（選單、頂列、所有面板）每秒重畫約 10 次。原因是迴圈交出來的兩樣東西放在頁面的 state：

- **HUD**（`onHud`：速度每 100 ms、集氣、儲存的噴射、噴射中、撞牆次數……）：`setHud` → 整頁重畫，只為了速度的數字。
- **`?fps` 的數字**（`onStats`，每 500 ms）：`setStats` → 整頁重畫，**沒打開數字面板也照樣重畫**。

物理不動（`tests/kart` 全過，golden 照舊），外觀不變。

### 30.1 做了什麼

照 `RaceView`（§16）與編輯器試跑（`TestRun`）的做法：

1. `SpikePage` 的 HUD 改放 HUD store（`hudStore.ts`）：`onHud: hudStore.set`。只有要顯示的部分訂閱：`LiveHud`（`sameButSpeed`，只差速度不重畫；速度由 `LiveSpeed` 直接寫字，§25）、`HudVeils`（噴射的光、撞牆的紅邊，各自只看 `boosting`／`hits`）、`TouchControls`（傳 store，按鈕外觀變了才重畫）。
2. `?fps` 的數字放一個同樣的 store（`hudStore.ts` 的 `createStore`／`useStore`，HUD store 是它的一種）：`LiveNumbers` 只在數字面板打開時掛上、自己訂閱。
3. 其他頁面 state（`trial`：倒數、圈數、完賽；callout；教練提示；ghost 選擇）都是事件，照舊在頁面上。

### 30.2 外觀

本機 Playwright（844×390@2，測試時鐘手動走同樣的步數、藏畫布、關動畫；測試橢圓、存好的紀錄與 ghost、autopilot）前後各截 5 張：倒數、比賽中、第 2 圈剛開始（分段時間卡）、第 2 圈中、完賽結果。**5 張 0 個像素不同**，頁面文字也一樣。

### 30.3 數字（`kart-fps.mjs --scene jank --cpu 4 --trial --trace 10 --mobile --qualities medium`：手機 844×390@3、河濱中畫質、CPU 4×、3 圈；前＝`origin/main` `df6176d`，後＝這個分支；前後輪流各 2 次，一次一個 preview，`vite build --minify false`）

| | 前 1 | 後 1 | 前 2 | 後 2 |
| --- | --- | --- | --- | --- |
| React commit（次/秒） | 11.3 | **0** | 11.4 | **0** |
| 　`SpikePage` render（次/秒） | 10 | 0 | 9.9 | 0 |
| React（`performWorkUntilDeadline`，ms/秒） | 67 | **0** | 47 | **0** |
| **幀外合計**（ms/秒） | 95 | **32** | 78 | **37** |
| 回呼後的 rendering（ms/秒） | 189 | 215 | 223 | 235 |
| 幀間隔 p50／p95（ms，比賽中） | 16.7／33.3 | 16.7／16.8 | 16.7／16.8 | 16.7／16.8 |
| > 50 ms 幀（比賽中） | 5 | 3 | 1 | 2 |
| GO 後 long task | 6 | 3 | 3 | 4 |

- **確定的**（計數）：比賽中 React commit 11 → 0 次/秒、整頁重畫 10 → 0 次/秒（HUD 這幾秒只有速度在變，速度不經 React）；幀外的 React 那一列 47–67 → 0 ms/秒，幀外合計約少 45–60 ms/秒（CPU 4×）。
- 回呼後的 rendering 前後在同一範圍（189–235 ms/秒，每幀約 3.3–3.9 ms，雜訊內）：整頁重畫本來就沒改多少 DOM。
- 幀間隔：計時賽在 CPU 4× 本來就大多穩在 60，p50 都是 16.7；「前 1」的 p95 33.3 是那一次比較忙，其他三次都是 16.8。差別在幀外，主要是給慢手機留餘裕，不是這台量得到的幀率。

## 31. 補量：60 硬撐與穩定 30 輪流（2026-12-05，§25.6 第 1 項，`docs/kart-rate-measure`，只量不改程式）

§25.5 原本排好的「`--rate 60` 與 `--rate 30` 各兩輪輪流、不錄 trace」那批，上次被系統記憶體不足整批中止。這一次在 #201–#212 都合併之後補量（`origin/main` `46c1b9a`，`npm run build`）。

### 31.1 量法

- `node scripts/kart-fps.mjs --scene jank --cpu 4 --screens phone --qualities medium --track riverside --laps 2 --rate 60|30 [--room]`：手機 844×390@3、河濱中畫質、CPU 4×、困難 7 台道具賽 2 圈；多人房是房主＋7 台房間電腦車（`npm run preview` 的 Worker）。不加 `--trace`。`--rate 60` 是 60 硬撐（shed 照常降 0–5 級），`--rate 30` 是穩定 30。
- 一次一個 `vite preview`（埠 5511），每一場開跑前檢查：可用記憶體 ≥ 2 GB、沒有別的 Chrome、沒有別的 5xxx 埠（別人的 preview）、CPU 負載 ≤ 30 %，不符就等；跑的時候每 20 秒再看一次埠與負載。
- 順序：單機 60 → 30 → 60 → 30，接著多人房 60 → 30 → 60 → 30。
- **捨棄的輪次**：前一次嘗試（`origin/main` `df6176d`）有 3 場單機量完，接著被系統中止。這 3 場都不列：60 第 3 場跑的時候另一條線的 preview（5401）與它的 Chrome 都在；30 第 3 場開跑時負載 52 %、GO 後 long task 417 個；第 1 場 60 雖然沒看到別人在量，但 long task 82 個、一路降到第 4 級，型態跟被污染的那場一樣，不能確定是乾淨的。下面 8 場開跑前負載 4–28 %、記憶體約 5 GB，跑的時候都沒有別的 preview。
- 「抖動」用比賽中幀間隔的**標準差**（sd）與落在 1／2／3／4 個以上 vsync 的比例（§24.3）。腳本不輸出每一幀的間隔，算不了「相鄰幀差的中位數」，這次不改腳本。

### 31.2 單機

| 輪 | 設定 | 幀 | p50 | p95 | p99 | > 50 ms 幀 | sd | 1／2／3／4+ vsync % | GO 後 long task | shed 最後 | 按鍵到畫面 p50／p95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 60 | 3 934 | 16.7 | 33.2 | 49.9 | 14 | 5.2 | 94.9／4.0／0.8／0.3 | 17 | 0 級 | 16.3／44.8 |
| 1 | 30 | 2 141 | 33.3 | 33.4 | 50.1 | 29 | 4.5 | 0／96.2／3.1／0.7 | 31 | — | 26.1／51 |
| 2 | 60 | 3 807 | 16.7 | 33.3 | 50 | 20 | 6.0 | 94.0／4.2／1.4／0.4 | 23 | 0 級 | 16.5／47.1 |
| 2 | 30 | 2 088 | 33.3 | 33.4 | 50 | 19 | 3.4 | 0／97.4／2.2／0.4 | 16 | — | 23／46.6 |

### 31.3 多人房

| 輪 | 設定 | 幀 | p50 | p95 | p99 | > 50 ms 幀 | sd | 1／2／3／4+ vsync % | 別人的車落後 p50／p95 | 抵達間隔 p95 | 偏離 > 0.25 m（每台每分鐘） | 按鍵到畫面 p50／p95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 60 | 4 541 | 16.7 | 33.3 | 49.9 | 11 | 5.4 | 93.6／5.3／1.0／0.1 | 75.9／117.2 | 78 | 12.2 | 15.2／39.3 |
| 1 | 30 | 2 391 | 33.3 | 33.4 | 50.1 | 24 | 4.0 | 0／96.4／3.1／0.5 | 80.7／150.3 | 75.2 | 33.1 | 24.9／43.8 |
| 2 | 60 | 4 189 | 16.7 | 33.3 | 33.4 | 13 | 5.2 | 92.9／6.1／0.9／0.1 | 74.4／105.6 | 76.8 | 7.5 | 16.4／38.6 |
| 2 | 30 | 2 322 | 33.3 | 33.4 | 50 | 17 | 3.7 | 0／96.3／3.4／0.4 | 84.4／145.9 | 74 | 38.6 | 26.6／41.9 |

多人房 60 第 1 場在 9 s 降到 1 級、68 s 升回 0 級；第 2 場在 33 s 降到 1 級。兩種設定房主每秒都收約 22 則 socket 訊息（§28）。

### 31.4 讀法

- **這次 60 也撐得住**：CPU 4× 時，60 硬撐有 93–95 % 的幀準時（1 個 vsync），sd 5–6 ms，> 50 ms 11–20 幀。穩定 30 有 96–97 % 剛好 2 個 vsync，sd 3.4–4.5 ms。**穩定 30 的抖動只小一點點（sd 少約 1–2 ms），不是明顯的差別。** > 50 ms 的幀兩種設定差不多（11–29 幀）。
- 在這台模擬機上，**60 應該比較順**：幀數多一倍，按鍵到畫面 p50 約 15–16 ms，穩定 30 是 23–27 ms。多人房時，60 的別人的車落後也比較少（p95 106–117 ms vs 146–150 ms），偏離次數也少。不過「偏離」是拿上一個畫的位置照速度外推，跟這一幀的位置比；30 時兩幀相隔加倍，外推誤差本來就會變大，這一列有一部分是量法造成的，不能全算成「看起來更跳」。
- 穩定 30 只在**跟不上 60 的時候**才有用（§24.4 的 CPU 2× 那幾場：60 時 16／33／50 ms 混著來，sd 5–36 ms）。這次 4× 的 60 本身就大多準時，所以 30 沒有可以拉平的東西。
- **跟之前比**：同一個情境（4× 單機／多人房、60／30），§24.4 量到 p50 50–100 ms、> 50 ms 幀 549–936、4 個 vsync 以上 37–90 %，連 30 都撐不住。§25.5（`--rate auto`、含 trace）是 p50 33–67 ms、> 50 ms 幀 315–690。§21.2（1 圈、`--minify false`）最好的一輪是 p50 16.7、p95 33–50、> 50 ms 11–50 幀。這次 8 場全部 p50 16.7（60）或 33.3（30），> 50 ms 幀 11–29，60 那幾場 shed 停在 0–1 級（§23.3 是 4–5 級）。多人房 60 的房主 GO 後 long task 6 個（§25.5 含 trace 的是 339–472 個）。
- **不要誇大**：中間這段時間 #201（幀外工作）、#209（音樂排程）、#210（socket 合併）、#211（HUD layout）、#212（計時賽頁 store）都有在省主執行緒時間，方向一致；但之前那幾次量測機本身很忙（Defender、別的 agent、負載 7–97 %），這次是在機器明顯比較空時量的（開跑前負載 ≤ 30 %、中途 0–28 %）。好轉有多少是程式、多少是機器，分不開。**CPU 4× 只是把桌機的 CPU 放慢 4 倍**，GPU、記憶體頻寬、溫度降頻、瀏覽器都跟真的中階手機不一樣，不能說手機已經穩 60。

### 31.5 之後

1. 實機（`PLAYTEST-PHONE.md`）：中階手機設定切「60」與「穩定 30」各跑一場。若實機跟這台 4× 一樣大多撐得住 60，就不必預設穩定 30；若實機在 30 與 60 之間（像 §24.4 的 2×），穩定 30 才有幫助。
2. 想要「相鄰幀差」這種抖動指標，可以讓 `kart-fps.mjs` 輸出每一幀的間隔（只改量測腳本）。

## 32. 速度數字不再整頁 layout（2026-12-05，§29.4 第 1 項，`feat/smooth-hud-speed-align`）

§29 把兩個時間各自做成 layout 邊界，但**速度**（最多每秒 10 次）沒做：它和「KM/H」在 `align-items: baseline` 的列裡，加了 layout containment 的盒子沒有自己的 baseline，數字與單位會對不齊，所以每次改字仍從 `#document` 整頁 layout（約 10 次/秒）。物理不動，外觀不變。

### 32.1 做了什麼

- `Hud.tsx`：速度那格（`SpeedSlot`，flex item）裡放一個**永遠不變的支柱**（`SpeedStrut`，`000`，同字型、`visibility: hidden`），列照舊靠它的 baseline 對齊「KM/H」。真正的數字（`SpeedNumber`，`data-testid="kart-speed"`）**絕對定位疊在支柱上**（`inset: 0`，大小來自那格、不來自數字），加 `contain: size layout`：字的 baseline 跟支柱同一條，改字只重排這個盒子。
- 沒用 `holdBox`（讀頁面大小寫回去）：第一次試的時候在網頁字型（Saira）載入前讀到，寬度多 2 px，字往右偏；絕對定位的盒子大小本來就由外層決定，不必讀。
- `kart-fps.mjs` 多一個 `--screens fhd`（1920×1080@1，桌機）。

### 32.2 外觀

本機 Playwright（`vite preview` 前後兩個 build，停 rAF、藏畫布與名牌、速度寫成同一個數字 7／88／123），截速度那一塊：1920×1080、844×390@2、844×390@2 觸控（`data-dense`）各 3 張，**9 張前後逐位元相同**；數字的字框、「KM/H」、整塊的位置大小也到 1/100 px 相同。

### 32.3 數字（`kart-fps.mjs --scene jank --track riverside --laps 2 --trace 10`，困難 7 台道具賽；前＝`origin/main` `440f985`，後＝這個分支，`vite build --minify false`；前後輪流各 2 次，一次一個 preview）

| | 桌機 前 | 桌機 後 | CPU 4× 前 | CPU 4× 後 |
| --- | --- | --- | --- | --- |
| 從 `#document` 起的 layout（次/秒） | 11.0／9.6 | **2.3／2.2** | 5.0／10.0 | 1.5／1.9 |
| 所有 layout（次/秒，其餘是時間與速度自己的盒子） | 58.3／57.9 | 57.4／55.7 | 7.2／38 | 5.3／10 |
| 回呼後的 rendering（ms/幀） | 1.71／2.13 | 1.99／2.27 | 16.2／4.1 | 25.8／13.0 |
| 　其中 layout（ms/幀） | 0.17／0.21 | 0.16／0.18 | 2.35／0.45 | 3.25／1.18 |
| 幀間隔 p50／p95（比賽中） | 16.7／16.8、16.7／33.2 | 16.7／16.8、16.7／33.3 | 33.4／116.7、33.3／100 | 66.6／133.3、33.3／116.6 |
| > 50 ms 幀（比賽中） | 3／6 | 5／3 | 430／412 | 601／548 |

桌機＝1920×1080@1、高畫質、不降 CPU；CPU 4×＝手機 844×390@3、中畫質。

- **確定的**（計數）：桌機從 `#document` 起的 layout 10–11 → 2.2–2.3 次/秒（剩小地圖關門、名次等偶爾的變動）；速度改字的 layout root 變成速度自己的盒子。
- 桌機每幀 rendering 本來就只有 2 ms 左右、layout 0.2 ms，整頁 layout 一秒 10 次省下的量在雜訊裡；這一步主要是把「速度每次都整頁 layout」從清單上拿掉，給下一步（HUD 每幀不重畫，§33）留乾淨的底。
- **CPU 4× 這一批不能用來比較**：量的時候機器很忙（記憶體壓縮約 1.8 GB、可用 3 GB），四場 GO 後 long task 443–648 個（§31 同情境是 6–31 個），trace 那 10 秒每秒只有 3–7 個幀的 task。只能看計數的方向（整頁 layout 也變少），ms 與幀間隔前後都被拖垮。

## 33. 第二季旗艦藍鵲：比賽 draw calls 與 JS 不比黑鳶多（2026-12-05，`feat/kart-season-2-flagship`）

規則：新車模型不得讓比賽的 draw calls 或每幀 JS 明顯上升（對照一台黑鳶）、shader 預熱涵蓋新材質、GO 後新編 program 0。

- **模型**：近版每個零件一筆 draw（遠版與陰影替身照舊合併）。WIP 的藍鵲 34 個零件（黑鳶 31）：拿掉尾羽上的號碼與兩翼的發光條，**31 個、3656 個三角形**（黑鳶 3724）。`tests/kart/drawCost.test.ts` 擋「藍鵲的零件數與三角形不多於黑鳶」。材質全是 `BodyKit` 共用的那幾種，沒有新的 shader；`kart-fps.mjs` 多 `--body <id>`（玩家開哪台車）。
- **量法**：`node scripts/kart-fps.mjs --scene jank --fixed --qualities medium --track riverside --laps 1 --body kite|magpie`，1280×720@1（電腦端）、7 台電腦車、同一個建置與 preview、輪流三輪。

| 玩家的車 | draw calls／幀（三輪） | JS ms/s 全部（三輪） | JS ms/s 幀內 | GO 後新編 program／幾何／貼圖 | 比賽中 > 50 ms 幀 |
| --- | --- | --- | --- | --- | --- |
| 黑鳶 | 178／186／179（平均 181） | 239／313／317（290） | 203／263／262 | 0／0／0 | 0 |
| 藍鵲 | 175／180／180（平均 178） | 292／323／321（312） | 241／270／265 | 0／0／0 | 0 |

- draw calls 不多於黑鳶。JS 平均多約 7%，但黑鳶自己三輪就差 239–317（第一輪之後機器上另一個 agent 也開始跑），在雜訊內；兩台都是 p50 16.7 ms、幀間隔 99.9% 一個 vsync。藍鵲比較快，一圈裡看到的路段、超車與噴射次數不一樣，這也是差異的來源之一。
- 剪零件之前（同條件兩輪）：藍鵲 184／197 筆 vs 黑鳶 173／180 筆——多出來的不只是 3 個零件（玩家的車一直在畫面中央，但也有上面說的路線差），剪完後回到同一水準。

## 34. HUD 每幀不重畫：時間到 0.1 秒、名牌畫進 WebGL（2026-12-05～08，§29.4 第 2 項，`feat/smooth-hud-static`）

§29：每幀的 layerize 與畫布交接（CPU 4× 約 1.5–2 ms）是因為 HUD 每幀都有東西重畫——兩個跑動中的時間每幀改字（到 0.001 秒）、每台別人的車頭上的名牌每幀改 `transform`（沒有自己的層，一動就整頁重新分層）。擁有者拍板可以改 HUD 外觀換順暢。物理不動（`tests/kart` 全過，golden 照舊）。

### 34.1 做了什麼

1. **比賽中的時間只到 0.1 秒**（`src/kart/ui/runningTime.ts` 的 `formatRunning`，`1:23.4`，無條件捨去，不會顯示還沒到的時間）。`RaceClock` 的「時間」「這一圈」用它，字只在十分位變的時候寫（每秒 ≤ 10 次）。上一圈、最快圈、紀錄、分段卡、完賽結果、排行榜、重播的資料照舊 `formatTime`（0.001 秒）。
2. **名牌畫進 WebGL**（`src/kart/art/nameTags.ts`）：所有名牌是**一個 mesh、一次 draw call**（每張一個四邊形，最多 16 張），圖案畫在一張 canvas 上（名字或隊伍顏色變了才重畫）。在整張畫面（含 post 的 bloom／色調）畫完之後，直接畫在畫面上（`depthTest` 關、不經色調映射、顏色照頁面的 sRGB、premultiplied alpha），所以跟原本的 DOM 名牌一樣：**固定螢幕大小、不被任何東西擋住、底邊中點在車上方 2.4 m（車畫在哪就跟到哪，坡上也是）、那一點出了畫面就不畫**；位置照樣取整數像素。外觀照原本：比賽是左邊強調色條＋團隊賽底下隊伍色條、78 % 底色；觀戰／重播是圓角、70 % 底色；14 px 粗體、最寬 12em 加刪節號。
   - `KartScene` 多 `nameTags(labels)`、`hideTag(id)`（觀戰跟著的那台不畫）、`tagRects()`（上一幀畫在哪）。`RaceView`、`SpectateView`、`ReplayView` 拿掉名牌的 DOM 層與每幀的 `placeTags`；`watchDom.ts` 的 `placeTags`、`WatchParts` 的 `NameTag`／`TagLayer` 刪掉。
   - **預熱**：`prewarm` 最後用 `compileRoots` 把名牌的 program 照「直接畫到畫面」的 key 編好（比賽、觀戰、重播都走同一個 `prewarm`）。下面 16 場 GO 後新編 program 全部 0。
   - 表情泡泡原本找 `data-social-seat` 的名牌元素定位；現在 `bus.ts` 多 `addSeatAnchor`／`seatAnchor`，比賽與觀戰用 `tagRects()` 加畫布位置回報名牌在頁面哪裡。
   - e2e `kart-hills` 改讀 `__kartRace.tags`（scene 同一幀畫的名牌框）對車輪；`kart-spike` 的初始時間字串改 `0:00.0`。
3. `kart-fps.mjs --trace` 後多印合成層數（CDP `LayerTree`）。

### 34.2 外觀

本機 1280×720 高畫質、GPU 繪圖，前後同一時間點截圖（3 台電腦車的一般賽、房主＋3 台房間電腦車的多人房、計時賽）：名牌位置、大小、字、色條前後看不出差別（字是 canvas 畫的，次像素反鋸齒跟 DOM 略不同；高度約少 1–2 px）；時間從 `0:05.983` 變成 `0:05.9`，時鐘那塊因字少而窄一點。截圖放在 PR。

### 34.3 數字（`kart-fps.mjs --scene jank --track riverside --laps 2 --trace 10`，困難 7 台道具賽；多人房＝房主＋7 台房間電腦車；前＝`origin/main` `9e90c46`（含 §32），後＝這個分支；`vite build --minify false`；前後輪流各 2 次，一次一個 preview）

桌機（1920×1080@1、高畫質、不降 CPU），ms 都是每幀：

| | 單機 前 | 單機 後 | 多人房 前 | 多人房 後 |
| --- | --- | --- | --- | --- |
| 回呼後的 rendering | 1.64／1.31 | **1.00／1.09** | 1.55／1.55 | **1.03／1.35** |
| 　layerize | 0.30／0.22 | 0.26／0.26 | 0.28／0.29 | 0.24／0.31 |
| 　畫布交接（`ThreadControllerImpl::RunTask`） | 0.37／0.29 | 0.22／0.24 | 0.42／0.40 | 0.31／0.41 |
| 　commit | 0.14／0.12 | 0.14／0.14 | 0.14／0.13 | 0.12／0.16 |
| 　paint＋prepaint | 0.31／0.24 | **0.15／0.19** | 0.30／0.29 | **0.14／0.16** |
| 　layout | 0.14／0.10 | **0.03／0.03** | 0.10／0.10 | **0.03／0.04** |
| layout 次數/秒 | 58／59 | **18／21** | 60／60 | **19／17** |
| 合成層（全部／有內容） | 26／18、21／16 | 24／16、24／16 | 27／21、27／21 | 31／21、31／21 |
| draw calls/幀 | 175／182 | 174／186 | 183／172 | 180／169 |
| 幀間隔 p50／p95（比賽中） | 16.7／33.3、16.7／16.8 | 16.7／33.3、16.7／33.2 | 16.7／16.8、16.7／16.8 | 16.7／16.8、16.7／16.8 |
| > 50 ms 幀 | 6／2 | 7／6 | 3／4 | 2／5 |

CPU 4×（844×390@3、中畫質）：

| | 單機 前 | 單機 後 | 多人房 前 | 多人房 後 |
| --- | --- | --- | --- | --- |
| 回呼後的 rendering | 3.90／4.79 | 20.2＊／**2.25** | 5.90／4.22 | 4.82／5.04 |
| 　layerize | 0.60／0.78 | 3.07＊／0.49 | 0.92／0.71 | 0.87／0.89 |
| 　畫布交接 | 0.99／1.13 | 5.76＊／0.61 | 1.63／1.13 | 1.58／1.59 |
| 　paint＋prepaint | 0.81／0.94 | 3.46＊／0.38 | 1.15／0.85 | 0.76／0.79 |
| layout 次數/秒 | 47／31 | 7＊／17 | 35／53 | 18／17 |
| 幀間隔 p50／p95 | 33.3／50.1、33.4／66.7 | 50／133.4＊、16.7／33.4 | 33.3／50.1、16.7／33.4 | 33.3／50.1、33.3／50.1 |
| > 50 ms 幀 | 118／248 | 547＊／44 | 134／17 | 138／130 |
| GO 後 long task | 103／220 | 597＊／44 | 89／9 | 87／63 |

＊ 那一場機器正忙（GO 後 597 個 long task，trace 那 10 秒每秒只有約 7 幀），只能看另一場。

- **確定的**：比賽中每秒的 layout 從約 60 次（每幀）→ 17–21 次（剩速度與時間每秒各 ≤ 10 次，都只排自己的盒子）；名牌的每幀 style 變動沒了；GO 後新編 program 0、draw call 多 1 筆（有名牌在畫面上時）。
- 桌機每幀 rendering **少約 0.3–0.6 ms（約三成）**，主要是 paint 與 layout；畫布交接在單機少 0.07–0.15 ms，多人房一場少一場平。
- **layerize 沒有掉**（每幀約 0.25 ms，桌機）：剩下每幀還在變的是**小地圖自己的車**（`kart-minimap-car` 每幀改 `transform`，55 次/秒，已是自己的層但仍會觸發更新）與每秒 ≤ 10 次的時間、速度字。要再省得讓小地圖的車用合成器動畫或降到 30 次/秒，留給之後。
- CPU 4× 這幾天機器仍不穩（同設定兩場 long task 9 vs 89），幀間隔前後都在 33 上下擺，看不出差別；只能說可用的那場單機「後」是四場最好的一場。

### 34.4 之後

1. 小地圖自己的車每幀改 transform（見上），是剩下每幀 layerize 的主因。
2. 實機（`PLAYTEST-PHONE.md`）確認名牌在手機上的清晰度（atlas 以裝置像素比最多 2 畫）。

## 35. 小地圖會動的東西畫在自己的 canvas：比賽中 DOM 每幀 0 變動（2026-12-08，§34.4 第 1 項，`feat/smooth-minimap-layer`）

§34 之後每幀還有 layerize（桌機約 0.2 ms、CPU 4× 約 0.5 ms）。trace 的 DOM 變動與 invalidation 證實來源只有一個：**小地圖自己的車**（`kart-minimap-car` 每幀改 `style.transform`，60 次/秒，`StyleRecalc: Inline CSS style declaration was mutated` 58 次/秒）。其餘每秒的變動是時間（20 次/秒）、速度（約 9 次/秒）、下一個門（約 1 次/秒）與名次（< 1 次/秒），都不是每幀。物理不動（`tests/kart` 全過，golden 照舊）。

### 35.1 做了什麼

1. **會動的三樣（自己的車、下一個門的線、團隊賽其他車的點）畫在小地圖上一張 2D canvas**（`src/kart/Minimap.tsx`），取代原本的「會動的 SVG 層」與車的 transform 層。canvas 換一張新圖直接交給合成器，不經 style、layout、paint，也不重新分層；DOM 在比賽中每幀 0 變動。
   - 畫法照原本的 SVG：viewBox 置中塞進方框（`xMidYMid meet`）、門線 2.5 m、點半徑 5 m 加 1 m 白邊、箭頭照地圖比例（16 m），畫在最上層；backing store 跟著方框大小 × `devicePixelRatio`（ResizeObserver；橫拿手機 88 px 的小地圖也照樣清楚）。
   - **只在畫面會變時才重畫**：位置取到地圖上的半個 CSS 像素、方向取到 6°（箭頭只有約 3 px，6° 尖端移動約 1/3 px），兩次之間至少 48 ms（最多 20 次/秒）。桌機一場實測約 20 次/秒（只取到 0.1 m 時約 40 次/秒；畫得越多 commit 越貴，見下）。
   - 一幀裡 `place`（車、門）與 `others`（點）都變時只畫一次（microtask）。
   - 測試用的 `data-testid="kart-minimap-car"` 改在 canvas 上，最後放的位置在它的 `kartPose`（`x z 度`）；e2e `kart-spike` 改讀它。頁面上因此多一張 canvas：e2e 與截圖腳本找 3D 畫面的 `locator('canvas')` 一律改成 `canvas[data-engine]`（three.js 自己標的屬性）。
2. 移動中的障礙（貨櫃）每幀寫 `d` 改成有變才寫。
3. `kart-trace.mjs` 的每秒 ms 取到 0.1（原本取整數，layerize 這種 1 ms/秒以下的看不出來）。

### 35.2 外觀

同一時間點前後截圖（計時賽起跑格 1280×720@1 與 844×390@3、團隊多人房）：箭頭、門線、點的位置、大小、顏色看不出差別；放大到像素看，canvas 的反鋸齒與 SVG 略不同。車在小地圖上的移動從每幀變成最多 20 次/秒、每步半個到一個像素（桌機全速約 12 px/秒），肉眼看不出跳。截圖放在 PR。

### 35.3 數字（`kart-fps.mjs --scene jank --track riverside --laps 2 --trace 10`，困難 7 台道具賽；多人房＝房主＋7 台房間電腦車；前＝`origin/main` `b8cde67`（含 §34），後＝這個分支；`vite build --minify false`；前後輪流各 2 次，一次一個 preview）

桌機（1920×1080@1、高畫質、不降 CPU），ms 都是每幀，兩場以「／」分開：

| | 單機 前 | 單機 後 | 多人房 前 | 多人房 後 |
| --- | --- | --- | --- | --- |
| 回呼後的 rendering | 0.85／1.00 | **0.61／0.70** | 1.00／0.93 | **0.74／0.75** |
| 　layerize | 0.19／0.22 | **0.03／0.04** | 0.24／0.23 | **0.04／0.02** |
| 　paint＋prepaint | 0.14／0.15 | 0.11／0.13 | 0.15／0.12 | 0.13／0.12 |
| 　commit | 0.11／0.13 | 0.16／0.17 | 0.12／0.11 | 0.16／0.17 |
| layout 次數/秒 | 21／18 | 17／20 | 19／18 | 18／18 |
| 合成層（全部／有內容） | 24／16 | 22／15 | 31／21 | 29／20 |
| DOM 變動/秒（每幀的） | 60（小地圖的車） | **0** | 60 | **0** |
| 幀間隔 p50／p95（比賽中） | 16.7／16.8 ×2 | 16.7／16.8 ×2 | 16.7／16.8 ×2 | 16.7／16.8 ×2 |
| > 50 ms 幀 | 2／3 | 3／4 | 3／4 | 2／3 |

CPU 4×（844×390@3、中畫質；前 2 場、後 1 場——後的另一場是 backing store 還沒乘裝置像素比的版本，不算）：

| | 前 | 後 |
| --- | --- | --- |
| 回呼後的 rendering | 2.43／2.44 | **1.95** |
| 　layerize | 0.52／0.52 | **0.10** |
| 　paint＋prepaint | 0.41／0.39 | 0.39 |
| 　commit | 0.31／0.33 | 0.43 |
| layout 次數/秒 | 18／18 | 18 |
| 合成層 | 14／11、13／10 | 11／8 |
| 幀間隔 p50／p95 | 16.7／49.9、16.7／33.4 | 16.7／49.9 |
| > 50 ms 幀（GO 後 long task） | 64（67）／69（76） | 89（97） |

- **確定的**：比賽中每幀的 DOM 變動 60 → 0 次/秒；layerize 桌機每幀 0.19–0.24 → 0.02–0.04 ms、CPU 4× 0.52 → 0.10 ms；回呼後的 rendering 桌機少約 0.2–0.3 ms（約四分之一）、CPU 4× 少約 0.5 ms。合成層少 1–3 個。
- **代價**：canvas 每換一張圖 commit 要交一次，commit 每幀多約 0.05 ms（桌機）／0.1 ms（CPU 4×）；所以只在畫面會變時畫、最多 20 次/秒（不限時約 40 次/秒，commit 多 0.1 ms，桌機總和就跟前面差不多）。
- 幀間隔：桌機前後都是 16.7／16.8，> 50 ms 幀都是個位數；CPU 4× 這台機器 long task 一場一場差很多（67／76／97），> 50 ms 幀看不出差別。

### 35.4 之後

1. 比賽中主執行緒剩下的每秒變動是時間（20 次/秒）與速度（約 9 次/秒）的字，各自只排自己的盒子（§32、§34）。要再省得把這兩個也畫進 canvas／WebGL，要擁有者看過字的樣子。
2. 想讓 commit 的那一點也沒有，可以把小地圖會動的東西畫進 WebGL（像 §34 的名牌），但要多一張小地圖的 viewport／正交相機，留給之後。

## 36. 電腦端：內顯在 1080p 時動態解析度一直試回頂、試一次卡 1–2 秒（2026-12-08，`feat/smooth-desktop`）

擁有者 2026-12-08：手機實機暫不測，現在主要在電腦上玩，第一優先是畫面不卡、不延遲。之前幾乎都量 CPU 4×（模擬手機），電腦的條件沒量過。這一節不降 CPU、用真的顯示卡量桌機，找到一個桌機特有的卡頓並修掉。物理不動（`flatGolden`、`branchGolden` 照舊），外觀不變（停的解析度跟之前一樣，只是不再一直試回去）。

### 36.1 量法與機器

- 機器：Intel Core i5-14500、**Intel UHD Graphics 770 內顯**（擁有者這台，螢幕 1920×1080 60 Hz）、16 GB。Playwright 的 Chromium（headless shell）加 `--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist`，頁面裡讀 `WEBGL_debug_renderer_info` 確認是 `ANGLE (Intel, Intel(R) UHD Graphics 770 … Direct3D11)`，**不是 SwiftShader**（每一列輸出都印出來）。鎖 vsync（60 Hz）。
- `kart-fps.mjs --scene jank` 補的量測（只改腳本）：
  - `--screens qhd`（2560×1440@1）、`qhd15`（2560×1440@1.5，4K 螢幕放大 150 %）、`fhd2`（1920×1080@2，4K 放大 200 %）；桌機尺寸（`desktop`、`fhd`、`qhd*`、`fhd2`）不再開觸控（之前 `fhd` 有 `hasTouch`）。
  - `--gpu`：每個 rAF 到下一個 rAF 之間這個 context 的 **GPU 時間**（`EXT_disjoint_timer_query_webgl2`，量得到）；輸出 p50／p95／p99。
  - 比賽中每 0.5 秒記一次 pixel ratio 與 shed 級（`pixel ratio, shed`），看動態解析度什麼時候換。
  - `perf:board`／`perf:taps` 多 `--screens fhd`／`--screen fhd`，`perf:idle` 多 `--screen fhd`（1920×1080、滑鼠、CPU 不降）。
- 每一場開跑前檢查可用記憶體 ≥ 2 GB、沒有別的 agent 的 Playwright／Vitest，不符就等；只開一個 `vite preview`（埠 5811）。困難 7 台電腦車、道具賽、2 圈（約 70–100 秒）；多人房是房主＋7 台房間電腦車。
- 「高畫質」就是桌機的預設畫質（`loadQuality`：手機以外第一次是高），所以「預設」與「高」是同一組；另量中畫質對照。

### 36.2 量到的（修正前，`origin/main` `9e90c46`，每格兩場）

| 情境 | 開場最長 ms | 比賽中 p50／p95／p99 | > 33 ms 幀 | > 50 ms 幀 | pixel ratio（最後／換了幾次） | GPU ms/幀 p50／p95 | shed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1920×1080 河濱 高 | 83／83 | 16.7／16.8／33.3 | 73／52 | 2／2 | 0.85（4／4） | 13.9–14.6／16.6–17 | 0 |
| 1920×1080 河濱 中 | 67／67 | 16.7／16.8–33.3／33.3 | 99*／226 | 0／1 | 0.85、1（2／1） | 14.8–15／16.5–16.9 | 0 |
| 1920×1080 大屯 高 | 83／100 | 16.7／16.8／33.3 | 80／112 | 2／3 | 0.85（4／4） | 14.5–14.9／17.1–17.2 | 0 |
| 1920×1080 大屯 中 | 67／67 | 16.7／16.8／33.3 | 124／93 | 2／1 | 0.85、1（2／3） | 15／16.6–16.9 | 0 |
| 1920×1080 北投 高 | 67／83 | 16.7／16.8／33.3 | 86／112 | 2／1 | 0.85（6／6） | 14.3／17.1 | 0 |
| 1920×1080 北投 中 | 67／67 | 16.7／16.8／33.3 | 141／69 | 1／1 | 0.85、1（4／5） | 14.7–15／16.8–16.9 | 0 |
| 多人房 1920×1080 河濱 高 | 67／67 | 16.7／16.8／33.3 | 81／89 | 4／1 | 0.85、1（4／5） | 13.7–14.2／16.9–17 | 0 |
| 多人房 1920×1080 河濱 中 | 83／67 | 16.7／16.8／33.3–33.4 | 66／144 | 3／1 | 0.85、1（4／3） | 14.2–15／16.7–16.9 | 0 |
| 2560×1440@1 河濱 高 | 100／100 | 16.7／16.8／33.3 | 82／61 | 1／3 | 0.61（4／4） | 13.1–13.3／16.3–16.4 | 0 |
| 2560×1440@1.5 河濱 高 | 250／267 | 16.7／33.4／33.4 | **614／639** | 4／3 | 0.9（2／0） | 15–15.1／17.8–18.3 | 0 |
| 2560×1440@1.5 河濱 中 | 283／217 | 16.7／16.8–33.3／33.4 | 322／168 | 5／4 | 0.9（4／4） | 12.9–13.1／16.3–17 | 0 |
| 1920×1080@2 河濱 高 | 233／250 | 16.7／33.3／33.4 | **451／445** | 2／3 | 1.2（2／2） | 14.7–14.8／17.7–18.3 | 0 |

（比賽中約 4 200–5 900 幀。* 那一場量的時候我自己跑了一次 Vitest，不算。）

**長時間**（1920×1080 河濱 高、8 圈，比賽 4 分 25 秒，連同載入 268 秒）：JS heap 71–97 MB 鋸齒、沒有往上爬（整場回收 125 次，沒有一次在長幀裡）；geometries 498、textures 79、programs 45 從頭到尾不動；場景物件 419–557、DOM 230–245，不長。每 10 秒一段的 > 33 ms 幀數 0–51，**多的那幾段都是動態解析度往上試的那幾秒**（見下），不是越跑越慢。pixel ratio 整場換了 19 次。

讀法：

- **CPU 不是問題**：1× 時比賽中 JS 全部 284–347 ms／秒、其中幀內 234–320（每幀 4–5 ms）、幀外 long task 0–4 個；**shed（`shed.ts`）每一場都停在 0 級**、沒進穩定 30。
- **GPU 是上限**：UHD 770 在 1920×1080 高畫質原生解析度畫不到 60（0.85 時 GPU 約 14 ms，照像素數推 ratio 1 約 19 ms），動態解析度（`resolution.ts`）一開場就降到 0.85（1632×918），停在那裡時 GPU p50 約 14 ms、**幀間隔幾乎全是 16.7 ms**。中畫質在這張內顯上 GPU 時間跟高差不多（後處理與水面差一級，影子小一級，但主要成本是像素），一樣停在 0.85。
- **卡的是「往上試」**：`resolution.ts` 降一級後把剛離開的 ratio 封 30 秒，之後只要連續 4 秒 ≥ 57 fps 就再升回去；升回 1.0 那一秒 GPU 又不夠，幀間隔變成一半 16.7、一半 33 ms，**一秒裡掉到 50 以下才降回來，常常要 1–2 秒；若剛好在 50–57 fps 之間，既不降也不升，最多停了 19 秒**（大屯中第一場 28.8–47.9 s，那段 > 33 ms 119 幀，佔整場 124 幀的 96 %）。每 34 秒左右試一次，2 圈試 2–3 次；8 圈試了 9 次。停在 0.85 的那幾段（例如大屯中 50–80 s、河濱高 40–60 s）> 33 ms 是 0。
- **4K 螢幕放大 150／200 %**（2560×1440@1.5、1920×1080@2）：高畫質的頂是 2（或 1.5），畫的像素多 4 倍，動態解析度一路降到它的**底**（頂的 60 %：1.2／0.9，畫 2304×1296），在這張內顯上還是不夠（GPU p95 18 ms），比賽中 11–15 % 的幀是 33 ms；底再往下不能降，fps 又在 50 以上，所以也不會判成「最小解析度還太慢」去拿掉 MSAA（§11）。開場最長幀 217–283 ms（原生 4K 的第一秒，一秒降一級）。這要擁有者決定（見 36.6），這次不改。
- 2560×1440@1：頂 1，降到底 0.61（1562×878）就順（> 33 ms 61–82，多半也是往上試）。
- 120／144 Hz：見 36.5。

### 36.3 改了什麼（`src/kart/resolution.ts`，`tests/kart/resolution.test.ts`）

1. **往上一級是「試用」**（`TRIAL_SECONDS` 5 秒）：升級後 5 秒內，只要有一秒 < 57 fps（`STEADY_FPS`，不是原本的 50）就**馬上降回來**。50–57 fps 是 60 Hz 螢幕上 5–17 % 的幀變成 33 ms，看得出來；之前那種情況會停在那裡。
2. **試用失敗一次，下次等兩倍**：被封的時間 30 → 60 → 120 → 240 → 480 秒（`MAX_BLOCK_SECONDS`）；試用通過（5 秒都 ≥ 57）才回到 30。這個「失敗的 ratio 封多久」是自己的一個上限（`cap`／`capped`），之後在更低一級又因為一般的慢降一級（封 30 秒）時不會被蓋掉（第一版這裡會被蓋掉：多人房那場降到 0.72 之後 34 秒就又試了 1.0）。
3. 跟得上的機器永遠不降，所以永遠不試、什麼都不變；手機（CPU 4×）的動態解析度一樣照 fps 走，只是升回去的試探也照這個規則。

沒改：降級的門檻（< 50 fps）、底（頂的 60 %）、升級要 4 秒 ≥ 57、shed、pacer。

### 36.4 前後（1920×1080@1、河濱、高畫質，單機與多人房）

前＝`origin/main` `b8cde67`（含 #215、#216），後＝這個分支，都是 `npm run build`；一次一個 preview，換 build 就重開。順序：後 1 → 前 1、前 2 → 後 2（中間被系統記憶體不足中止過一次，那一批沒用；這一批開跑前可用記憶體 4.5 GB、負載 ≤ 13 %、沒有別的 agent 在量）。

| | 比賽中 p50／p95／p99 | > 33 ms 幀 | > 50 ms 幀 | sd | 往上試幾次（pixel ratio 換幾次） | GPU ms/幀 p50／p95 |
| --- | --- | --- | --- | --- | --- | --- |
| 單機 前 | 16.7／16.8／33.3（兩場） | 88／68 | 1／2 | 2.5／2.3 | 2／2（4／4） | 14.7–14.8／17–17.1 |
| 單機 後 | 16.7／16.7–16.8／**16.8**（兩場） | **31／22** | 1／1 | **1.4／1.4** | **1／1**（2／2） | 14.7／16.6–16.7 |
| 多人房 前 | 16.7／16.8／33.3（兩場） | 87／102 | 2／2 | 2.4／2.7 | 2／2（4／6） | 14.3／17.1–17.2 |
| 多人房 後 | 16.7／16.8／16.8、33.3 | **25／69** | 1／1 | **1.5／2.2** | **1／1**（2／4） | 14.4–14.5／16.7–17 |

多人房「後 2」那 69 幀：24 s 一段一般的慢（降到 0.72，不是往上試），33 秒後升回 0.85（試用通過）、再 4 秒試 1.0、1 秒內回 0.85；整場只試了一次頂。

**長時間**（同條件 8 圈，比賽約 4 分 25 秒，各 1 場；前是 36.2 的那一場，`9e90c46`）：

| | p99 | > 33 ms | > 50 ms | sd | 往上試頂（秒） | heap |
| --- | --- | --- | --- | --- | --- | --- |
| 前 | 33.3 | 337 | 9 | 2.9 | 9 次（約每 34 秒） | 71–97 MB |
| 後 | **16.8** | **44** | **1** | **1.0** | **3 次**（30、92、217 s：等 30 → 60 → 120 秒） | 71–96 MB |

後那一場每 10 秒一段：有試頂的 4 段 > 33 ms 6–10 幀，其他 22 段 0–2 幀。

- **確定的**：往上試的次數照設計變少（2 圈 2 → 1 次、8 圈 9 → 3 次），每次試只卡 1 秒（不再停在 50–57 fps 的那段）；> 33 ms 的幀單機少 55–70 %、長時間少 87 %，p99 從 33.3 變 16.8。停的解析度前後一樣（0.85），GPU 時間一樣，畫面一樣。
- CPU 端沒變（幀內 JS、GC 次數、long task 前後同一個量級）；物理沒碰。

### 36.5 高刷新率（120／144 Hz）：讀程式的推論，沒有實測

Playwright 的 headless Chromium 只有 60 Hz 的 BeginFrame，Chrome 也沒有模擬 120／144 Hz vsync 的參數（`--disable-gpu-vsync --disable-frame-rate-limit` 是完全不鎖，不是 144 Hz），量測機的螢幕也是 60 Hz，所以這一段是照程式推論：

- **不鎖 60**：比賽迴圈每個 rAF 都畫（`spikeLoop.ts`），144 Hz 螢幕跟得上就畫 144 fps。物理是固定 1/60 秒一步（`shared/kart/clock.ts`），畫的時候用 `alpha` 在兩步之間內插（`poseBetween`），所以 144 fps 時車子不會 0、1、0、1 步地跳，是順的。代價是 GPU／CPU 工作多 2.4 倍（筆電會熱、風扇轉）。
- **pacer（`pacer.ts`）只在穩定 30 時才 pace**：144 Hz 每 5 個 vsync 畫一幀（28.8 fps），120 Hz 每 4 個；vsync 長度從最短的一群間隔估、只往下修，120／144 Hz 估得出來。設定「60」的意思是「不進 30」，**不是**「鎖 60」。
- **shed**：「跟得上」是 p75 間隔 ≤ 18 ms，「慢」是 > 20 ms 而且 JS 佔一半以上；144 Hz 時 1–2 個 vsync（6.9／13.9 ms）都算跟得上，不會因為畫不到 144 就降畫面。
- **動態解析度**：門檻是固定的 50／57 fps，不看刷新率。144 Hz 螢幕上 GPU 不夠時，它會停在 57–72 fps 左右（2 個 vsync 13.9 ms 與 3 個 vsync 20.8 ms 混著），不會為了追 144 一直降解析度；混著的間隔差 6.9 ms，比 60 Hz 上 16.7／33.3 的差小得多。36.3 的試用規則照樣適用（試用時 < 57 就回去）。
- 沒有可變刷新率（G-Sync／FreeSync）的 144 Hz 螢幕在 57–72 fps 會有輕微的不均勻；要更穩可以加「高刷新率時鎖在刷新率的一半」（144 Hz → 72），要實機看過再說（36.6）。

### 36.6 還沒做的

1. **4K 螢幕放大 150／200 %＋內顯**：動態解析度到底還有 11–15 % 的幀 33 ms。兩條路，**要擁有者決定**：（a）底改成「不高於 1.0」之類的絕對值（畫面會比現在糊，但更順）；（b）在底的時候 50–57 fps 也算「最小解析度還太慢」，拿掉 MSAA（§11 的 `post.shed`，邊緣會比較鋸齒）。擁有者這台是 1920×1080@1，不受影響。
2. **開場一秒降一級**：原生解析度太重的螢幕，開場前幾秒是 67–283 ms 的幀（GPU）。可以記住上一場停在哪個 ratio、下一場從那裡開始（`localStorage`），開場就不必從頂一級一級降。
3. 120／144 Hz 實機：擁有者若有高刷新率螢幕，`?fps`／`__kartSpike.render` 看 `vsyncMs`、`pixelRatio`；要不要「鎖刷新率一半」看實機。

## 37. GPU：1080p 高畫質一幀 17 → 9 ms，外觀不變，停在原生解析度（2026-12-10，`feat/smooth-gpu-cost`）

§36 量到 GPU 是電腦上的上限：UHD 770 在 1080p 高畫質撐不住原生解析度，停在 0.85。這一節把一幀的 GPU 時間拆開，拿掉三項「做了但沒有人看得到」的工作。物理沒碰；解析度規則（`resolution.ts`）、畫質設定都沒改。

### 37.1 量法

- 機器與瀏覽器參數同 §36（真的 UHD 770，D3D11）。**凍結一幀來量**：比賽跑到固定的 tick 後停掉頁面的 rAF，同一個場景、鏡頭、解析度（1.0）反覆畫，一次只切一個項目。各項隨機順序輪流、5–10 輪，每次換項目丟掉前 4 幀，`EXT_disjoint_timer_query_webgl2` 取 p50。量測用的頁面勾子沒有留在程式裡。
- **不鎖 vsync**。鎖 60 Hz 時 GPU 有空檔，量到的毫秒不會跟著工作量變少：改後的比賽計時器還是 p50 約 14.8、p95 約 20–21 ms，卻幾乎沒有掉幀（推測是內顯負載低就降頻，沒有另外驗證）。所以**比 GPU 成本要看不鎖 vsync 的數字**，§36 表裡的 GPU ms 也只能當「有沒有頂到上限」看。

### 37.2 拆解（1920×1080、高畫質；基準約 17 ms，另一個時間點 20.7）

| 項目 | 約省 ms | 備註 |
| --- | --- | --- |
| **MSAA 緩衝的深度 resolve** | **5.6–5.9** | three.js 預設連深度一起 resolve，後處理只讀顏色 |
| 陰影 pass 整個 | 1.3–1.4 | 幾乎全是清 2048² 的 RGBA8 顏色；投影物件只佔約 0.15 |
| 天空、地面先畫的 overdraw | 0.85–1.1 | three.js 的不透明物件先照材質排，不是由近到遠 |
| bloom 整組 | 1.5–1.6 | |
| 最後一道後製換成純複製 | 0.6 | 剩下的是全螢幕寫入本身 |
| MSAA 4× → 2×／關 | 0.4–0.6／0.6–1.1 | 深度 resolve 拿掉之後 |
| 陰影貼圖 2048 → 1024 | 0.9–1.0 | 大半就是上面那塊顏色 |
| 接收陰影（PCF 取樣） | 約 0.5 | |
| Standard 全換 Lambert | 約 0.3 | |
| 各向異性 8 → 4 | 約 0.3 | |
| 藏掉全部透明物件（粒子、光暈、煞車痕） | 0–0.8 | |
| 全部改由近到遠排序 | 0.7–0.8 | 沒有比「天空、地面晚畫」多省，還要多換材質 |
| bloom 緩衝改 R11G11B10／連場景一起 | 0.8／1.7–2.1 | 外觀有差，見 37.6 |
| 解析度 1 → 0.85 | 2.7 | 對照用 |

每像素的光源白天只有一盞半球光與一盞方向光，夜間高畫質多一盞自己車的聚光燈（淡海同一幀 18.2 → 10.1 ms）。水面沒有單獨量。

### 37.3 改了什麼

1. **只 resolve 顏色**（`post.ts`）：場景緩衝 `resolveDepthBuffer: false`。
2. **陰影貼圖的顏色改成一個像素 1 byte**（`shadowMap.ts`，新檔）：只有深度被讀，但 render target 一定要有顏色。照 three.js r186 在 `WebGLShadowMap` 裡自己建的那個做，只換顏色格式；**升級 three.js 時要對一下那一段**。
3. **天空、水、地面在其他不透明物件之後畫**（`art/drawOrder.ts`，新檔）：被路、車、房子蓋住的像素在深度測試就擋掉，不必著色。天空推到深度的最後面，而且要在**地面之前**畫：地面有 `polygonOffset`，接近地平線的地方深度也被推到最後面，第一版把天空放最後，老街地平線上遠處的地面就被天空蓋掉一條線。

`tests/kart/gpuCost.test.ts` 鎖住這三件事。

### 37.4 外觀

同一個凍結幀，用新的與舊的做法各畫一次逐像素比（1920×1080）：

- 高畫質 16 張賽道：13 張 0 差異；港邊 1、砲台 2、防波堤 1 個像素。
- 高畫質夜間另一個時間點（淡海、老街）：0 差異。
- 中畫質 4 張：河濱、淡海 0；港邊 1、大屯 3 個像素。

### 37.5 前後數字

固定解析度 1.0、不鎖 vsync，GPU p50／p95（ms；「前」是同一個 build 把三項切回舊做法）：

| | 前 | 後 |
| --- | --- | --- |
| 河濱（兩個時間點） | 17.0／18.9、16.9／20.5 | **9.2／11.1、9.0／10.4** |
| 大屯（兩個時間點） | 17.2／18.8、16.5／18.1 | **9.1／10.2、8.6／10.2** |

自動解析度、鎖 60 Hz（`kart-fps.mjs --scene jank --gpu --laps 2`，困難 7 台、道具賽；前＝`origin/main` `1036016c`；前後輪流各 2 場）：

| | 停在哪一級 | 比賽中 > 33 ms 幀 | 開場 > 33 ms 幀 |
| --- | --- | --- | --- |
| 1920×1080 河濱單機 前 → 後 | 0.85 → **1.0** | 28、11 → **1、2** | 28、21 → 2、2 |
| 1920×1080 大屯單機 | 0.72、0.85 → **1.0** | 35、58 → **0、0** | 29、20 → 0、0 |
| 1920×1080 河濱多人房 | 0.85 → **1.0** | 62、67 → **13、2** | 32、37 → 2、2 |
| 1920×1080 淡海單機（夜間，各 1 場） | 0.85 → **1.0** | 71 → **1** | 28 → 4 |
| 2560×1440@1 河濱單機 | 0.61 → **0.85** | 20、18 → 42、15 | 60、56 → **16、20** |
| 2560×1440@1.5 河濱單機 | 0.9 → 0.9（底） | 468、483 → **58、112** | 79、78 → 71、58 |

- **1080p**：全程停在 1.0，比賽中幾乎不掉幀，開場也不再一級一級往下降。
- **2560×1440@1：省下的時間換成了解析度，不是更順**。停的那一級從 0.61 升到 0.85（畫的像素是 1.9 倍），比賽中 > 33 ms 的幀沒有變少。加上先前中途停掉的那一批（前 25、後 42，後那場還降到過 0.72），三場平均是前 21、後 33 幀（約 4 300 幀裡 0.5 → 0.8 %）；後的三場 15–42 差很大，樣本不夠說一定變差，但也不能說變好。多的幀在 GO 後前 30 秒：看起來 0.85 在這裡剛好頂到上限，而 `resolution.ts` 要一秒低於 50 fps 才降一級，偶爾掉一幀不會降。開場倒是明顯變好。
- **2560×1440@1.5（4K 放大 150 %）**：本來在底（0.9）還撐不住，比賽中 12–13 % 的幀是 33 ms；現在同樣停在底，剩 1.4–2.7 %。
- GO 後新編的 shader program 每一場都是 0（含夜間的淡海）。

### 37.6 沒做的

1. **顏色緩衝改 R11G11B10**（要擁有者決定，這次不做）：只改 bloom 省 0.8 ms，3–7 % 的像素有差、最多差 10／255；連場景一起省 1.7–2.1 ms，但近七成到近九成的像素有差、最多差 22，天空漸層可能看到色帶。
2. **MSAA 4× → 2×**（不做）：深度 resolve 拿掉之後只剩 0.4–0.6 ms，不值得讓邊緣變鋸齒。
3. **1440p 以上的解析度下限**（§36.6 第 1 項）：照 37.5 的新數字另外處理。

## 38. 4K 螢幕放大 150／200 %：解析度下限放低一級（2026-12-11，`feat/smooth-hidpi-floor`）

§36.6 第 1 項與 §37.6 第 3 項。擁有者決定：高 DPI 螢幕配內顯時放低解析度下限，不關 MSAA。先確認 §37 之後還需不需要，再選下限。

### 38.1 量法

機器與參數同 §36（UHD 770、鎖 60 Hz、河濱、高畫質、困難 7 台、道具賽、2 圈），在 §37 合併後的 main 上。一次一場、每場新開瀏覽器與 `vite preview`；下限用量測專用的 build 切換（沒有留在程式裡），順序 60、51、43、43、51、60 %（頂級的幾成）。

### 38.2 數字

| 螢幕 | 下限 | 停在（畫的像素） | 比賽中 > 33 ms 幀 | 其中 GO 後 30 秒 | 開場 > 33 ms 幀 |
| --- | --- | --- | --- | --- | --- |
| 2560×1440@1.5 | 60 %（原本） | 0.9（2304×1296） | 232*、334、274（5.6–8.1 %） | 163、141 | 74、69、74 |
| | **51 %** | 0.78（1996×1123） | **18、14** | 9、7 | 65、65 |
| | 43 % | 0.78（沒有再往下） | 14、15 | 8、3 | 69、68 |
| 1920×1080@2 | 60 %（原本） | 1.2（2304×1296） | 108*、230、236（2.6–6.0 %） | 91、121 | 64、75、63 |
| | **51 %** | 1.04（約 1997×1123） | **50、32** | 39、12 | 71、70 |

（* 前一批背景量測，中途被中止，只留下這一場。）改好的程式各再跑 1 場：@1.5 是 68 幀（GO 後 30 秒 21），@2 是 107 幀（GO 後 30 秒 3）；@2 那場往上試 1.22 通過、之後停在 1.22，多的幀都在那一段。

- **確定的**：原本的下限在這兩種螢幕都撐不住，放低一級後 > 33 ms 的幀少很多，放低的每一場都比同螢幕沒放低的每一場少。
- **選 51 %**：正好是 60 % 再降一級。43 % 沒有比較順，解析度根本沒有降到那一級，所以選比較不糊的。
- §37.5 量到 @1.5 是 58、112 幀，這次 232–334，場次與時段的起伏大；但放低之後兩批都更少。
- 開場沒有變（一樣一秒降一級）。

### 38.3 改了什麼

`resolution.ts` 的 `floorShare`：`devicePixelRatio` ≥ 1.5，**而且**原本的下限畫出來仍比 1920×1080 多像素，下限才用 51 %。所以手機、平板、縮小的視窗、1920×1080 筆電放大 150 % 都不變（它們的下限像素本來就少，再低只會糊）；100 % 的螢幕不管多大都不變。跟得上的顯示卡不會降到下限，也就沒有任何差別。MSAA 的規則不變。

### 38.4 外觀

同一個比賽時刻（河濱第 1 100 步）各截一張：車子、路面看不出差別；遠處的彎道標誌、樹與路緣的邊緣略軟一點。HUD 是網頁元素，不受影響。

### 38.5 記住上一場的解析度：量了，沒有好處，不做

§36.6 第 2 項。做法（分支 `feat/smooth-resolution-memory`，保留未合併）：比賽結束把停住的那一級存在瀏覽器，下一場從那裡開始。2560×1440@1 前後交錯各 3 場（後＝已有紀錄的那一場）：

| | 開場 > 33 ms 幀 | GO 後 30 秒 > 33 ms 幀 | 整場 > 33 ms 幀 |
| --- | --- | --- | --- |
| 從頂開始（現在） | 24、22、24 | 33、3、4 | 48、29、45 |
| 從上一場的 0.85 開始 | 21、23、14 | 39、8、38 | 52、33、60 |

開場只少一點點，GO 後反而沒有比較好：現在的開場會先掉到 0.72，GO 後前 30 秒剛好有餘裕；從 0.85 開始就一路頂著上限（§37.5 說的同一件事）。1920×1080@1 在 §37 之後全程是 1.0，沒有東西可記。

## 39. 高解析度開場：在載入畫面後面先量 GPU，直接從撐得住的那一級開始（2026-12-11，`feat/smooth-hidpi-opening`）

### 39.1 原因

2560×1440@1.5 與 1920×1080@2 的開場有 63–71 幀 > 33 ms。紀錄確認是 **GPU 超載**，不是編譯或上傳：這些幀的 JS 只有 4–12 ms，新增的 program、幾何、貼圖都是 0，幀距在頂級約 50 ms、降兩級後約 33 ms。另外每降一級要重建 render target，各卡一幀 50–150 ms。從頂級降到底要四級，一秒一級，整個開場（約 4 秒）都在降。

### 39.2 做法

- **先量再開場**：第一幀畫好、載入畫面還在時，同一個畫面再畫 4 次，每次等 GPU 做完（`Scene.gauge`）。取**最快**的一次，所以單次或幾次卡頓不會讓它降級。照像素數換算，直接從 10.5 ms 內的最高一級開始，放不下就從下限開始（`openingRatio`）。新大小的緩衝也在載入畫面後面建好。之後照原本的規則升降。
- 只在頂級像素超過 1080p 的 1.25 倍時量：1080p 螢幕、筆電與手機都不量。
- **桌機大小的畫布，上畫面的第一秒不計**：那半秒是頁面在換畫面，跟解析度無關，卻會讓 1080p 與 1440p 多降一級（改前的 1080p 三場有一場開場掉到 0.85）。
- 降一級後離下限不到 0.03 就直接到下限（原本會 0.78 → 0.77 多卡一次）。

預算試過 12 ms：2560×1440@1 會從 0.85 開始，三場有兩場 GO 後 30 秒掉 45、109 幀。車陣前的畫面比路上便宜，所以收到 10.5 ms。

### 39.3 數字

機器與參數同 §38，但每場 1 圈；前後交錯，一次一場。每格是各場的 > 33 ms 幀數。「前」含調整做法期間交錯跑的場次。

| 螢幕 | | 開場 | GO 後 30 秒 | 開場用的級數 |
| --- | --- | --- | --- | --- |
| 2560×1440@1.5 | 前 | 71、66、68、70 | 2、49、6、8 | 1.5 一路降到 0.78 |
| | **後** | **5、7、5** | 7、4、44 | 0.77 |
| 1920×1080@2 | 前 | 66、66、64、63、63 | 6、26、19、39、1 | 2 一路降到 1.04 |
| | **後** | **5、5、6** | 0、2、1 | 1.02 |
| 2560×1440@1 | 前 | 20、24、21、26 | 3、2、7、32 | 1 → 0.85 或 0.72 |
| | **後** | **5、6、4** | 1、5、2 | 0.72、0.72、0.6 |
| 1920×1080@1 | 前 | 12、4、4 | 1、3、1 | 1.0（第一場掉到 0.85） |
| | **後** | 4、3 | 1、0 | 1.0 |

正式程式再各跑 1 場：@1.5 開場 5、GO 後 30 秒 11；@2 開場 3、GO 後 30 秒 0。

- **確定的**：開場每一場都好很多。2560×1440@1 也一起變好。
- **GO 後 30 秒**：@2 變好；@1.5 起伏大（後的 44 幀集中在第 20–30 秒，原因見 §42），不能說有變。
- 2560×1440@1 的 GPU 時間場次間差很多（頂級 15–23 ms），所以有一場從 0.6 開始，約 37 秒後才回到 0.85，前段比較糊。
- GO 後第 30–40 秒往上試一級時掉的幀（10–43）沒有變，那是下一項。
- 代價：開始載入到 GO 在高 DPI 螢幕多 0.4–0.6 秒（約 9.1 → 9.4–9.8 秒），只在要量的螢幕。GO 後新編的 program 每一場都是 0。

## 40. 往上升一級之後頂著上限：明顯撐不住的不試，掉幀累積就退回（2026-12-11，`feat/smooth-step-headroom`）

### 40.1 原因

把 §38、§39 的紀錄按級數拆開看：

- 低一級幾乎不掉幀；升上去的那一級（1920×1080@2 的 1.2）每秒掉 2–5 幀。試用只看「這一秒有沒有 57 fps」，一秒掉 3 幀仍算通過；之後要低於 50 fps 才降，所以一直留著。
- 更糟的是還會從那裡再往上試（1.41；2560×1440@1 的 1.0），幾乎每次都失敗，一次掉 8–17 幀。

### 40.2 做法（`resolution.ts`）

- **不試明顯撐不住的**：§39 開場量到的 GPU 時間照像素數換算，超過 14 ms 的級數這一場都不試（`reachOf`）。沒量的螢幕（1080p、筆電、手機）沒有這個上限。
- **升上去後數掉幀**：只在高於「已知撐得住的級數」（`base`：開場那一級，或降到過的最低一級）時算。每一幀 > 25 ms 加 1，每秒減 0.5；累積到 8 就退回一級，120 秒內不再試。剛升上去的第一秒不算（重建緩衝本來就會卡）。
- 升上去的那一級自己在掉幀時，不再往上試。

不會來回跳：退回後 120 秒不試同一級。不會讓原本穩定的級數變低：這條規則最低只退到 `base`，開場那一級不受影響。

### 40.3 數字

機器與參數同 §38（2 圈），前後交錯，一次一場。> 33 ms 的幀數：

| 螢幕 | | GO 後 30 秒起 | 整場 | 最後停在 |
| --- | --- | --- | --- | --- |
| 1920×1080@2 | 前 | 56、71、34 | 62、77、35 | 1.2、1.02、1.2 |
| | **後** | **25、21、16** | 25、21、20 | 1.02（約 64 秒時從 1.2 退回） |
| 2560×1440@1 | 前 | 25、17、39 | 27、21、41 | 0.85 |
| | **後** | **11、4、5** | 15、6、45 | 0.85、0.85、0.84 |
| 2560×1440@1.5 | 前／後 | 8／0 | 12／18 | 0.77 |
| 1920×1080@1 | 前／後 | 0／0 | 17／1 | 1.0 |

正式程式再各跑 1 場：@2 是 16（整場 46），停在 1.02；2560×1440@1 是 13（整場 28），0.85 掉幀後在第 40 秒退回 0.72。

- **確定的**：GO 後 30 秒起，兩種螢幕「後」的每一場（含正式程式）都比「前」的每一場少。前 30 秒還沒升級，這次的改動影響不到。
- 2560×1440@1 第三場「後」在第 10–30 秒掉了 39 幀，所以整場沒有比較少；那時還在開場那一級，原因當時沒有查出來，§39 的 @1.5 也有過一場這樣（後來查到了，見 §42）。
- **代價**：1920×1080@2 最後停 1.02 而不是 1.2，畫面軟一點；2560×1440@1 通常仍是 0.85，忙的時候會在 0.72 待 120 秒。
- 開場量 GPU 時如果剛好偏慢，這一場能升到的級數會低一級左右。
- 2560×1440@1.5 與 1920×1080@1 只各量 1 場，用來確認沒變差，不能說變好。

## 41. 1080p 全賽道普查；被海霧打到那 1.6 秒掉幀（2026-12-11，`feat/smooth-survey`）

### 41.1 普查：1920×1080@1、高畫質、自動解析度

機器與參數同 §36（UHD 770、鎖 60 Hz、困難 7 台、道具賽），main `8b5af0d4` 的正式 build，1 圈、每張 1 場。`--gpu` 開著。

| 賽道 | 比賽中 > 33 ms（> 50 ms） | 時刻（GO 後秒） | 開場 > 33 ms | 停在 | GO 後新編 program |
| --- | --- | --- | --- | --- | --- |
| 河濱 | 0（0） | | 1 | 1.0 | 0 |
| 港邊 | 4（0） | 0.1、30 | 8 | 1.0 | 0 |
| 淡江校園 | **10**（0） | 12.1–13.4、27 | 2 | 1.0 | **1** |
| 老街 | 8、1（0） | 14.0–14.3、41.5 | 1、10 | 1.0 | 0 |
| 觀音 | 0（0） | | 3 | 1.0 | 0 |
| 紅樹林 | 7（0） | 6.5、15.9、39 | 3 | 1.0 | 0 |
| 砲台 | 0（0） | | 3 | 1.0 | 0 |
| 淡海（夜） | 0（0） | | 2 | 1.0 | 0 |
| 大屯 | 1（0） | 0.1 | 2 | 1.0 | 0 |
| 碼頭 | 6（0） | 22、25.5 | 4 | 1.0 | 0 |
| 燈籠巷 | 6（0） | 6、13 | 1 | 1.0 | 0 |
| 工地 | 1（0） | 12 | 1 | 1.0 | 0 |
| 竹圍 | 1（0） | 24.5 | 3 | 1.0 | 0 |
| 防波堤 | 2（0） | 0.2、13 | 2 | 1.0 | 0 |
| 北投 | 0（0） | | 2 | 1.0 | 0 |
| 八里 | 1（0） | 5.7 | 3 | 1.0 | 0 |
| 河濱多人房 | 1（0） | 0.1 | 0 | 1.0 | 0 |
| 河濱計時賽（3 圈） | 1（0） | 45 | 4 | 1.0 | 0（終點後 2） |

**每一張都停在 1.0，p99 都是 16.8 ms，比賽中沒有任何一幀超過 50 ms。** 每張只有 1 場，所以 0 和 7 的差別不能拿來排名。最差的校園與老街各重跑 3 場（改前）：校園 0、0、1，老街 2、2、7。

- **校園每一場都在 GO 後約 8 秒新編 1 個 program**（7 場裡 7 場），其中一場那一幀的 JS 是 39 ms。已修（41.4）。
- **老街**掉的幀多在同一個地方（夜市前那個彎，GO 後 14–15.5 秒），是那裡的場景比較重，一圈 1–4 幀，不處理。河濱第一個彎（6.5 秒、八台擠在一起搶道具箱）也是這樣。
- 校園 12.1–13.4 秒那一串是另一回事，見下。

### 41.2 一串掉幀的原因：海霧的 CSS 模糊

那一串很規律：突然開始、每 4–9 幀掉一幀、約 1.5 秒後突然停。JS 只有 4–7 ms，比賽自己的 GPU 時間反而比平常短（14 → 10 ms）。也就是說 GPU 在忙**比賽以外**的東西。1.6 秒正好是被海霧打到時畫面蒙住的時間，而那層霧有 `backdrop-filter: blur(3px)`：瀏覽器的合成器每一幀都要把整個畫面複製出來、模糊、再疊回去。

在同一場比賽裡輪流疊上各種全螢幕的東西，各 1.6 秒（河濱 2 圈，1080p）：

| 疊上的東西 | 每秒掉幀 |
| --- | --- |
| **霧（有模糊）** | **4.0** |
| 霧（拿掉模糊，其他一樣） | 0 |
| 被打到的紅邊 | 0 |
| 拿掉所有面板的背景模糊 | 0 |
| 什麼都不疊 | 0 |

### 41.3 改了什麼

直接拿掉模糊，外觀差別很明顯（截圖比過），所以改成**由比賽自己畫同樣的模糊**（`src/kart/fogBlur.ts`）：畫面與名牌都畫好之後，把畫布複製一份，在一半大小上橫、直各模糊一次，再照霧的濃度疊回去。濃度跟 CSS 動畫走同一條曲線（`race/fogTime.ts`）。霧的底色、漸層、文字仍是原本的 CSS。左上角的名次面板原本也在霧底下，改成只模糊那一小塊。低畫質（畫布自己做 MSAA）也走同一條路，看過截圖。

它的 program 與緩衝在載入畫面後面就準備好，只有道具賽會建。

### 41.4 校園的 program

陰影用的深度材質是所有「一次畫很多個」的物件共用一個。three.js 只在「有沒有個別顏色」改變時重新挑 shader，挑的時候卻連材質有沒有貼圖、哪一面都算進去，所以會編出哪幾個要看畫的順序；預熱的順序跟比賽中不同，就漏了一個。改成同一種（顏色、貼圖、面都一樣）才共用（`art/trackArt.ts`）。改後校園 3 場都是 0，另外 5 張各 1 場也是 0。

### 41.5 數字

每 4 秒強制起一次霧（量測用的 build，正式程式沒有這個開關），河濱 1 圈，前後交錯各 3 場：

| 螢幕 | | 霧裡每秒掉幀 | 霧裡 fps | 沒有霧時每秒掉幀 | 整場 > 33 ms 幀 |
| --- | --- | --- | --- | --- | --- |
| 1920×1080@1 | 前 | 3.5、2.5、3.9 | 56–57 | 0、0、0.1 | 62、42、74 |
| | **後** | **0.1、0.1、0** | 60 | 0、0、0 | 1、1、0 |
| 2560×1440@1.5 | 前 | 17.5、17.3、17.3 | **39** | 0.1、0、0 | 296、292、297 |
| | **後** | **1.4、0.5、0.7** | 58–60 | 0.1、0、0 | 27、9、11 |

- **確定的**：兩種螢幕「後」的每一場都比「前」的每一場少很多。前的其中一場還因為霧被降到 0.85，後的沒有。
- **外觀**：同一個地方、同樣濃度的截圖並排看不出差別（不是逐像素相同）。
- **代價**：道具賽多占約 12 MB 顯示記憶體（1080p）；霧裡 GPU 仍多一點工作，4K 螢幕還會零星掉幀。
- 沒有霧的比賽不受影響。這台機器的普通一圈大約有 0–1 次霧。

## 42. GO 後第 10–30 秒那一串掉幀：就是海霧（2026-12-11，`feat/smooth-burst`，只改量測腳本與文件）

§39.3（2560×1440@1.5 一場 44 幀）與 §40.3（2560×1440@1 一場 39 幀）留下的問題。

### 42.1 翻舊紀錄

| 那一場 | 那一串 | 長度 | JS 中位數 | 級數 |
| --- | --- | --- | --- | --- |
| @1.5，整場 44 幀 | 第 23.2 秒起 35 幀 | 1.55 秒 | 3.6 ms | 0.77，沒有變 |
| @1，整場 45 幀 | 第 19.4 秒起 39 幀 | 1.58 秒 | 5.2 ms | 0.72，途中被拖到 0.6 |
| @1（§39 調整時） | 第 26.4 秒起 34 幀 | 1.62 秒 | 4.0 ms | 0.72，途中被拖到 0.6 |
| @1（§38.5） | 第 24.0 秒起 31 幀 | 1.55 秒 | 3.8 ms | 0.72，途中被拖到 0.6 |
| @1.5（§38） | 第 35.1 秒起 36 幀 | 1.55 秒 | 4.1 ms | 0.78 |

一看就是同一件事：每次都約 1.6 秒，每秒 20–25 幀，突然開始、突然停，而且發生的時刻每場不同（所以不是賽道的某個地方，也不是 GPU 降頻或溫度，那些不會剛好 1.6 秒就結束）。海霧蒙住畫面正好是 1.6 秒，什麼時候被打到看運氣。舊紀錄沒有記「當時有沒有霧」，所以舊的那幾場只能這樣對，不能直接證明。

### 42.2 重現

在改前的 build 強制起霧，每次都重現同樣的一串（2560×1440@1.5，1 場 4 次）：28–29 幀、1.5–1.6 秒，比賽自己的 GPU 時間 10 ms（整場是 13 ms）。**GPU 時間變短卻一直掉幀**，表示 GPU 在忙比賽以外的東西，也就是那層全螢幕 CSS 模糊（§41.2）。

2560×1440@1、每 4 秒一次霧、1 圈、前後交錯各 3 場（@1.5 與 1080p 在 §41.5）：

| | 霧裡每秒掉幀 | 霧裡 fps | 整場 > 33 ms 幀 | 級數 |
| --- | --- | --- | --- | --- |
| 前 | 15.0、14.9、15.0 | 44–45 | 250、244、247 | 兩場從 0.72 被拖到 0.6（另一場開場就是 0.6） |
| **後（§41）** | **0.8、0.4、0.6** | 59–60 | 14、7、11 | 0.72，沒有被拖下去 |

不強制起霧的一般比賽（§41 之後，河濱 1 圈各 3 場，`> 33 ms` 幀）：2560×1440@1 是 0、1、5，@1.5 是 10、13、20。六場裡有一場真的被霧打到，那 1.6 秒掉 6 幀，同時正在試升一級。

### 42.3 還剩下的

- **@1.5 剩下的幾乎都是第 28–32 秒試升到 0.91**：每場掉 7–15 幀，這三場都失敗退回。有一場改前的 build 升上去就站住了，所以不是一定撐不住，這次沒有改。
- GO 後前 1.6 秒的零星幾幀（八台車擠在一起）在 §39、§40 之後只剩 0–4 幀。

### 42.4 量測腳本

`kart-fps.mjs --scene jank` 現在會列出每一串掉幀（六幀以上、彼此相隔不到 0.3 秒）的時刻、長度、那段的 GPU 時間（`--gpu`）、當時有沒有全螢幕的東西蓋著，以及 GO 後編了哪個 program。以後再看到一串，先看這幾行：**GPU 時間比整場短＝網頁自己的繪圖；比整場長＝場景變重**。

## 43. 連續玩：轉場與連玩五場後的記憶體（2026-12-13，`feat/smooth-transitions`，只改量測腳本與文件）

`kart-fps.mjs --scene chain`：同一個頁面連續比賽，量每一段轉場花的時間（點下去到下一個畫面出來）與那段的最長幀，每場結束後強制回收兩次再記頁面還留著的東西。每場 1 圈、困難 7 台、道具賽、1920×1080@1 高畫質；比賽中段（GO 後 1–30 秒）頁面時鐘加快 8 倍，只量轉場。main `59dcdd19`（＝#224、#225 之後）的正式 build。

### 43.1 轉場（3 次執行，共 12 場）

| 轉場 | 花的時間 | 最長幀 | > 50 ms 幀 |
| --- | --- | --- | --- |
| 選單「開始」→ 比賽出現（河濱，第一次） | 1.69–1.86 秒 | 50–67 ms | 1–2 |
| 「再來一場」→ 比賽出現（同賽道） | 1.31–1.48 秒 | 50–83 ms | 0–5 |
| 結果 →「改設定」回選單 | 0.54–0.59 秒 | 50–67 ms | 0–3 |
| 選單 → 換賽道（大屯）比賽出現 | 1.58–1.74 秒 | 67–83 ms | 4–9 |
| 大獎賽卡片「開始第 N 場」→ 比賽出現 | 1.37–1.42 秒 | 50–67 ms | 1–2 |
| 終點 → 頒獎台 | 0.01–0.32 秒（大獎賽第 1 場 4.0 秒，是終點秀，等其他車） | 0–67 ms | 0–1 |
| 頒獎台「略過」→ 結果 | 52–86 ms | 0 | 0 |
| 大獎賽結果 →「下一站」卡片 | 62 ms | 0 | 0 |

- 會卡的幀都在**比賽出現之前**、載入畫面還在的時候（建場景、編 program、上傳貼圖，§18、§19 已切片），比賽出現後的 1.5 秒內 > 50 ms 都是 0。最長的一幀 83 ms，沒有超過 100 ms 的。
- 每一場 GO 後新編的 program 都是 0（12 場）。
- 換賽道比同賽道多 0.3 秒、多幾幀 67 ms：新賽道的布景要建。這是已經切片的工作，沒有明確可以再省的地方，這次不改。

### 43.2 連玩五場後頁面留著的東西

| 每場結束後 | 第 1 場 | 第 2 場 | 第 3 場 | 第 4 場 | 第 5 場 |
| --- | --- | --- | --- | --- | --- |
| JS heap（MB） | 16.9 | 18.0 | 18.4 | 19.0 | 19.5 |
| WebGL context／program／貼圖／GPU 記憶體 | 0／0／0／0 | 0／0／0／0 | 0／0／0／0 | 0／0／0／0 | 0／0／0／0 |
| DOM 節點 | 338 | 340 | 341 | 342 | 343 |

- 比賽中每場都一樣：GPU 約 209 MB、1 個 context、49 個 program、87 張貼圖（大屯 46／84；大獎賽第 2 站 59／95，是那站自己的東西），結束後全部放掉，頒獎台的 context 也是。
- heap 每場多約 0.6 MB：比對第 2 與第 5 場的 heap snapshot，多出來的是 V8 編好的機器碼（約 0.8 MB）與量測腳本自己記的每幀紀錄，遊戲的物件沒有增加。大獎賽的監聽器多了一批（197 → 345）是大獎賽畫面本身，第 2 站後沒有再增加（343）。
- 量測腳本原本會留住被丟掉的 WebGL context 與每個 shader 的原始碼，讓 heap 看起來每場長 4 MB；已修（只影響量測）。

## 44. 2560×1440@1.5 第 28–32 秒試升到 0.91：試過兩種做法，都不合併（2026-12-13，只改文件；實驗在分支 `feat/smooth-trial`）

### 44.1 那一下是什麼

@1.5 從 0.77 開場，約 29 秒時試升到 0.91。兩種失敗方式：

- **試用那一秒就崩**（12/11 的 3 場）：一升上去每幀都 2 個刷新，那一秒掉 7–17 幀，秒末判試用失敗退回。
- **通過試用後一直漏**（12/13 的 4 場，全部這種）：前 5 秒只掉 0–3 幀，之後每秒掉 2–3 幀，§40 的累積規則 3–7 秒後才退回，每場 11–17 幀。

### 44.2 做法一：比賽中自己量 GPU，換算到上一級超過 16 ms 就不試（放棄）

用 timer query 抽樣量比賽本身的 GPU 時間（中位數）：

| 螢幕 | 開場那一級 | 那一級的 GPU | 照像素數換算到上一級 | 上一級實際 |
| --- | --- | --- | --- | --- |
| 2560×1440@1.5 | 0.77 | 11.4–12.8 ms | 15.9–17.9 ms | 撐不住 |
| 2560×1440@1 | 0.72 | 10.4–12.6 ms | 14.5–17.5 ms | **12.3–13.2 ms**，站得住 |

GPU 時間不跟像素數成正比（固定成本大），兩種螢幕換算後重疊，門檻壓到擋得住 @1.5 就會擋到 @1 原本站得住的 0.85。分不開，所以放棄。

### 44.3 做法二：試用中一秒內掉 4 幀就立刻退回

一秒內掉 4 幀，這一秒本來就不到 57 fps、秒末一樣會判失敗，所以只是提早退回，不會讓原本通過的試用變失敗（單元測試有寫）。只對「試用那一秒就崩」有用（17 幀可以變成約 6 幀），但 12/13 的場次全部是「通過試用後一直漏」，前後各 2 場看不出差別（後 10、15；前 14、14）。差別被場次起伏蓋過，不合併。

### 44.4 做法三：4K 級高 DPI 螢幕不往開場那一級之上試（需要擁有者決定）

「4K 級」＝ §38 的 `floorShare` 會降到 0.51 的螢幕（4K 150 %、4K 200 %）。前後交錯，1 圈，> 33 ms 幀：

| 螢幕 | | 整場 | 第 20–40 秒 | 最後停在 |
| --- | --- | --- | --- | --- |
| 2560×1440@1.5 | 前 | 11、14、14、17 | 10、13、14、15 | 0.91 試用後退回 0.77（4 場都是） |
| | 後 | **0、5、1** | **0、0、0** | 0.77 |
| 1920×1080@2 | 前 | 1、1、0 | 0、0、0 | **1.2、1.2**、1.02 |
| | 後 | 2、2、0 | 0、0、0 | 1.02 |

- @1.5：每場少掉 10–15 幀，畫面停在本來退回後就會停的 0.77。
- @2：改前三場有兩場升到 1.2 而且站住（§40 的 2 圈場次則是 64 秒時退回）。改後一直是 1.02，**畫面會比較軟**，掉幀沒有變少。
- 兩種螢幕升上去的像素數幾乎一樣（0.91 是 3.05 MP，1.2 是 2.99 MP），找不到有原則的規則只擋 @1.5。

這是畫質與順暢的取捨：要不要讓 4K 200 % 少一級清晰度、換 4K 150 % 每場少 10–15 幀，等擁有者決定。程式在 `feat/smooth-trial`（含做法二與單元測試），沒有合併。1080p@1 與 2560×1440@1 都不經過這兩條規則。

## 45. 1080p 道具賽的每種道具與事件；第一次拿到道具那一幀（2026-12-13，`feat/smooth-items`）

### 45.1 量法

`kart-fps.mjs --scene jank` 現在列出每種「第一次」：每種道具第一次被用（任何一台）、第一次打中，這台車聽到的提示（拿到、用了什麼、被霧蒙、打中別人…），撞到別台車、撞牆、完賽。每一個記它自己那一幀與之後一秒內最長的幀、> 33 ms 幾幀。記號只在量測時加（`jankActive`），平常不經過。

1920×1080@1 高畫質、困難 7 台、道具賽，改前 6 場：河濱 2 圈、淡江校園、老街、港邊、紅樹林各 1 圈，加河濱多人房 1 場。

### 45.2 每種事件（6 場合計）

| 事件 | 出現 | 那一幀 | 之後一秒最長 | 之後一秒 > 33 ms |
| --- | --- | --- | --- | --- |
| 道具第一次被用：加速、防護罩、拖曳、交換、冰雹、雷雲、水坑、反射鏡、海霧、跳躍、干擾、假箱（12 種） | 各 1–3 次 | 17 ms | 17 ms | 0 |
| 第一次打中：雷雲、假箱、海霧、冰雹、水坑 | 各 1–3 次 | 17 ms | 17 ms | 0 |
| 打中的效果：反彈、海霧、泡泡破、濺水、星星、靜電 | 各 1–3 次 | 17 ms | 17 ms | 0 |
| 自己被霧蒙、打中別人、用掉道具（提示） | 各 1–2 次 | 17 ms | 17 ms | 0 |
| 撞到別台車／撞牆 | 3／1 次 | 17 ms | 17 ms | 0 |
| 完賽 | 1 次 | 17 ms | 33 ms | 1 |
| **第一次拿到道具** | 6 次 | 17 ms | **33 ms** | 一幀兩個刷新，5 場有 |

- 整場 > 33 ms：1、1、2、0、1 幀，多人房 1 幀。每一場比賽中掉的那一幀幾乎都是「第一次拿到道具」那一下。
- 沒抽到的：逆風（全場效果）、團隊加油（只在團隊賽）、自己被打中打轉、被干擾、自己的防護罩被打破。都是隨機的，這 6 場沒有出現。
- 頒獎與轉場見 §43（最長 67 ms，都在載入畫面後面）。

### 45.3 第一次拿到道具：一幀兩個刷新

那一幀 JS 只有 3–5 ms，GPU 也不忙。拿到道具時道具欄換成新的元素，帶背景模糊（`backdrop-filter`）的面板從上面縮放、淡入落下。只有每場的**第一次**會卡，之後拿到都不會。拿掉落下動畫就沒有；拿掉框的發光沒有用；只給它 `will-change: transform` 也沒有用。

**做法**：道具欄從一開始就是自己的合成層，`will-change: transform, opacity`（`ItemHud.tsx`）。動畫不變。

**外觀**：同一個凍結的畫面，加這條規則前後各截一張道具欄（空的、拿到道具時），兩組 PNG 逐位元相同。

**數字**（河濱 1 圈，前後交錯；「有」＝第一次拿到道具後一秒內有一幀兩個刷新）：

| | 第一次拿到道具那一下 | 整場 > 33 ms |
| --- | --- | --- |
| 前（含 45.2 的 6 場） | 有 7 場、沒有 1 場 | 1、1、2、0、1、1、1、30\*、14\* |
| **後** | **4 場都沒有** | 0、2、0、23\* |

\* 這幾場另外各有 1–2 串 8–16 幀的掉幀，GPU 時間比整場短、畫面上沒有蓋東西，同時擁有者的一個 Chrome 程序在用 GPU（typeperf），前後都有，是機器上的其他工作。

- GO 後新編 program 每場 0。物理沒有動。

（2026-12-22 更正，§50：本節 moments 的「> 33 ms」用的是 `> 33.4`，兩個刷新長（33.3 ms）的幀沒算進去；「最長」不受影響。）

## 46. 1080p 道具賽：§45 沒抽到的事件，強制觸發（2026-12-14，`feat/smooth-items2`，只改量測與文件）

### 46.1 量法

量測用的 build 才有的開關（建置前暫時在 `rules.ts` 抽道具與逆風、干擾的目標處各加一行，建完放回；正式程式沒有）：拿箱子時問 `window.__forceItem(seat)`，自己與電腦車各拿指定的道具；逆風與干擾的目標一定包含自己（`window.__forceTarget`）。`kart-fps.mjs` 新增 `--force-items 自己,電腦車`（`a|b` 隨機其一、`-` 照常抽）、`--teams`、`--difficulty`。§45 的記號多一個 `:on-me`：這個事件打到的是自己。

1920×1080@1 高畫質、困難 7 台、河濱。

### 46.2 結果

| 事件 | 強制方式 | 那一幀 | 之後一秒最長 | 之後一秒 > 33 ms | 整場 > 33 ms |
| --- | --- | --- | --- | --- | --- |
| 被逆風吹到（全場效果） | 電腦車拿逆風，目標含自己 | 17 ms | 17 ms | 0 | 0 |
| 被干擾（靜電＋提示） | 電腦車拿干擾，目標含自己 | 17 ms | 17 ms | 0 | 0、2 |
| 自己被打中打轉（假箱） | 電腦車拿水坑／假箱，2 圈 | 17 ms | 17 ms | 0 | 0 |
| 自己的防護罩被打破 | 自己拿防護罩，電腦車用逆風 | 17 ms | 17 ms | 0 | 2 |
| 團隊加油（團隊賽） | 大家都拿加油 | 17 ms | 17 ms | 0 | 1 |

- 都沒有卡，不改程式。整場那幾幀 > 33 ms（33.4 ms，各一兩幀）不在這些事件的一秒內。
- 逆風與干擾只打「前面的車」（干擾只打最前面、在射程內的那台）；自己的自動駕駛從最後起跑、跑不贏困難電腦車，不強制目標就打不到自己（照常抽 2 圈 1 場、3 台 1 場、簡單電腦車 1 場都沒打到）。

## 47. 多人房的客人那一邊（2026-12-22，`feat/smooth-guest`，只改量測腳本與文件）

`kart-fps.mjs --scene jank --guest --net 100,30`：本機 worker，第二個瀏覽器當房主（640×360、低畫質、不量），開房、加 6 台房間電腦車、等客人準備好就開始；量的頁面是客人（1920×1080@1 高畫質、自動解析度），只有客人的 WebSocket 加上模擬的延遲（來回 100 ms、每則再晚 0–30 ms，照順序）。同一台機器同一個時鐘，所以兩邊畫面上 GO 的時間可以直接相減。河濱 1 圈、道具賽，main `154dc010`。

| 網路 | 比賽中 > 33 ms（> 50 ms） | GO 前後 2 秒 | 客人 GO − 房主 GO | 別人的車畫在多久之前 | 往前推算的幀 | 別人的車跳 > 0.25 m |
| --- | --- | --- | --- | --- | --- | --- |
| 100 ms ± 30 | 2（0） | 1 幀 33 ms | 17 ms | 153 ms（p95 165） | 0.28 % | 每台每分鐘 0.56 次，最多 0.7 m |
| 100 ms ± 30 | 1（0） | 1 幀 33 ms | 0 ms | 149 ms | 0.34 % | 0.37 次，最多 0.5 m |
| 100 ms ± 30 | 1（0） | 1 幀 33 ms | 0 ms | 149 ms | 0.73 % | 0.93 次，最多 0.4 m |
| 200 ms ± 60 | 3（0） | 1 幀 33 ms | 0 ms | 221 ms | 0.33 % | 0.76 次，最多 0.4 m |

- 客人的畫面和房主一樣順，GO 同步（差不到一幀），別人的車幾乎都在兩個收到的位置之間畫（往前推算不到 1 %、沒有停住的），跳動很少也很小。
- 網路變差只讓別人的車畫得更晚（緩衝照設計約 90–106 ms，加上單程延遲），不會更跳。
- 沒有明確可以改的地方，不改程式。GO 後新編 program 每場 0。

## 48. 桌機 1080p 還沒量過的模式（2026-12-22，`feat/smooth-modes`，只改量測腳本與文件）

`kart-fps.mjs --scene modes --mode trial|school|challenge|watch|replay|cup`：每個模式從出現在畫面上開始量（載入畫面不算），用頁面自己的畫格間隔（wall clock）算 > 33、> 50 ms 的幀與最長的一幀。1920×1080@1 高畫質、自動解析度，main `9bd34660`。每個模式量一場，最差的（大獎賽）再多跑幾場確認。

| 模式 | 量的那段 | 秒 | > 33 ms | > 50 ms | 最長 |
| --- | --- | --- | --- | --- | --- |
| 計時賽帶幽靈（先用 8 倍快的時鐘跑一場留下最佳紀錄與幽靈，重新載入再跑） | 整場 | 70 | 0 | 0 | 17 ms |
| 駕訓班 | 第一課 | 12.7 | 0 | 0 | 17 ms |
| 挑戰 | 第一個挑戰 | 24.4 | 0 | 0 | 33 ms |
| 觀戰（房主在另一個瀏覽器開房、6 台房間電腦車；觀眾加入） | 即時觀戰 | 25 | 2 | 0 | 33 ms |
| 轉播模式（觀戰中切換） | 轉播 | 25 | 0 | 0 | 33 ms |
| 重播（電腦車道具賽跑完後） | 重播 | 30 | 4 | 0 | 50 ms |
| 精華 | 到播完 | 24.5 | 3 | 0 | 33 ms |

大獎賽（每場 1 圈、7 台電腦車）：

| 盃 | 場次 | 每場比賽中 > 33 ms | 每場比賽中 > 50 ms | 抵達到頒獎台 | 盃的頒獎台與成績卡 |
| --- | --- | --- | --- | --- | --- |
| 退潮盃（2 場） | 4 次 | 0–3 | 第 1 場 0；第 2 場每次 1 幀 67–83 ms，在抵達終點那一刻 | 0–4 幀 > 33 ms，最長 50–67 ms | 0 幀 > 33 ms |
| 河口盃（4 場） | 2 次 | 0–5 | 第 1 次第 4 場 GO 後 1.3 秒 2 幀（52 ms 的繪製，同時 JS heap 回收 13 MB）；第 2 次 0 | 每場 1 幀 83–100 ms，抵達後約 3.1 秒 | 0 幀 > 33 ms |

- 七個模式都順，沒有一段比道具賽本身（§45、§46）差。
- 大獎賽裡唯一重複出現的是兩個轉場各一幀：抵達終點那一刻（67–83 ms），和抵達後約 3.1 秒（83–100 ms，電腦車跑完、名次表出來的時候）。比賽本身沒有受影響，這次沒有改。
- 河口盃第 4 場 GO 後的 52 ms 只出現一次：單獨跑老街兩場（0 與 5 幀 > 33 ms、最長 33 ms）和再跑一次整盃都沒有再出現，看起來是那一刻剛好碰上 heap 回收。
- （第 4 次退潮盃量測時我同時跑了單元測試，那一場不列入。）

（2026-12-22 更正，§50：本節的「> 33 ms」用的是 `> 33.4`，兩個刷新長（33.3 ms）的幀沒算進去；寫著「最長 33 ms」的幾列已用新門檻重量，見 §50。）

## 49. 程式審查的五項（2026-12-22，`feat/smooth-review`）

每一項先對照程式確認。成立的修，不成立的照實寫原因。1080p@1 高畫質河濱 1 圈道具賽，前後交錯各 4 場，比賽中 > 33 ms：修正前 1／0／0／5、修正後 1／2／2／0（都是單幀 33 ms，> 50 ms 都是 0），是場次起伏，1080p 沒有變差。GO 後新編 program 每場 0，物理沒有改。

1. **成立，已修。掉幀退一級會蓋掉試用失敗留下的較長冷卻**（`resolution.ts`）。
   - 問題：`lost >= LOST_LIMIT` 的退一級把 `cap`／`capped` 設成自己的比例和 120 秒，連續失敗累積的較長冷卻（例如 240 秒）就沒了。120 秒後 `cap` 變回 Infinity，下一次試用一通過，`blockFor` 又重設成 30，跟檔頭「不被較短的冷卻解除」的說法相反。
   - 修法：`cap` 取較低的比例，`capped` 取較長的時間。只用一個 cap 記錄，兩邊都不會比原本更早重試。
   - `blockFor` 本來就只在 `cap === Infinity` 時重設，現在冷卻不會被提早清掉，條件自然成立。
   - 新的單元測試照順序重現：頂級試用連續失敗 3 次 → 往下退 → 回到 0.85 並通過試用 → 在 0.85 掉幀退一級 → 120 秒後。修正前會失敗（`capped` 只剩 120），修正後通過。
   - 掉幀退一級要不要也加倍：這次和之前（§36–§46）的量測裡，沒有看到同一場在同一個比例重複因掉幀退級，沒有數據支持，所以不改。
2. **成立，已修。開場 GPU 量測在畫布變大後沒有重算**（`Scene.ts`、`resolution.ts` 的 `rescaled`）。
   - 修法：記下量測時的畫布面積和時間。面積變動超過 20%（`RESIZED`）時，下一幀把時間乘上面積比重算：`reach` 跟著改；畫布變大時，如果原比例已經放不下，就用新的開場比例重新開始（加上新尺寸的 grace）。畫布變小時只放寬 `reach`，不直接升級，升級照樣要試用。
   - 量測時太小、沒量的畫布，變大到該量的尺寸時就在那一幀量一次。那一刻畫布剛換尺寸，本來就是一個長幀。
   - 新增 `kart-fps.mjs --screens win15 --grow 2560x1440`：1600×900@1.5 的視窗在倒數時放大成全螢幕（2560×1440@1.5，3840×2160 個像素）。

   | | GO 前後 2 秒 > 33 ms | 比賽中 > 33 ms（> 50） | 比例（距 GO 秒數） |
   | --- | --- | --- | --- |
   | 修正前 1 | 41（最長 67 ms） | 23（0） | 0.92 開場 → 1.1 秒退到 0.77；34.5 秒試 0.91 失敗 |
   | 修正前 2 | 30（83 ms） | 26（2） | 0.77；試 0.91、1.07，1.07 失敗 |
   | 修正前 3 | 26（67 ms） | 79（3） | 0.9 開場 → 1.1 秒退到 0.77；試 0.91 失敗 |
   | 修正後 1 | 1（33 ms） | 1（0） | 0.77 開場，整場不動 |
   | 修正後 2 | 0 | 4（0） | 0.77；31 秒升到 0.91 並站穩 |
   | 修正後 3 | 0 | 12（0） | 0.77；試 0.91 失敗 |

   修正前，小視窗量出的開場比例太樂觀，放大後 GO 時一秒退一級。修正後直接用放大後的尺寸開場。
3. **不成立，不改。試用第一秒含重建緩衝的那一幀。**
   - 在最大的畫布（3840×2160）上，升一級後的那一幀約 50 ms（繪製 49 ms），只掉兩個 vsync，那一秒單靠它仍有 58 幀（≥ 57），不會失敗。
   - 失敗的試用（上表 4 次）都是升級後接著一連串 33 ms 的幀，GPU 真的跟不上。
4. **成立，已修（只有外觀）。霧還沒散又中霧，左上角的模糊不會重來**（`RaceView.tsx`）。
   - 修法：`data-fogged` 依次數奇偶交替成 `true`／`again`，兩個值各用一個內容相同的 keyframes，名稱一換動畫就重來。styled-components 依內容命名，所以第二份把 `0` 寫成 `0px`。
   - `fogFrom` 改在 `useLayoutEffect` 設定，跟 CSS 動畫同一次繪製開始。
   - 驗證（真的 build，把屬性照 React 的順序設定）：第二次中霧後 300 ms，修正前動畫時間 1533 ms、模糊 0.04 px（幾乎已經散了）；修正後 300 ms、2.83 px，跟第一次中霧後 300 ms 的 2.81 px 一樣。截圖也一樣。
5. **不成立，不改。`will-change: opacity` 讓寬螢幕上的毛玻璃看不到賽道。**
   - 方法：1080p 拿到道具、掉落動畫結束後暫停，把 3D 畫面藏起來換成黑白棋盤格（細節多的背景），同一刻比四種寫法：原樣、`will-change: auto`、只留 `transform`、拿掉毛玻璃。
   - 結果：原樣、`auto`、只留 `transform` 三張逐位元相同，都是模糊的棋盤格；拿掉毛玻璃那張是清楚的棋盤格，跟前三張不同。所以這個 Chromium 上毛玻璃照樣看得到後面，§45 的寫法不用改。

## 50. 大獎賽轉場的那兩幀（2026-12-22，`feat/smooth-cup-finish`）

§48 大獎賽裡重複出現的兩幀：抵達終點那一刻（67–83 ms），以及抵達後約 3.1 秒名次表出來時（83–100 ms）。

### 拆開

- **新工具**：`kart-fps.mjs --trace-finish 36`。從比賽第 36 秒追蹤到抵達後 6 秒。
  - 頁面每遇到 > 50 ms 的間隔就打一個 `performance.mark('kart-gap')`。
  - `kart-trace.mjs` 的 `takeApart` 依標記拆出那段時間主執行緒的 JS（依函式）、style、layout、paint、GC，以及 GPU 程序主執行緒的忙碌時間。
  - 用沒壓縮的 build 跑，函式名才看得懂。追蹤剛開始時有一幀 150–330 ms，是追蹤器自己啟動的成本，不算。
- **結果**：兩幀其實是同一個轉場，比賽畫面卸下、頒獎台掛上，落在 React 同一次 commit。差別只在第 2 場是盃的最後一場，比賽在玩家抵達時就結束，所以看起來像「抵達那一刻」。

  | | 第 1 場（67 ms） | 第 2 場（83 ms） |
  | --- | --- | --- |
  | 比賽場景的 `dispose`：`forceContextLoss` 裡的 `loseContext` 同步等 GPU | 59 ms | 50 ms |
  | 頒獎台建立場景與調整尺寸 | — | 17 ms |
  | GPU 程序主執行緒在那段時間處理 | 64 ms（`PutChanged` 52 ms、銷毀 command buffer 9 ms） | 83 ms |

  音效、名次表 DOM、style／layout／paint、GC 都在 1 ms 以內。

- **只拿掉 `forceContextLoss` 的實驗**：GPU 仍要花約 40 ms 刪除資源，改成卡在頒獎台建立新 context 的那一步（47 ms），只從 83 降到 67 ms。真正的成本是「一次刪掉整個比賽的 GPU 資源」。

### 修法（`Scene.ts`）

- `dispose()` 時畫布立刻從頁面移走、不再繪製，跟以前一樣在同一刻消失，看不出差別。
- GPU 資源分成約 25 小份，300 ms 後開始（新畫面最初幾幀過去之後），每 40 ms 釋放一份並 `flush`，最後才 `forceContextLoss`，那時 GPU 已經沒有積著的工作。
- 全部大約 1.3 秒放完。同一個頁面短暫會有兩個 context，遠低於瀏覽器的上限。

### 驗證（1080p@1 高畫質，河濱，壓縮的正式 build，量測時機器上沒有跑其他東西）

量了兩輪，都是前後交錯各 3 次。第二輪用的是改好門檻（> 33 ms，見下方「量測腳本的更正」）和改好切段的腳本。表裡是轉場（抵達到頒獎台，或盃的最後一場到名次表）最長的一幀；第二輪括號裡是轉場的 > 33 ms 幀數。

2 場盃（退潮盃）：

| | 第 1 場 | 第 2 場 |
| --- | --- | --- |
| 修正前，第一輪 | 67／83／50 ms | 83／67／117 ms |
| 修正前，第二輪 | 83（3）／83（17）／67（3） | 67（1）／67（1）／67（1） |
| 修正後，第一輪 | 33／33／33 ms | 17／17／17 ms |
| 修正後，第二輪 | 33（1）／33（7）／50（1） | 17（0）／17（0）／17（0） |

（第 1 場的 > 33 ms 有一部分在比賽本身的最後幾秒，修正前後都有 0–10 幀，是場次起伏。）

單場電腦車比賽（`--mode single`，新增），第二輪，比賽加轉場：

| | 轉場最長的一幀 | > 33 ms |
| --- | --- | --- |
| 修正前 | 50／50／50 ms | 3／1／1 |
| 修正後 | 50／17／33 ms | 5／0／2 |

單場比賽的轉場本來就比較輕（只有 50 ms），修正前後分不出差別，沒有變差。

- 連續 3 場（`--scene chain --steps again,menu`）：每場之後 contexts、GPU 記憶體、textures 都回到 0，跟修正前一樣，沒有洩漏。
- 物理沒有改，GO 後新編 program 維持 0。

### 量測腳本的更正（第二次唯讀審查）

- **門檻**：§45 的 moments 與 §48 的 modes 算「> 33 ms」時用的是 `> 33.4`，60 Hz 下兩個刷新長的幀（33.3 ms）沒算進去。其他地方和 `jank.ts` 的 `LONG_MS` 都是 `> 33`。
  - 現在 `kart-fps.mjs` 共用一個 `LONG_MS = 33`；頁面裡的 init script 不能讀 Node 的常數，所以那裡照樣寫 33。
  - 改完第一次重量時，頁面裡誤用了 `LONG_MS`，頁面報錯、計數壞掉，那幾場已丟掉重量。
- **沒照預期發生的**：載入畫面沒消失、轉播按鈕點不到、某段等到時間用完，以前都被吞掉照樣量。現在那一列標 `incomplete` 並在輸出寫出原因。
  - 計時賽那段本來就是量前 70 秒（計時賽跑 3 圈），改成「依設計跑滿時間」，不算失敗。
- **切段**：抵達後改成「頒獎台或名次表先出現就結束」，並在有「提前看結果」按鈕時按下。以前盃的最後一場沒有自己的頒獎台，那段會白等 60 秒；有時頒獎台已經過了也會等滿。

§48 用新門檻重量（main `9997e47c`，各一場）：

| 模式 | §48 原本（> 33.4） | 重量（> 33） |
| --- | --- | --- |
| 計時賽帶幽靈（前 70 秒） | 0／0，最長 17 ms | 0／0，最長 17 ms |
| 駕訓班 | 0／0，17 ms | 0／0，17 ms |
| 挑戰 | 0／0，33 ms | 1／0，33 ms |
| 觀戰 | 2／0，33 ms | 1／0，33 ms |
| 轉播 | 0／0，33 ms | 0／0，17 ms |
| 重播 | 4／0，50 ms | 8／1，50 ms |
| 精華 | 3／0，33 ms | 0／0，17 ms |
| 盃的頒獎台與成績卡 | 0 幀 > 33 ms | 成績卡 0–1 幀 33 ms（6 次），頒獎台 0 |

結論不變：七個模式都順。

## 51. 第二次唯讀審查的第 1、4 項（2026-12-22，`feat/smooth-review2`）

（第 2、3 項是量測腳本的更正，已併在 §50。）

1. **確定，已修：連續失敗的冷卻在低一級試用通過時被清掉**（`resolution.ts`）。
   - 問題：長冷卻到期後，如果低一級（例如 0.85）把試用撐完（升級被別的條件擋住，例如還在掉幀），`cap === Infinity` 會讓 `blockFor` 重設成 30。頂級下次失敗只擋 60 秒，而不是 480 秒。§49 的測試停在低一級剛開始試用，沒測到這一步。
   - 修法：新增 `failedAt`，記下連續失敗的是哪一級。只有在那一級或更高的試用通過，才重設 `blockFor`。
   - 測試：接著 §49 那個順序，讓 0.85 在每秒掉一幀的情況下撐完試用，斷言 `blockFor` 仍是 240、`cap` 已經是 Infinity；頂級再試、再失敗，要擋 `MAX_BLOCK_SECONDS`。修正前會停在 `blockFor` 30；另一個測試確認頂級本身通過時照樣歸零。
2. **確定，已修（減輕）：量測門檻以下的視窗變大時，補量那一下很卡**（`Scene.ts`）。
   - 新增 `--screens small15`（1280×720@1.5，開場不量 GPU）與 `--grow-at 10`（比賽第 10 秒才全螢幕，2560×1440@1.5）。比較：`win15` 開場就量過，變大時只是換算，那一下只有 33 ms。
   - 原本補量時切到頂級比例、在 3840×2160 上畫 4 幀計時，一幀 283–317 ms。
   - 修法：直接切到底層比例，只計時 `RETIME_FRAMES` = 2 幀，再按像素換算成頂級的時間（`asAtTop`），比例只設定一次。

   | 第 10 秒全螢幕，之後 1.5 秒內 > 33 ms 的幀 | 第 1 場 | 第 2 場 | 第 3 場 |
   | --- | --- | --- | --- |
   | 修正前 | 317、50 | 300、33、33 | 283、67 |
   | 修正後 | 233 | 217 | 33、217 |

   - 剩下的 217–233 ms 大多不是計時本身。實驗 build 完全不計時、直接切到底層（不合併），那一刻仍有 67 ms 與 100 ms 兩幀：畫布換成 4K 的重新配置，加上 GPU 消化已經排進去的工作。
   - 要再少，就得完全不計時、從底層靠試用一級級往上爬。強的 GPU 全螢幕後會有幾十秒畫面比較糊，這是畫質取捨，留給擁有者決定，這次沒做。

1080p@1 高畫質河濱 1 圈道具賽，前後交錯各 3 場，比賽中 > 33 ms：修正前 0／1／1、修正後 2／0／0（都是單幀 33 ms，> 50 ms 0），是場次起伏。1080p 的畫布開場不量 GPU、比賽中也不會變大，這兩項都走不到。GO 後新編 program 0，物理沒有改。

## 52. 第三次唯讀審查（#207–#218）的四項（2026-12-22，`feat/smooth-review3`）

1. **確定，已修：小地圖的點分不出隊伍**（`Minimap.tsx`）。
   - 問題：點畫在 canvas 上，`fillStyle` 給的是 `var(--color-teamRed)` 這種 CSS 變數字串，canvas 不認得就沿用上一次的顏色。團隊賽、觀戰與重播的轉播模式，所有點都是同一個色。
   - 修法：新增 `src/kart/ui/canvasColor.ts`。用頁面算出實際色值，存起來重複用；`<html data-theme>`、`data-game-hue` 或系統深淺色改變時清掉重算，並通知小地圖重畫。
   - 截圖確認：河濱團隊賽 5 台電腦車，比賽第 25 秒讀小地圖畫布的像素。修正前點都是 `194,65,12`（橘）。修正後是紅隊 `200,30,58` 與藍隊 `29,95,216`，賽中切到淺色主題也一樣（兩隊在兩個主題的色值本來就相同）。
2. **確定，已修：舊點凍在地圖上**（`Minimap.tsx`）。
   - 修法：`dots` 改變時，刪掉不在清單裡的座位，例如關掉轉播。`others` 每次呼叫時，也刪掉這次沒列到的座位，例如有人離開，或成了被跟拍的那台。
3. **確定（看程式即可成立），已修：名牌圖集不跟著主題與 DPR 重畫**（`art/nameTags.ts`）。
   - 原本的重畫條件只有名字、樣式和隊色。
   - 現在條件裡加上 `lookVersion()`（一個數字）與 `devicePixelRatio`。每幀多的只是字串前面兩個數字，沒有額外的 DOM 讀取。顏色改用同一個快取。
4. **確定，已修：計時框在字型載入前就鎖住寬度**（`RaceOverlay.tsx`）。
   - 驗證方法：第一次進入計時賽，攔住 Google Fonts 的請求 8 秒。
   - 修正前：框鎖在 47.9 px，JetBrains Mono 換上後字寬 52.1 px，字超出框。
   - 修正後：在 `document.fonts.ready` 與 `loadingdone` 時各再鎖一次，字型換上後框是 52.09 px，與字寬相同。

測試：
- `tests/kart/minimapDots.test.tsx`：隊色、換主題重畫、刪點。
- `tests/kart/canvasColor.test.ts`：快取與失效；名牌只在主題或 DPR 改變時重畫。
- `tests/kart/raceClockFonts.test.tsx`。
- 拿掉修正後，這些測試都會失敗。

數字：1080p@1 高畫質河濱 1 圈團隊道具賽，前後交錯各 3 場，比賽中 > 33 ms 的幀，修正前 0／1／0、修正後 0／1／0（都是單幀 33 ms），GO 後新編 program 都是 0。外觀上唯一的改變，就是審查要的那一項：團隊賽小地圖的點分出紅藍兩色。

## 53. 第四次唯讀審查（#182–#201）的兩項（2026-12-22，`feat/smooth-review3`）

1. **確定，已修：分幀建場景失敗或掉 context 時沒有失敗畫面**（`spikeLoop.ts` `startSpikeLoop`）。
   - 建置失敗（`runSteps` reject）：交還它的 context、拿掉畫布，走和 context lost 相同的 `onContextLost` 路徑，也就是原本的失敗畫面。
   - 建置中掉 context：第一片建完、畫布已在容器裡時就掛上 `webglcontextlost` 監聽。掉了就停止建置、釋放已建的部分，再走同一條失敗路徑。
   - `runSpikeLoop` 開始時再查一次 `isContextLost()`，涵蓋最後一片與開跑之間掉的情況。
   - 單元測試 `tests/kart/sceneBuildFailure.test.ts`：建置中丟例外、建置中掉 context，兩項都要呼叫 `onContextLost`。拿掉修正後兩項都失敗。
   - 實機：renderer 的 context 建立後 100 ms 用 `WEBGL_lose_context` 弄掉。
     - 修正前：迴圈照跑（第 8 秒 tick 431），畫面是黑的。
     - 修正後：出現「The browser took the graphics context away…」失敗畫面。
     - 沒有弄掉 context 的對照組，前後都正常開跑。
   - 1080p@1 高畫質河濱 1 圈，前後交錯各 3 場：

     | | 第 1 場 | 第 2 場 | 第 3 場 |
     | --- | --- | --- | --- |
     | 載入到 GO，修正前 | 8.8 s | 8.9 s | 8.9 s |
     | 載入到 GO，修正後 | 8.7 s | 9.1 s | 8.8 s |
     | 比賽中 > 33 ms，修正前 | 0 | 0 | 0 |
     | 比賽中 > 33 ms，修正後 | 0 | 0 | 1（33 ms） |

     GO 後新編 program 都是 0。
2. **可能，已改：WebKit 的 `'interrupted'` 不會被叫醒**（`src/lib/audio.ts`）。
   - 改成只要不是 `running` 或 `closed`，點擊時就 `resume()`。
   - 單元測試 `tests/lib/audio.test.ts`：suspended 與 interrupted 會 resume，running 與 closed 不會。
   - 這台機器沒有 WebKit，沒有實機驗證。

## 54. #236、#237 唯讀審查的四項（2026-12-22，`feat/smooth-review3`）

1. **確定，已修：共用貼圖延後釋放**（`Scene.ts` `dispose()`）。
   - `releaseSharedTextures`（光照表 DFG LUT 與車身細節貼圖，全頁共用，`dispose()` 會通知所有 renderer）原本是 `releaseInParts` 的第一段，在下一個場景已經上傳之後才執行。
   - 現在改在 `dispose()` 裡同步呼叫，其餘照舊分段。
   - 量測：攔下所有貼圖上傳，記下每個 context 上傳光照表（RG16F 16×16）的次數。
     - 再來一場（完賽 → 頒獎台 → 成績 → 再來一場）：修正前後每個 context 都只上傳一次。
     - 大獎賽下一站：同上，修正前後每個 context 都只上傳一次。
   - 在這台機器上沒抓到重新上傳。頒獎台第一次用到光照表，剛好落在釋放之後，是時間上的巧合；改成同步之後就不可能發生。
2. **可能，不改：在下限量到的時間用 (top/floor)² 換算，會高估頂級的成本**（`asAtTop`）。
   - 方向是保守的。
   - 這台機器的數據：`small15` 比賽中放大後落在 0.77；`win15` 開場就在全尺寸量過，也落在 0.77。§44 量過 0.91 撐不住，所以 0.77 本來就是它能撐的級數，沒有因為高估而偏低。
   - 較強的 GPU 可能開得偏低，但試用會一級級往上爬。要修正固定成本得在兩個比例各量一次，補量那一下會更久，這次不改。
3. **可能，已修：`retime` 保留原狀態時，補量那一幀被計入**（`resolution.ts` `rescaled`）。
   - 補量那一幀約 220 ms，低於 `HITCH_SECONDS`（250 ms），原本會算進 fps 和掉幀。
   - 現在保留原狀態時設 `settled: false`，並用極短的 grace 略過下一幀。
   - 單元測試：那一幀不計入 frames、seconds、lost，下一幀起照常計算。
4. **可能，已修：分頁在背景時，分段歸還會被節流**（`releaseParts.ts`）。
   - 開始時 `document.hidden` 就一次做完；做到一半分頁轉到背景（`visibilitychange`），剩下的也一次做完。
   - 單元測試兩項，拿掉修正會失敗。

數字：
- 1080p@1 高畫質河濱單場（`--mode single`），前後交錯各 4 場，完賽到頒獎台這段 > 33 ms 的幀：

  | | 第 1 場 | 第 2 場 | 第 3 場 | 第 4 場 |
  | --- | --- | --- | --- | --- |
  | 修正前 | 1 | 1 | 4 | 1 |
  | 修正後 | 2 | 3（其中一幀 50 ms） | 1 | 4 |

  - 兩邊重疊，修正前也有一場 4 幀。§50 修正後的單場也量到過 50 ms。看成場次起伏。
  - 同步呼叫的只有兩個 `texture.dispose()`，GPU 端的刪除本來就延後。
  - 比賽中兩邊都是 0–1 幀（33 ms）。
- §52 的 1080p@1 數字（團隊賽、一般賽各 3＋3 場）用的是加入這四項之前的 build。這四項只動到卸下、補量與背景歸還，一般比賽中不會走到。

## 55. 長時間連續玩（2026-12-22，`feat/smooth-long`）

> **2026-12-23 更正**：這一節的量法有四個偏差，GPU 時間、記憶體取樣與「比賽中（分）」的數字不準。修正後重跑的數字與更正後的結論見 §57，以 §57 為準。下面保留原文。

**設定**
- 1080p@1、高畫質、自動解析度與自動降載（預設），河濱 3 圈道具賽對電腦車，同一個頁面一場接一場按「再來一場」。
- 新增量測場景 `--scene long`（`--minutes`、`--race-laps`）：
  - 每 10 秒記錄一次解析度級數與 shed 級數，以及這段時間的 GPU 時間。
  - 每 5 分鐘記錄一次 JS heap、DOM 節點、事件監聽數、WebGL 物件與位元組、context 數、program、貼圖、幾何數。
  - 比賽中每一幀都按分鐘計入（> 33 ms、> 50 ms、直方圖算 p99）。
- 同時用 `typeperf` 每 5 秒記錄 CPU 使用率、CPU 效能百分比（> 100% 表示睿頻）與各程序的 GPU 3D 使用率（本機工具，不在 repo 裡）。
- 規定每段不超過 10 分鐘，所以分三段、每段一個新瀏覽器，三段接著跑（中間約 20 秒），合計 26.7 分鐘、12 場、比賽中 24.4 分鐘。
  - 熱度會延續到下一段。頁面內的累積只能看每段約 9 分鐘內的變化。
- 開跑前沒有其他程式在用 GPU：每段開始時，GPU 3D 使用率 > 2% 的程序一個都沒有；跑的時候其他程序合計 < 0.5%。可用記憶體每段開始時 4.8–4.9 GB。

**比賽中，每 5 分鐘**

| 段 | 分鐘 | 比賽中（分） | > 33 ms／分 | > 50 ms | p99 | 解析度 | shed | GPU ms p50／p95 | CPU % | CPU 效能 % | GPU 3D % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0–5 | 4.7 | 2.3 | 1 | 17 | 1 | 0 | 14.1／20.8 | 11.6 | 119 | 64.8 |
| 1 | 5–9 | 3.7 | 1.9 | 2 | 17 | 1 | 0 | 14.5／21.0 | 11.3 | 122 | 62.1 |
| 2 | 0–5 | 4.7 | 3.0 | 4 | 17 | 1 | 0 | 14.5／20.9 | 11.8 | 122 | 64.5 |
| 2 | 5–9 | 3.6 | 1.4 | 1 | 17 | 1 | 0 | 14.7／21.1 | 11.4 | 125 | 64.4 |
| 3 | 0–5 | 4.7 | 3.2 | 3 | 17 | 1 | 0 | 14.4／20.9 | 11.8 | 123 | 64.7 |
| 3 | 5–9 | 3.8 | 1.1 | 2 | 17 | 1 | 0 | 14.8／21.0 | 11.3 | 124 | 64.1 |

**頁面持有的資源（比賽中取樣）**

| 段 | 分鐘 | JS heap MB | DOM 節點 | 監聽 | WebGL MB | context | program | 貼圖 | 幾何 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0.2 | 45.1 | 1492 | 310 | 209.9 | 1 | 49 | 83 | 491 |
| 1 | 5.1 | 65.9 | 550 | 307 | 208.2 | 1 | 49 | 83 | 486 |
| 2 | 0.3 | 62.4 | 1475 | 310 | 207.3 | 1 | 49 | 83 | 488 |
| 2 | 5.1 | 63.5 | 414 | 284 | 210.8 | 1 | 49 | 83 | 511 |
| 3 | 0.3 | 55.6 | 1472 | 303 | 208.6 | 1 | 49 | 83 | 494 |
| 3 | 5.1 | 49.9 | 591 | 309 | 209.2 | 1 | 49 | 83 | 489 |

每段最後一場結束、停在成績畫面時：context 0、WebGL 0 MB（場景已全部歸還），JS heap 23.7／43.5／38.3 MB。

**三件事**
1. **越玩越卡：沒有。**
   - 每段都是前 5 分鐘 > 33 ms 較多（2.3–3.2／分），後面較少（1.1–1.9／分），沒有一段比前一段差。
   - p99 一直是 17 ms，> 50 ms 每 5 分鐘 1–4 幀。
   - 這個場景每 10 秒從頁面讀一次資料，並開著 GPU 計時查詢，所以 > 33 ms 的次數比 §41 的單場量測多，只拿來看趨勢。
2. **記憶體或資源一直增加：沒有。**
   - WebGL 207–211 MB，context 一直是 1，program 49，貼圖 83，幾何 486–511。
   - JS heap 在 45–66 MB 之間隨 GC 上下。DOM 節點隨畫面不同（開場 1470–1490，比賽中 410–590）。
   - 每場卸下後全部歸還。
3. **內顯變熱降頻，解析度或 shed 被拖下去：沒有。**
   - 解析度 26.7 分鐘都是 1.0，shed 都是 0。
   - GPU 3D 使用率穩定在 62–65%。CPU 效能百分比 119–125%，一直在睿頻，沒有往下掉。
   - GPU 時間 p50 每段內從 14.1–14.5 升到 14.5–14.8 ms（約 3%），段與段之間沒有累積，p95 一直是 20.8–21.1 ms。離掉幀還很遠，也沒有觸發降級。

沒有明確可修的地方，這次只加量測場景與這張表。

## 56. 頒獎台自己的那一幀（2026-12-23，`feat/smooth-podium`）

§50 留下的「頒獎台出來後那一幀約 50 ms」。

**拆解**：用 `--trace-finish` 追蹤單場完賽到頒獎台這段。
- 量測腳本改動：
  - 追蹤一直延續到頒獎台出現。
  - 標記門檻從 > 50 ms 降到 > 40 ms。
  - 新增「頒獎台出現前 1 秒到後 1.5 秒」內所有 > 33 ms 的幀，以頒獎台出現的時刻為 0（`aroundPodium`）。
- 那一幀在頒獎台出現後約 0.5–0.6 秒。主執行緒幾乎都在 `getParameter` 裡同步等 GPU（`CommandBufferProxyImpl::WaitForGetOffset` 40–44 ms）。
- 包裝 WebGL 的同步呼叫後抓到是哪一個：`getParameter(MAX_TEXTURE_MAX_ANISOTROPY_EXT)`，來自 three.js 的 `capabilities.getMaxAnisotropy()`。three.js 在第一次幫貼圖設定各向異性過濾時才問這個值，那時頒獎台正在上傳車子與畫第一批畫面，這個同步查詢要等前面排隊的 GPU 工作全部做完（GPU 主執行緒那段 56–58 ms）。
- 建 renderer、編譯、React、layout 都不到幾 ms。

**修法**：`podiumStage.ts` 建好 renderer 後，馬上問一次 `renderer.capabilities.getMaxAnisotropy()`。這時新的 context 什麼都還沒排隊，three.js 會把值存起來。外觀與動畫都不變（同一個值，只是早一點問）。

**試過、沒合併**：在完賽時（或載入時）先建好頒獎台的 canvas 與 context。
- 完賽時建：`getContext` 本身同步等了 39 ms，那 40 ms 只是搬到完賽那一刻。
- 實際上真正卡的不是建 context，而是上面那個查詢。只修查詢、不預建時，頒獎台出現時已經沒有 > 8 ms 的同步呼叫，所以不需要多一個 context。

**數字**：1080p@1 高畫質河濱，單場 4＋4 場前後交錯，大獎賽 2＋2 場（每場 2 站，各 4 次完賽到頒獎台）。

| | 修正前 | 修正後 |
| --- | --- | --- |
| 單場：頒獎台出現前後 > 33 ms 的幀（ms 自出現起，幀長） | [505, 50]、[563, 50]、無、無 | 無、無、無、無 |
| 單場：頒獎台這段 > 33 ms | 1（50）／1（50）／1（33）／1（33） | 0／0／0／1（33） |
| 單場：比賽中 > 33 ms | 0／0／0／3 | 0／3／1／0 |
| 大獎賽：每站頒獎台出現前後 > 33 ms | 4 站都沒有 | 4 站都沒有 |

- 修正前 4 場單場有 2 場出現這一幀，加上先前另一輪 2 場，修正前 6 場有 3 場；修正後 4 場都沒有，trace 也看不到那個查詢。
- 大獎賽這次修正前就沒出現這一幀。會不會遇到，要看查詢那一刻 GPU 還有多少工作在排隊。
- 比賽中是 0–3 個 33 ms 的幀，兩邊重疊，是場次起伏（這次的改動不會走到比賽中）。

**另外看到、沒修**：完賽後約 0.05 秒有一幀 50–67 ms，是成就徽章的音效第一次建立全站共用的 `AudioContext`（`lib/audio.ts` 的 `make()`，25–37 ms）。只有在解鎖徽章、而且這個頁面還沒建過共用音效時才會發生。量測每次都是全新的設定檔，所以每場都會碰到。要避免得提早建立或改用卡丁車自己的音效 context，牽涉音效的生命週期，留待之後決定。

## 57. 長時間連續玩，修正量法後重跑（2026-12-23，`fix/long-scene-numbers`）

第六輪審查指出 §55 的 `--scene long` 有四個偏差，這一節修正後重跑。

**量法修正**（`scripts/kart-fps.mjs`）
1. **GPU 時間只算比賽中**：頁面記錄每幀 GPU 時間時，一併記下那一幀開始時的階段（`__gpuTimes` 第三欄）。原本成績畫面、頒獎台的幀也算進 p50/p95；這些畫面畫得少，會把 p50 拉低。
2. **記憶體取樣**：每次取樣前先強制 GC 兩次，GC 期間的幀不計入（`__holding`）。最後一次也改成在再開一場的比賽第 5 秒取樣；原本是停在成績畫面、上一場的資源還在釋放時取樣。每次取樣的狀態因此都一樣。
3. **比賽中分鐘數**：改用每幀實際間隔的總和，不再用「幀數 ÷ 60」（那樣等於假設每幀都是 16.7 ms）。
4. **同一個起點**：分鐘桶、GPU、解析度與 shed、記憶體取樣都從頁面的 `__longFrom` 起算。原本後面幾項從 `page.goto` 之前起算，前後差了十幾秒。

另外每 5 分鐘的那一列多印每分鐘的 > 33 ms 次數（`over33ByMinute`）。

**重跑**
- 設定同 §55：1080p@1、高畫質、河濱 3 圈道具賽、`base6`（`94d1e82f`，和 §55 同一個 build）。分三段，每段 9.0 分鐘、4 場。
- 第一次重跑時，第 5 分鐘有別的程序把 CPU 衝到 80–98%（typeperf 看到 10 秒，不是量測頁面），那一分鐘多了 30 個 > 33 ms 的幀，解析度也被降到 0.72。這次不算，等機器空下來重跑。
- 下表三段跑的時候，typeperf 沒有任何 5 秒取樣的 CPU > 40%，其他程序的 GPU 合計 < 1%。開跑時可用記憶體 7.4–7.5 GB。
- 第一、二段之間等了 11 分鐘（鎖被別的工作佔用），第二、三段之間 47 秒。所以三段之間的熱度延續比 §55 少。

| 段 | 分鐘 | 比賽中（分） | > 33 ms／分 | 每分鐘 > 33 ms | > 50 ms | p99 | 解析度 | shed | GPU ms p50／p95（只算比賽中） | CPU % | CPU 效能 % | GPU 3D % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0–5 | 4.7 | 3.2 | 5,0,6,1,3 | 4 | 17 | 1 | 0 | 14.6／21.0 | 12.5 | 124 | 65.3 |
| 1 | 5–9 | 3.9 | 1.3 | 0,5,0,0,0 | 1 | 17 | 1 | 0 | 14.6／21.1 | 12.2 | 125 | 63.0 |
| 2 | 0–5 | 4.7 | 3.0 | 1,0,6,2,5 | 2 | 17 | 1 | 0 | 14.6／21.1 | 12.7 | 122 | 65.1 |
| 2 | 5–9 | 3.9 | 1.0 | 0,4,0,0,0 | 1 | 17 | 1 | 0 | 14.7／21.1 | 11.9 | 123 | 62.5 |
| 3 | 0–5 | 4.7 | 2.8 | 0,0,7,0,6 | 1 | 17 | 1 | 0 | 14.4／21.0 | 11.6 | 123 | 64.8 |
| 3 | 5–9 | 3.9 | 1.0 | 0,4,0,0,0 | 2 | 17 | 1 | 0 | 14.7／21.0 | 11.1 | 121 | 63.1 |

**頁面持有的資源（GC 後、每次都在比賽第 5 秒）**

| 段 | 分鐘 | JS heap MB | DOM 節點 | 監聽 | WebGL MB | context | program | 貼圖 | 幾何 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 0.2 | 28.1 | 338 | 216 | 210.1 | 1 | 49 | 83 | 489 |
| 1 | 5.1 | 33.4 | 342 | 215 | 208.2 | 1 | 49 | 83 | 505 |
| 1 | 9.2 | 34.0 | 347 | 214 | 210.7 | 1 | 49 | 83 | 509 |
| 2 | 0.2 | 28.1 | 337 | 217 | 209.7 | 1 | 49 | 83 | 536 |
| 2 | 5.1 | 33.1 | 347 | 359 | 208.9 | 1 | 49 | 83 | 497 |
| 2 | 9.2 | 33.3 | 350 | 361 | 208.3 | 1 | 49 | 83 | 494 |
| 3 | 0.2 | 27.9 | 401 | 221 | 210.7 | 1 | 49 | 83 | 498 |
| 3 | 5.1 | 32.7 | 347 | 359 | 210.6 | 1 | 49 | 83 | 495 |
| 3 | 9.2 | 33.9 | 350 | 361 | 209.1 | 1 | 49 | 83 | 510 |

**§55 哪些要更正**
- **GPU 時間**：§55 寫「每段內 p50 從 14.1–14.5 升到 14.5–14.8 ms（約 3%）」。那主要是成績畫面與頒獎台的幀混在裡面造成的。只算比賽中，每段是 14.4–14.6 → 14.6–14.7 ms（0–2%），p95 一直是 21.0–21.1 ms。沒有看得出的升溫變慢。
- **JS heap**：§55 的 45–66 MB 是沒先 GC 的數字，會隨 GC 時機上下。GC 後是：開場 28 MB，5 分鐘時 33 MB，9 分鐘時 33–34 MB。前 5 分鐘多出的約 5 MB 之後就不再長（5→9 分鐘 +0.2–1.2 MB）。
- §55 寫「每段最後停在成績畫面時 heap 23.7／43.5／38.3 MB」，那是在場景釋放途中、沒 GC 取的，不能拿來比，刪掉這個說法。
- **比賽中分鐘數**：改成實際間隔總和後，0–5 分鐘是 4.7（和 §55 一樣），後段是 3.9（§55 是 3.6–3.8）。§55 用幀數 ÷ 60，把偶爾變長的幀算短了，所以每分鐘 > 33 ms 的次數 §55 略偏高。
- **> 33 ms**：分鐘明細看得出，> 33 ms 幾乎都在每場開跑那一分鐘（第 0、2、4、6 分鐘左右，一場約 2.2 分鐘），不是隨時間增加。p99 一直是 17 ms。
- **監聽數**：第二、三段從 5 分鐘起是 359–361（第一段一直是 214–216），之後就不再增加。看起來是某個畫面留下一組約 144 個監聽，到了上限就不再長，不是持續增加的洩漏。沒有再追是哪一個畫面。

**更正後的結論**（同 §55 的三件事，結論不變，數字換成上表）
1. 越玩越卡：沒有。
2. 記憶體或資源一直增加：沒有。heap 前 5 分鐘 +5 MB 後就持平，WebGL 208–211 MB，context 1，program 49，貼圖 83。
3. 內顯變熱降頻：沒有。解析度 1.0、shed 0，GPU 3D 62–65%，CPU 效能 121–125%。

沒有看到真的變大或變慢的地方，所以沒有要追原因的。這次只修量法，加上這張表。


## 58. 第一個徽章的音效：共用 AudioContext 在比賽建好時就建（2026-12-23，`feat/smooth-chime-early`）

§56 記的「完賽後約 0.05 秒那一幀 50–67 ms」：成就徽章的音效第一次建立全站共用的 AudioContext（`lib/audio.ts` 的 `make()`）。擁有者選擇 A：在安靜的時刻先建好。

**原因與一併修好的錯誤**
- 卡丁車頁面沒有裝全站的手勢監聽（`listenForGestures` 只有陞官圖、房間社交層與成就音效模組會裝），成就音效模組要等第一個徽章跳出才載入（`popups.ts` 的 lazy import）。所以比賽中按再多鍵，共用 context 也還沒有。
- 完賽解鎖徽章時，`playUnlock` 拿不到正在跑的 context，只排程在下一幀建立就 return：完賽後那一幀多了 25–37 ms，而且**第一個徽章的音效沒有響**。擁有者確認這本來就是錯誤（解鎖音效設計上就要響）。

**修法**
- `startKartAudio()`（比賽或自由駕駛場景建好時，`spikeLoop.ts`）在頁面已經被點過（`navigator.userActivation.hasBeenActive`）時，也向共用 context 要一個（`wakeAudio()`：在這一幀畫完之後才建）。這時還在載入畫面或倒數之前。
- 卡丁車的手勢處理（`useKartAudioUnlock` 的 `unlock`）多叫一次新的 `resumeAudio()`：只叫醒已經存在的 context，**不在比賽中的手勢裡建 context**。
- iOS 照 `lib/audio.ts` 的做法：在手勢之外建的 context 是暫停的，下一次觸碰或按鍵時叫醒，叫醒不花時間。
- 頁面完全沒被點過（從連結直接打開比賽）時不先建。這時照舊在第一個徽章時才建，和修正前一樣。
- 卡丁車自己的 context（引擎、音樂、倒數）沒有改。

**量到的**（1080p@1，高畫質，河濱單場對電腦車，全新設定檔，所以每場都會解鎖徽章；修正前＝main `8b9785cc`）
- `kart-fps.mjs --scene modes` 新增記錄：每個 AudioContext 何時建立（距完賽的 ms、比賽的哪個階段）、建立花了多久，以及每個 context 上啟動了幾個音源。
- 前後交錯各跑 5 場。其中修正前 1 場、修正後 2 場，玩家車沒在時限內完賽、直接進頒獎台（沒有 `finished` 階段，走的是另一條路），不列入比較。下表各 3 場。

| | 修正前（3 場） | 修正後（3 場） |
| --- | --- | --- |
| 共用 context 何時建 | 完賽後 97–153 ms（`finished` 階段），花 27–29 ms | 頁面載入時的背景自由駕駛（`free` 階段，比完賽早約 52 秒，在倒數與比賽之前），花 69–74 ms（和卡丁車自己的 context 同時，音效服務還是冷的） |
| 比賽中建 context | 0 | 0 |
| 共用 context 上的音源（全部／完賽到頒獎台後 3 秒） | 9／4（第一個徽章沒響） | 13／8（多出的 4 個就是第一個徽章音效的 2 個音符加 2 個 ping） |
| 卡丁車 context 的音源（全部／完賽後） | 870、962、868／35 | 940、937、947／35 |
| 完賽到頒獎台 > 33 ms 的幀 | 1、1、0 | 0、0、1 |
| 完賽後 1 秒內 > 34 ms 的幀 | 無 | 無 |

**讀法**
- 第一個徽章現在會響。卡丁車本身的音效數量在同一個範圍內（隨每場的事件不同而起伏），完賽後的 35 個一樣。
- 建 context 的時間從完賽那一刻移到頁面載入，不在比賽中。
- 這台桌機上，修正前完賽後那幾幀用幀間隔量都沒有超過 34 ms：§56 的 50–67 ms 是開著追蹤時看到的。在這台機器上看不出幀的差別，在較慢的裝置上建 context 更久，提早建的效果會更明顯。
- 外觀沒有改變。

## 59. 修正線改動判圈後，多人房的客人重量（2026-12-23，`feat/kart-guest-verify`，只量不改）

修正線合了兩個改動：#245（伺服器重啟後接續計圈、被拒收的第一個 frame 不會讓車退賽）和 #248（宣稱過閘門只算越過閘門線的、只到追得上的距離、補上重啟時漏掉的圈）。這一節確認正常玩家沒有被誤判拒收、沒有少算圈、GO 仍然同步。

**做法**
- 照 §47：`kart-fps.mjs --scene jank --guest --net 100,30`，客人 1920×1080@1 高畫質，第二個瀏覽器當房主，6 台房間電腦車，河濱 3 圈道具賽。
- 比較：修正後＝main `94e167fd`，修正前＝#245 之前的 `36667b16`，兩邊前後交錯。
- 新增 `--to-end`：比賽結束後讀房間在頒獎台之後顯示的結果，每台車一行。伺服器漏算或判退的車會顯示「Did not finish (n laps)」，n 是伺服器算的圈數。再拿來和客人自己數的過線次數比。

| | 修正後 第 1 場 | 修正後 第 2 場 | 修正後 第 3 場 | 修正前 第 1 場 | 修正前 第 2 場 | §47（100 ms ± 30） |
| --- | --- | --- | --- | --- | --- | --- |
| 比賽中 > 33 ms（> 50 ms） | 2（0） | 2（1，50 ms） | 3（0） | 5（0） | 7（0） | 1–2（0） |
| 客人 GO − 房主 GO | 17 ms | 0 ms | −17 ms | 0 ms | 17 ms | 0–17 ms |
| 別人的車畫在多久之前 p50 | 143 ms | 152 ms | 148 ms | 147 ms | 147 ms | 149–153 ms |
| 往前推算 | 0.72 % | 0.72 % | 0.82 % | 0.58 % | 0.90 % | 0.28–0.73 % |
| 別人的車跳 > 0.25 m（每台每分鐘、最大） | 1.47、1.2 m | 1.36、0.8 m | 1.27、1.1 m | 0.97、0.6 m | 2.77、1.4 m | 0.37–0.93、0.7 m |
| 房間算的客人圈數／客人自己數的 | （這場還沒有 `--to-end` 的讀法） | 2／2 | 2／2 | （同左） | 2／2 | — |
| GO 後新編 program | 0 | 0 | 0 | 0 | 0 | 0 |

**結果：沒有發現誤判**
- 客人每場房間算的圈數都等於自己數的（2 圈）。客人和房主都沒有被判退賽：「Did not finish」是第一名完賽後 10 秒的收尾計時到了，電腦車也有好幾台一樣。
- GO 差都在一幀以內。
- 別人的車畫在 143–152 ms 之前，和 §47 相同。
- 有一項比 §47 差：「別人的車跳 > 0.25 m」修正前後都比 §47 多（每台每分鐘 1.0–2.8 次，最大 1.4 m）。修正前那一版也一樣，不是 #245、#248 造成的。這是客人畫別人的車，不經過伺服器判圈，這次沒有追。（2026-12-23 更正，§60：不是變差，是場次起伏。§47 那一版重量也有每台每分鐘 0.95–2.6 次、最大 5.2 m。）
- `kart-online` e2e 2/2 通過。

## 60. 別人的車跳動：§47 那一版和現在比（2026-12-23，`fix/guest-jumps`，只改文件）

§59 看到「別人的車跳 > 0.25 m」每台每分鐘 1.0–2.8 次、最大 1.4 m，§47 當時是 0.37–0.93 次、最大 0.7 m。這一節先確認是不是真的變差。

**做法**
- 比較兩個 build：§47 量的 commit（`9bd34660`，#233）和現在的 main（`72f77336`）。兩邊用同一份量測腳本（現在的 `kart-fps.mjs`），前後交錯各 3 場。
- 設定和 §47 一樣：`--scene jank --guest --net 100,30`、1920×1080@1 高畫質、河濱 3 圈道具賽、房主＋6 台房間電腦車。
- 跳動是頁面自己算的（`src/kart/race/remotes.ts` 的 `JUMP_M`、`jank.ts`）。這兩個檔案從 §47 到現在都沒改過，所以兩邊的算法一樣。

| | §47 那一版（`9bd34660`） | 現在的 main |
| --- | --- | --- |
| 跳 > 0.25 m，每台每分鐘 | 1.55、2.60、0.95 | 0.64、1.08、1.10 |
| 　最大 | 0.7、5.2、1.2 m | 0.6、0.7、0.8 m |
| 別人的車畫在多久之前 p50 | 152、137、136 ms | 138、147、153 ms |
| 往前推算 | 0.55、0.61、0.52 % | 0.62、0.93、0.36 % |
| 客人 GO − 房主 GO | 0、0、0 ms | 17、0、17 ms |
| 比賽中 > 33 ms（> 50 ms） | 1、1、1（0） | 1、2、2（0） |

**結論：沒有變差，是場次起伏**
- §47 那一版這次也量到每台每分鐘 0.95–2.6 次，有一場最大 5.2 m；現在的 main 是 0.64–1.10 次、最大 0.8 m。
- 跳動次數主要看那一場發生了什麼：道具（換位、拖行）、撞牆後重置、電腦車在客人視野裡的多寡。§47 的 3 場剛好偏少。§59 的 1.0–2.8 次也在這個範圍內。
- 所以不 bisect、不改程式。§59 那句「比 §47 差」已加上更正。
- 之後要比這一項，每邊至少 3 場，而且只能看範圍，不能拿單場比。


## 61. 別人的車跳動，分類原因；畫面外插到頭時改成滑停（2026-12-23，`feat/guest-jump-causes`）

§60 確認跳動沒有變差。這一節查每一次跳動是怎麼來的。

**量法**：只在量測模式記錄，產品不受影響。
- 每次跳 > 0.25 m 都記下當時的情境（`remotes.ts` 的 `jumpCause`）。依序取第一個符合的：
  - `item:<道具>`：前 1.5 秒到後 0.5 秒內，聽到和這台車有關的道具（使用者、被打中、換位）。`netRace.ts` 在套用道具事件時記錄。
  - `snap`：hold-back 一次跳到位。
  - `rejoin`：外插之後回到兩個 frame 之間。
  - `stale`：外插到頭，停在那裡等。
  - `frames`／`frames-air`：畫的那兩個 frame 本身就對不上，車子自己的路徑斷了（撞牆、落地、被打轉）。
  - `gap`：兩個 frame 之間隔了超過 3 個 frame 的時間。
  - `before-first`：畫的時刻早於保留的最舊 frame。
  - `blend`：正在把誤差平滑掉。
  - `long-frame`：客人自己這一幀比較長。
  - 其他（記下前後兩幀怎麼畫的與 dt）。
- 「剛進入視野」不適用：別人的車不管在不在畫面上都照算。R 重生帶 reset 旗標，本來就不算跳動。亂序的 frame 本來就丟掉了。
- 新增第二個量法「畫出來的路徑自己跳」（`drawnJumps`）：這一步和上一步差多少。原本的量法拿 frame 自己的速度當預測，車子畫得比速度快或慢也會算成跳（路徑其實是連續的）。新的量法才是看的人會覺得「跳了一下」的那種。

**分類結果**（現在的 main 加上量測，`--guest --net 100,30`，1080p，河濱，修正前 6 場：F1–F6）

| 類別 | 畫出來的路徑跳（6 場合計） | 最大 | 讀法 |
| --- | --- | --- | --- |
| 兩個 frame 之間、frame 本身對得上（`other:between>between`） | 91 | 0.49 m | 撞到別台車或擦牆。送出那一方的物理在一個 frame 間隔內轉了方向或減速，畫的是真的動作。改外插或內插救不了，改送出端的物理不在範圍內 |
| `frames`（frame 本身斷開） | 21 | 0.98 m | 同上，撞得更重 |
| `stale`（外插到頭停住） | 6 場中 4 場、每場 2–7 次 | 0.58–1.05 m | **網路或房主卡住造成，可修** |
| 道具 | 每場 0–5 | 捷徑 13.5 m、加速 1.07 m（另一場分類量測裡換位 79 m） | 換位、捷徑是應該瞬移的。§47 那一版的 5.2 m 和 §59 的大跳都屬於這一類 |
| `blend`、`gap`、`snap`、`rejoin` | 6 場合計 1 | 0.38 m | 很少 |

**修法：外插到頭時滑停**（`remotes.ts`）
- 原本：車子沿速度外插最多 0.2 秒（`EXTRAPOLATE_MAX`），接著立刻停住，一幀之內少了約一公尺。
- 現在：過了 0.2 秒後，在 0.15 秒（`COAST_SECONDS`）內等減速到停。
- 這段時間車子仍標記為 stale，碰撞（`bumpers`）和拖行（tow）照舊不看它。物理、判圈、伺服器都沒動，只改了別人的車畫在哪裡。
- 單元測試：frame 停了之後，畫出來的每一步和上一步的差都小於 0.1 m，而且最後確實停下。修正前同一個測試是 0.4 m，會失敗。
- 試過、沒採用：兩個 frame 之間改用 Hermite 曲線（用兩端的速度）。2 場的數字一場較少、一場較多（1.07、2.85 次／分）。「兩個 frame 之間」那類跳動沒有減少，證實它來自送出端真的轉向或減速，不是內插造成的。

**前後**（前後交錯，各 3 場；修正前＝只加量測）

| | 修正前（F4、F5、F6） | 滑停（G1、G2、G3） |
| --- | --- | --- |
| 有沒有外插到頭（standing） | 0.01 %、0 %、有 | 0 %、0.02 %、0 % |
| `stale` 造成的路徑跳 | 4（0.99 m）、0、4（0.98 m） | 0、0、0 |
| 除了道具以外最大的路徑跳 | 0.99、0.98、0.98 m | 0.60、0.44、0.47 m |
| 畫出來的路徑跳，每台每分鐘（全部類別） | 1.94、1.90、2.54 | 2.84、2.31、0.99 |
| 比賽中 > 33 ms（> 50 ms） | 1、1、1（0） | 1、1、2（0） |

- G2 那場有外插到頭（standing 0.02 %），沒有一次 `stale` 跳動。修正前有外插到頭的場次，每場有 4 次將近一公尺的停頓。
- 全部類別的總次數兩邊都在 1–2.8 之間起伏，主要是撞車與擦牆，這次沒改。
- 幀時間不變。量測與滑停都只在別人的車的畫法裡，對電腦車的單機比賽沒有影響。

## 62. 觀戰、重播、比賽中多做的三件事（2026-12-23，`perf/kart-view-redraws`）

審查找到三處確定多做的工作，成本都小。合成一個 PR 一起修。

**1. 轉播模式每 200 ms 整頁重繪**
- 問題：`SpectateView`／`ReplayView` 每 `READOUT_MS` 都 `setReadout(run.readout())`。每次都是新物件，所以就算畫面一樣，整個觀戰或重播畫面也會重繪。
- 修法：
  - 新增 `src/kart/watch/broadcast/sameReadout.ts`。`sameReadout` 只比對轉播層顯示出來的內容；差距照塔上的寫法比，10 秒以下到毫秒、以上到 0.1 秒。`keepSame` 在內容相同時沿用舊物件，React 就不會往下重繪。
  - 下方字幕那行（圈數 · 速度）改由 `HeldLine` 用 `writeHeldText` 寫進一個以 `holdBox` 固定大小的 block。改字只會 layout 這個框。resize 與網頁字型載入後會重新固定大小，跟比賽計時器的做法相同（§29、§52）。
  - 轉播小地圖的 `dots` 用 `useMemo`：觀戰依車手座位字串，重播依 `seats`。
- 實際效果有限：比賽進行中，速度與差距幾乎每次取樣都會變，所以省下的主要是畫面靜止的時候，例如起跑前、全部完賽後、暫停的重播。

**2. 小地圖的 handle 每次 render 重建**
- 問題：`Minimap` 的 `dots = []` 預設值每次 render 都是新陣列。團隊賽的 `RaceView`、觀戰與重播的轉播也每次傳新的 `dots`。`useImperativeHandle` 因此重建 handle，重設 `drawn`、`pose`、`gate`，結果每次都整張重畫，跳過了「沒動就不畫」。
- 修法：
  - 預設值改成模組層常數 `NO_DOTS`。
  - 團隊賽的 `dots` 依「其他車的座位:隊伍」字串做 `useMemo`。沒有直接依 `view.teams`，因為 gauge 和 fills 一直在變，依它的話 memo 還是會一直失效。

**3. 表情泡泡在比賽中每幀讀寫 DOM**
- 問題：
  - `Bubbles` 有泡泡時每幀都重算位置。比賽中的錨點（`RaceView`／`SpectateView` 的 `seatAnchor`）每幀都 `stage.getBoundingClientRect()`。
  - 每幀都寫一次 `dataset.anchored` 與 `style.transform`，值一樣也照寫。
- 修法：
  - 新增 `src/kart/stageRect.ts` 的 `useStageRect`：stage 的 rect 快取起來，ResizeObserver、視窗 resize 或任何捲動時才標成過期，下次要用時再讀。
  - 泡泡的 transform（整數 px）跟上次寫入的相同就不寫；`data-anchored` 只在狀態改變時才寫。
  - 跟隨的位置與外觀不變：寫入的值本來就四捨五入到整數 px，跳過的只是值完全相同的寫入。

**測試**
- `tests/kart/sameReadout.test.tsx`：
  - `sameReadout` 的各欄位比對，包含差距到毫秒；
  - 內容相同的 readout 不會讓下層 render，速度改變時才 render 一次。
- `tests/kart/minimapDots.test.tsx`「keeps its handle while the dots are the same list, or none」：
  - 同一個 `dots` 陣列、或不傳 `dots`，handle 都不重建；
  - 換成新陣列才重建。
  - 修正前，不傳 `dots` 這一段會失敗。

**前後**
- 量法：`node scripts/kart-fps.mjs --scene modes --mode watch --emotes --screens fhd --qualities high`，1920×1080@1，build 後的站（`vite preview`）。
  - 房主（不量）帶 7 台電腦車跑 2 圈，每 2.6 秒送一個表情；被量的 Cara 觀戰。
  - 先看 25 秒，再開轉播看 25 秒，每段 Cara 的頁面收到 20 個泡泡。
- `kart-fps` 這次加了：
  - 每段的主執行緒 script／style／layout 時間（DevTools `Performance.getMetrics`）；
  - `--emotes`，房主的頁面在背景，用 `dispatchEvent` 點擊；
  - 泡泡計數。
- 順序：前、後、前、後、前、後、前、後（4 輪交錯）。幀間隔鎖 vsync。

| 段落 | 量 | 修正前（4 輪） | 修正後（4 輪） |
| --- | --- | --- | --- |
| 觀戰＋表情 | script ms | 5994、5979、5620、6214（中位數 5987） | 6903、5609、6102、5197（中位數 5856） |
| 觀戰＋表情 | > 33 ms 幀 | 33、6、1、20 | 19、5、7、3 |
| 觀戰＋表情 | > 50 ms 幀（最長） | 2、0、0、0（50） | 0、0、0、0（50） |
| 轉播＋表情 | script ms | 5004、5683、5150、5388（中位數 5269） | 5107、5067、5799、4889（中位數 5087） |
| 轉播＋表情 | style ms | 228、276、256、290（中位數 266） | 222、237、255、251（中位數 244） |
| 轉播＋表情 | layout ms | 75、71、70、88 | 70、77、74、71 |
| 轉播＋表情 | > 33 ms 幀 | 1、7、1、6 | 16、9、9、3 |
| 轉播＋表情 | > 50 ms 幀（最長） | 0、0、0、0（33） | 0、1、0、0（67） |

- **看不出差別**。每 25 秒的 script 時間約 5–6 秒，大多是 WebGL 繪圖與比賽本身，每輪起伏約 ±500 ms，比這次省下的量大得多。
- 轉播段的 style 中位數少約 20 ms／25 秒，但也落在起伏範圍內。
- > 33 ms 幀數兩邊都在 1–33 之間亂跳，沒有一邊明顯較多。修正後轉播段有一次 67 ms，修正前沒有，但修正前觀戰段有兩次 50 ms。判斷是雜訊。
- 結論：沒有變差，也量不出變好。這三處是確定多做的工作，省下的量在桌機 1080p 上小到看不出來。
- 團隊賽的 `RaceView`（dots 與泡泡錨點）沒有另外量，它跟觀戰共用同一套修法。

**附註（2026-12-23，`fix/broadcast-line-width`，#266 審查）**
- 問題：`HeldLine` 是 block，`holdBox` 量到的是整個欄寬，不是字寬。名牌框因此會停在長名字的寬度；鏡頭換到短名字的車後，要等速度字長度改變才縮回。
- 修法：改成 `width: fit-content` 的 block（`LineBox`），量到的就是字本身的寬度。
- 驗證：用暫時的頁面在 1920×1080 渲染轉播層，長名（16 個 W）與短名（Bo）來回切換。
  - 名牌寬度修正前一直是 612 → 612 px，修正後 612 → 420 px（420 是最小寬度）。
  - 截圖看過，長名、短名的外觀都正常。

## 63. 滑停之後的平滑上限（2026-12-23，`fix/coast-blend-limit`）

**問題（#265 審查附註）**
- §61 讓外插到頭的車再滑停 `COAST_SECONDS`（0.15 秒）。滑停期間平均速度是一半，所以車會多走約 v × 0.075 m。
- 如果真車在 frame 卡住期間撞停，新 frame 到達時要修正的距離約是 v ×（`EXTRAPOLATE_MAX` 0.2 + 0.075）= 0.275 v。
- 修正距離超過 `BLEND_MAX_M`（8 m）時，`remotes.ts` 會直接把車放到位，不走平滑。這個門檻因此從約 40 m/s（8 / 0.2）降到約 29 m/s（8 / 0.275）。

**修法**
- 平滑上限改成 `BLEND_MAX_M + 上一個 frame 的速度 × COAST_SECONDS`（`blendMax`）。
- 加上的是完整的 0.15 秒，比實際滑停距離多一倍，留出餘量。這樣直接跳到位的門檻約在 64 m/s（8 / 0.125）。
- 沒有卡住時，平滑上限只會變寬，不會變窄。
- 物理、判圈與 golden 都不動。

**測試**：`tests/kart/remotes.test.ts`「eases back a kart at 30／35／40 m/s that stopped while its frames stalled」。
- 情境：frame 到 4 秒為止，接著車原地撞停，那段 frame 卡到 4.6 秒才一起到。
- 修正前：一幀就跳過整段距離（30 m/s 時一步 8.25 m，正好是 0.275 v），測試失敗。
- 修正後：在幾幀內平滑拉回，最後停在撞停的位置。

**更正（2026-12-23，`fix/coast-blend-only-coasted`，#267 審查）**
- 問題：上面的上限在任何外插狀態都放寬到 8 + v × 0.15。高速時捷徑那種約 13.5 m 的瞬移，如果剛好在外插期間到達，原本會直接跳到位；放寬後卻變成花 0.2–0.3 秒平滑滑過牆，而且這段期間還會參與碰撞。
- 修法：只在真的滑停過時才放寬，而且只加實際滑停多走的距離：上一次畫的 frame 速度 × (over − over²/(2·`COAST_SECONDS`))，最多 v × `COAST_SECONDS`/2。沒有滑停時維持 8 m。
- 結果：撞停時直接跳到位的門檻回到約 40 m/s（8 / 0.2）。40 m/s 正好在邊界上：卡住後撞停的修正量是 0.275 v = 11 m，上限是 8 + 3 = 11 m，判斷用的是 `<=`，所以仍然走平滑。
- 測試：
  - 新增「takes a 13.5 m jump at once while carried on without coasting」：60 m/s，外插 0.15 秒、沒有滑停時，一步就跳過去。#267 的版本這項會失敗：被平滑攤開，最大一步只有 3.07 m。
  - 30／35／40 m/s 卡住後撞停的測試仍然走平滑。

## 64. 今晚合併後的整體回歸檢查（2026-12-23，`docs/regression-sweep`，只改文件）

今晚 main 合了 #240–#266（房間、作弊、音效、聊天 context、滑停、#266 觀戰與比賽中少重繪）。在最新的 main `9f684bdf`（#266 合併後）的正式 build 上重跑 §41 的普查和 §48 的模式。機器與參數同 §41：UHD 770、1920×1080@1、高畫質、自動解析度、困難 7 台道具賽、1 圈、`--gpu`。每張 1 場。量測時沒有同時跑測試；修正線拿著鎖時就等。

### 64.1 16 張賽道（`kart-fps.mjs --scene jank --screens fhd --qualities high --laps 1 --track <賽道>`）

| 賽道 | 比賽中 > 33 ms（> 50 ms） | §41 | 開場 > 33 ms | §41 開場 | GO 後新編 program |
| --- | --- | --- | --- | --- | --- |
| 河濱 | 2（0） | 0（0） | 1 | 1 | 0 |
| 港邊 | 2（0） | 4（0） | 10 | 8 | 0 |
| 淡江校園 | 0（0） | 10（0） | 3 | 2 | 0 |
| 老街 | 0（0） | 8（0） | 5 | 1 | 0 |
| 觀音 | 0（0） | 0（0） | 2 | 3 | 0 |
| 紅樹林 | 1（0） | 7（0） | 3 | 3 | 0 |
| 砲台 | 0（0） | 0（0） | 2 | 3 | 0 |
| 淡海（夜） | 1（0） | 0（0） | 4 | 2 | 0 |
| 大屯 | 0（0） | 1（0） | 4 | 2 | 0 |
| 碼頭 | 0（0） | 6（0） | 3 | 4 | 0 |
| 燈籠巷 | 0（0） | 6（0） | 2 | 1 | 0 |
| 工地 | 0（0） | 1（0） | 7 | 1 | 0 |
| 竹圍 | 0（0） | 1（0） | 3 | 3 | 0 |
| 防波堤 | 0（0） | 2（0） | 3 | 2 | 0 |
| 北投 | 0（0） | 0（0） | 3 | 2 | 0 |
| 八里 | 1（0） | 1（0） | 1 | 3 | 0 |

- 每一場都停在 1.0、沒有退級，比賽中 p99 16.8 ms，沒有任何一幀超過 50 ms。
- 比賽中 > 33 ms 合計 7 幀，§41 是 48 幀（§41 之後修了海霧與校園的 program）。
- GO 後新編 program 16 場都是 0。
- 開場（載入到 GO）> 33 ms 每張 1–10 幀，和 §41 的 1–8 幀差不多。工地 7、老街 5 比 §41 多，但每張只有 1 場，開場本來就起伏，不算變差。
- 補 #265（滑停）沒量的：多人房客人（main `88a6ad12`，`--guest --net 100,30`，河濱）GO 後新編 program 0、geometry 0、texture 0；比賽中 > 33 ms 3 幀、> 50 ms 0。

### 64.2 模式（`--scene modes --mode trial|school|challenge|watch|replay|cup`）

| 模式 | 今天 > 33／> 50，最長 | §50 重量（§48 用新門檻） |
| --- | --- | --- |
| 計時賽帶幽靈（前 70 秒） | 0／0，17 ms | 0／0，17 ms |
| 駕訓班 | 0／0，17 ms | 0／0，17 ms |
| 挑戰 | 0／0，17 ms | 1／0，33 ms |
| 觀戰 | 2／0，33 ms | 1／0，33 ms |
| 轉播 | 0／0，17 ms | 0／0，17 ms |
| 重播（2 場） | 8／1，67 ms；7／1，50 ms | 8／1，50 ms |
| 精華（2 場） | 0／0，17 ms；1／0，33 ms | 0／0，17 ms |
| 大獎賽退潮盃，比賽中（2 場） | 0／0，17 ms；0／0，17 ms | §48：0–3 |
| 大獎賽，抵達到頒獎台 | 1／0，33 ms；0 | §50 之前：每場 1 幀 67–100 ms |
| 盃的頒獎台與成績卡 | 頒獎台 0；成績卡 1 幀 33 ms | 成績卡 0–1 幀 33 ms，頒獎台 0 |

- 重播那 1 幀 > 50 ms 是重播開始的那一刻（0.03–0.37 秒），§50 重量時就有，不是今晚的改動造成的。第一場是 67 ms，第二場 50 ms。
- 第二次重播量測的前置比賽（8 倍快的時鐘跑一場電腦車賽）中，玩家的車 170 秒內沒跑完，量測腳本逾時，那場不列入。這是量測用的自動駕駛，以前也發生過。

### 64.3 量完之後又合併的 #267、#268、#270

量測期間又合了 #267（§63，別人的車的平滑上限）和 #268（轉播名牌寬度）。在 main `c731483f` 補量受影響的部分，各 1 場：

| | 結果 |
| --- | --- |
| 觀戰／轉播 | 2／0，33 ms；0／0，17 ms（和 64.2 一樣） |
| 多人房客人（`--guest --net 100,30`，河濱） | GO 後新編 program 0；比賽中 > 33 ms 3 幀、> 50 ms 0 |
| 河濱（電腦車） | 比賽中 0（0）；開場 10 幀 > 33 ms；GO 後新編 program 0 |

之後又合了 #270（§63 更正，平滑上限只加實際滑停的距離）。main `3fb73a6e` 上多人房客人 1 場：GO 後新編 program 0；比賽中 > 33 ms 1 幀、> 50 ms 0；畫出來的路徑跳 1.11 次／台／分，沒有 `stale`。

河濱開場這次 10 幀，64.1 那場是 1 幀；港邊在 64.1 也是 10 幀。開場每場起伏本來就大，比賽中沒有變差。

### 結論

沒有一項變差：> 50 ms 沒有從 0 變多，GO 後新編 program 全部是 0，所以不需要 bisect。

## 65. 單人卡丁車也先暖機音訊服務（2026-12-23，`perf/kart-warm-audio`）

**問題（#271 審查）**
- BOARD-PERF §16 的暖機（`lib/audio.ts` 的 `warmAudio`：先呼叫一次 `enumerateDevices()`，讓音訊服務熱起來，但不建 context）只掛在 `listenForGestures` 上。
- `/kart` 的計時賽、跟電腦比、駕訓、挑戰都沒有房間的社交層，所以從來不會呼叫它。
- 結果第一個場景建立時建的兩個 context 都是冷的：卡丁車自己的（`bus.ts`），和全站共用的（§58，`startKartAudio`）。

**修法**
- `warmAudio` 改成匯出。卡丁車頁面掛上 `useKartAudioUnlock` 時呼叫一次 `warmAudio(true)`。`/kart` 選單、等待室、比賽畫面都有這個 hook，而暖機整頁只做一次。
- 不建 context，聽感與時機都不變。
- `soon`（`true`）表示立刻問，不等閒置：`/kart` 載入後約 1.3 秒就建場景，這段時間頁面一直很忙。第一版用 `requestIdleCallback`（最多等 2 秒），trace 裡第一個 context 仍是冷的（68 ms）。這個呼叫是非同步的，等的是音訊服務，不會卡住頁面。

**前後**（§58 的量法：`kart-fps.mjs --scene modes --mode single`，1080p@1、高畫質，河濱單場對電腦車，前後交錯）
- 兩個 context 都是第一個場景（背景自由駕駛）建立時建的，不是在第一次按鍵時：卡丁車自己的約在載入後 1.3 秒，共用的晚約 40 ms，在那一幀畫完之後。

| | 修正前（5 場） | 修正後（最終版本，3 場） |
| --- | --- | --- |
| 卡丁車自己的 context 建立花的時間 | 73、68、80、74、73 ms | **27、26、26 ms** |
| 共用 context 建立花的時間 | 73、71、76、74、68 ms | 70、87、75 ms（沒有變） |

另外：第一版（等閒置）量了 3 場，卡丁車的 context 是 26、26、27 ms，共用的是 71、70、72 ms。

- 卡丁車自己的 context 從約 70–80 ms 降到約 26 ms。
- 共用的那個在 `kart-fps` 裡沒有變。
  - 用只記錄 trace、不包 AudioContext 的腳本從載入開始錄，最終版本兩個 context 分別是 28／33 ms 與 29／37 ms（2 場）。
  - 推測：`kart-fps` 包了 AudioContext，而且卡丁車的 context 一建好就開始放音樂和環境音。40 ms 後建共用 context 時，同步的 `GetOutputDeviceInfo` 要排在剛開始輸出的音訊裝置後面。**沒有驗證**，這次沒有再改。
- 共用 context 是在場景建立那一幀之後的 `setTimeout` 裡建的（§58），不在比賽中。

## 66. 重播剛開始那一幀 50–67 ms：在載入畫面後面，是量法的問題（2026-12-23，`feat/replay-first-frame`，只改量測腳本與文件）

§50、§64 的重播在「量的那段開始後 0.03–0.37 秒」都有 1 幀 > 50 ms（50–67 ms，有一場 100 ms）。

### 拆開

`kart-fps.mjs --scene modes --mode replay` 新增兩項記錄（只改腳本）：
- 以頁面的牆鐘計時，記下從按「重播」起，載入畫面出現與消失的時刻，以及這段期間每一幀 > 34 ms 的時刻。
- `--trace-replay`：從按鈕錄 trace 到量的那段開始後 2 秒。

結果（main `ed3a6cd1` 的正式 build，1080p 高畫質，河濱）：
- 按鈕後約 30–60 ms，腳本就認定「載入畫面已經消失」。實際上那時載入畫面**還沒出現**：它在按鈕後 329–346 ms 才出現，1221–1256 ms 消失。
- 原本的 `loading()` 只等載入畫面「不在」，所以量的那段（再等 500 ms）其實是從載入畫面還在時就開始，把重播場景的建立算成了重播的頭幾幀。
- 那幾幀全部落在載入畫面出現到消失之間（6 場，按鈕後幾毫秒結束，間隔）：

| 場次 | 載入畫面 | > 34 ms 的幀 |
| --- | --- | --- |
| 1 | 329–1249 | 420（67）、504（50）、554（50）、654（50） |
| 2 | 346–1246 | 437（50）、520（50）、1104（100） |
| 3 | 346–1221 | 419、469、553、653（各 50）、1086（100） |
| 4 | 336–1252 | 408、458、541、641、741（各 50）、1091（100） |
| 5 | 341–1223 | 406（50）、523（83）、639（50）、1089（67） |
| 6 | 342–1256 | 約 1000（100），舊量法下的那場 |

- 從按鈕到載入畫面出現的前 330 ms，以及載入畫面消失之後，6 場都沒有任何一幀 > 34 ms。
- trace 看到的內容：
  - 載入畫面後面每幀約 40 ms 的工作是場景分段建立（`scenery.js`，§20 的一幀一段）。
  - 比賽場景的釋放（`loseContext` 約 39 ms，加上等 GPU 約 55 ms）。
  - 最後約 100 ms 那幀在載入畫面消失前約 150 ms，是預熱。
  - 這些本來就排在載入畫面後面（§18、§20），和比賽的載入一樣，照 §48 的規則不算。

### 改了什麼

- **產品程式沒有改**：那一幀不在玩家看得到的重播畫面裡，外觀和時機都不動。
- 量測腳本的 `loading()` 改成先等載入畫面出現（最多 3 秒），再等它消失。所有用到它的模式（駕訓、挑戰、重播、精華、盃）都一樣。
- 快速比賽（重播前用 8 倍時鐘跑的那場）逾時時，會印出當時的 phase 與比賽秒數，方便之後查自動駕駛卡住的原因。這次 10 場裡有 4 場卡住，都沒列入。

### 數字（同一個 build，改量法後 4 場重播）

| | 改量法前（§50、§64、這次 R1–R4） | 改量法後（4 場） |
| --- | --- | --- |
| 重播 > 33／> 50 ms | 4–10／0–1，最長 50–100 ms | 1／0、0／0、0／0、1／0，最長 17–33 ms |
| 精華（同一場接著量） | 0–1／0 | 0／0、1／0、0／0、0／0 |
| 觀戰／轉播（改量法後 1 場） | 2／0；0／0 | 0／0；0／0 |
| 駕訓（改量法後 1 場） | 0／0，17 ms | 0／0，17 ms |

重播 > 50 ms 從每場約 1 幀變成 0。原因是量的那段改成從載入畫面消失後才開始，不是重播變快。觀戰、精華、駕訓都沒有變差。

## 67. 卡丁車按「開始遊戲」後、載入畫面出現前那個 75–87 ms 的 long task（2026-12-23，`feat/kart-start-task`，只量不改）

BOARD-PERF §18、§19 看到：卡丁車房按「開始遊戲」後約 423–499 ms 有一個 75–87 ms 的 long task，而且在有進度條的載入畫面出現**之前**。玩家看到的是按鈕按下後，畫面停在「Loading…」上頓一下。

**量法**：`npm run perf:loads -- --scenes j-kart --cache warm --trace-start`（`e2e/page-loads.ts`）。
- 從按鈕的 click 錄 trace，到載入畫面出現後 400 ms。
- 列出主執行緒每個超過 40 ms 的 task：裡面的 span，以及只取主執行緒自己 profile 的 JS 取樣。JS 取樣分兩種看：最內層的函式，以及「app 最外層 > 最內層」的函式。
- 要看得懂函式名，用沒壓縮的 build（`vite build --minify false`）。時間另外用正式 build、不錄 trace 量。

### 那個 task 是什麼（錄 trace 2 場：64、95 ms；不錄 trace：60–81 ms）

整個 task 是 React 的一次 commit（`completeRootWhenReady`），也就是換上 `RaceView` 的那一次。`RaceView` 的 effect 在同一個 task 裡呼叫 `engine.startSpikeLoop()`，裡面依序做了：

| 做的事 | ms（2 場） | 在哪裡 |
| --- | --- | --- |
| 建場景的第一段：賽道的貼圖雜點（`grain`）、路面距離與地面高度（`segmentDistance`、`groundAt`、`roadClearance`）等 | 約 35–40（`grain` 16–17、`segmentDistance` 8–13、`groundAt` 4、其他） | `runSteps()` 是 async，第一次 `await` 之前會同步跑完第一段（`BUILD_SLICE_MS` = 40 ms）。`spikeLoop.ts` 直接呼叫它，所以這一段就跑在 commit 裡 |
| 建 renderer（`kartSceneSteps` 第一個 `yield` 之前：`WebGLRenderer`、post、陰影圖） | 約 6 | 照設計要同步做（沒有 WebGL 的瀏覽器在這一刻就要知道，§19） |
| `softwareRenderer()` 試開一個 WebGL context 判斷是不是軟體繪圖，再丟掉 | 3–17 | `webgl.ts`，每次建場景都重問一次 |
| 拆掉等待室的 3D 舞台與車模型（`lobbyStage` 的 `dispose`） | 5–13 | `KartLobby` 卸載 |
| React 自己 | 2–4 | |

不是模組頂層執行，也不是編 shader。模組在 §19 那一段（130–191 ms）就已經載好；shader 預熱排在載入畫面後面。

### 能不能挪：本機實驗 build（沒有提交）

實驗改了兩處：
1. `spikeLoop.ts`：`runSteps()` 改成先等一幀（`nextFrame()`）再開始，第一段不再跑在 commit 裡。
2. `webgl.ts`：`softwareRenderer()` 的結果記住，同一頁只問一次。等待室的舞台建好後，用 `requestIdleCallback` 先問一次。

正式 build、熱快取、不錄 trace，前後交錯各 3 場：

| | 改前 | 實驗 |
| --- | --- | --- |
| 載入畫面出現前的 long task | 81、60、74 ms（在 422–427 ms） | 沒有任何 > 50 ms 的 task |
| 有進度條的載入畫面出現 | 529、505、515 ms | 444、457、445 ms |
| 載入畫面剛出現後的第一個 long task | — | 56、57、58 ms（在 448–461 ms，被載入畫面蓋住；就是原本那第一段） |
| 之後的 long task（建場景、預熱） | 210–227 ms、631–658 ms | 218–223 ms、631–655 ms（不變） |

- 載入畫面提早約 70 ms 出現，按鈕按下後那一頓沒有了。
- 外觀不變：載入畫面、進度條、場景都一樣。
- 建場景整體只晚一幀（約 17 ms），由載入畫面蓋住。

### 交給修正線的修法（產品程式這次沒有改）

1. **`startSpikeLoop`（`spikeLoop.ts`）先等一幀再跑第一段**：例如 `void nextFrame().then(() => runSteps(...))`，或讓 `runSteps` 先 `await nextFrame()` 再切第一段。
   - 第一個 `yield` 之前建 renderer 的部分照舊同步，失敗處理（§19、§53）不變。
   - `startWatchLoop`（`watchLoop.ts`）的 `runSteps` 也一樣直接呼叫，§66 看到的重播載入也適用。
2. **`softwareRenderer()` 記住結果**：GPU 在同一頁裡不會換。另外可以在等待室閒置時先問一次（`webgl.ts` 很小，不用載 three.js）。這樣 commit 裡少 3–17 ms。`supportsWebGL2()` 可以一起記住。
3. **（選擇性）等待室舞台的 `dispose` 延到載入畫面畫出之後**：再少 5–13 ms。代價是等待室的 GPU 資源晚一點才放掉。
4. 和 §19 那批「遊戲畫面預載、不經 lazy」不衝突，可以一起做：那批省的是 Suspense 節流的 300 ms，這裡省的是那一頓。

**順帶看到的**：錄 trace 時，等待室每一幀約 45–50 ms，都花在 `lobbyStage` 的 `drawPlace` 裡的 `drawImage`（把 3D 畫面讀回 2D canvas）。不錄 trace 時只有按鈕後偶爾一個 50–54 ms（約 68–80 ms 處），所以大部分是 trace 本身讓 GPU 讀回變慢。這次沒有再查；如果之後要查等待室的順暢度，可以從這裡開始。

實驗的 diff 在本機 `C:/Users/User/AppData/Local/Temp/desksmooth/kart-start-experiment.diff`，只用來證明可行，不是要合併的寫法。

### 67.1 BOARD-PERF §20（預載）合併後重量

§20 合併以後，開局不再經過「Loading…」與 300 ms 節流，有進度條的載入畫面在 73–230 ms 就出現。上面的表是 §20 之前量的；同一個實驗套到新的 main 上，前後交錯各 3 場，另加 main 單獨 3 場：

| | main（6 場） | 實驗（3 場） |
| --- | --- | --- |
| 載入畫面出現 | 230、124、85、169、73、164 ms | 91、133、88 ms |
| 載入畫面前、結束在它之後的 50 ms 以上 task | 6 場中 3 場有：134 ms 起 80 ms、76 ms 起 77 ms、83 ms 起 60 ms | 3 場都沒有（第 3 場 80 ms 起 55 ms 那個 task，在載入畫面加進 DOM 的同一個 task 裡） |
| 之後的 long task | 215–239 ms、648–688 ms | 214–238 ms、656–694 ms（不變） |

- 那一個 commit task 還在（57–80 ms），只是時間點往前移，6 場裡有一半落在載入畫面畫出之前。
- 實驗 3 場的載入畫面在 88–133 ms，main 是 73–230 ms。場次起伏和差別差不多大，所以「提早多少」這次不下結論。能確定的只有一點：commit 裡那段工作挪掉以後，載入畫面前就沒有那一頓。
- 修法照上面不變。

### 67.2 修法做了（2026-12-23，`feat/kart-start-frame`）

**改了什麼**
- `art/steps.ts` 新增 `runStepsNextFrame()`：先等一幀（`nextFrame()`：rAF 再 `setTimeout 0`，也就是那一幀畫完之後），再交給 `runSteps()`。等的那一幀裡如果已經停了（離開頁面、context 掉了），一段都不跑，回 `null`。
- `spikeLoop.ts` 的 `startSpikeLoop` 改用它。建 renderer 照舊同步；§19、§53 的失敗處理不變：等的那一幀裡 context 掉了，就照原來的路把整個場景建完再放掉，然後顯示失敗畫面。
- `webgl.ts`：`supportsWebGL2()` 和 `softwareRenderer()` 合成同一次探測（一個丟棄用的 context 回答兩題），每頁只問一次。等待室舞台建好後用 `whenIdle` 先問；舞台 `dispose` 時取消還沒跑的那次。
- **`watchLoop.ts` 沒有改**（和 §67 原本的建議不同）。改了以後，重播的載入畫面前後交錯各 4 場都晚約 60 ms 才收：改前 1230–1294 ms，改後 1306–1339 ms，兩組不重疊。§66 已經量過，重播的載入畫面前本來就沒有長 task，改了只多付一幀、什麼也沒換到，所以撤回。撤回後重量：改後 1233–1267 ms（3 場），改前 1213–1294 ms（8 場），一樣。
- 第 3 項（延後拆等待室舞台）沒有做。修完後 commit 裡已經沒有超過 40 ms 的 task，`dispose` 只佔 5–6 ms，量不出差別。

**按「開始遊戲」到載入畫面**（`perf:loads --scenes j-kart --cache warm`，正式 build，前後交錯）

| | 改前 | 改後 |
| --- | --- | --- |
| 載入畫面出現（不錄 trace） | 80、80、169、164、73 ms（另 1 場伺服器起不來，不算） | 75、84、86、87、100 ms |
| 載入畫面前開始的 > 50 ms task（不錄 trace） | 5 場中 2 場有（76 ms 起 77 ms、85 ms 起 60 ms），載入畫面被拖到 164–169 ms | 5 場都沒有 |
| 錄 trace 4 場：React commit 那個 task | 63–70 ms，裡面有 `grain`、`segmentDistance`、建 renderer、探測 context、`dispose` | 沒有超過 40 ms 的 commit task。第一段改在 `runStepsNextFrame` 裡跑（44–51 ms），而且前面已經交出一幀（Commit 在 91–104 ms，第一段在 98–156 ms 才開始） |
| 載入畫面收掉（錄 trace 4 場） | 2545–2575 ms | 2493–2583 ms |

改後的第一個 > 50 ms task（第一段，56–66 ms）在載入畫面加進 DOM 之後 6–17 ms 才開始。trace 顯示兩者之間已經交出一幀，所以它在載入畫面後面。

**比賽、觀戰、重播不變差**（`kart-fps`，1920×1080@1，高畫質，前後交錯）
- 比賽（河濱，`--scene jank`，各 4 場）：
  - GO 後新編 program 全部 0。
  - 比賽中 > 50 ms 全部 0；> 33 ms 改前 1/0/1/0、改後 2/1/2/0。
  - GO 前開場 > 50 ms：改前 0/0/2/0，改後 1/0/0/0。
  - load to GO：改前 9.4/9.0/9.0/9.0 s，改後 9.5/9.5/9.3/9.1 s。這個數字從開新分頁算起，包含 /kart 的載入和選單，起伏比差別大，所以下面另外看 page-loads 的載入畫面收掉時間，那一項沒有變晚。
  - warming：改前 978–999 ms，改後 1012–1037 ms。這個用的是 kart-fps 改過的頁面時鐘，而且在載入畫面後面。
- 觀戰（`--mode watch`，各 3 場；那時的 build 還含 `watchLoop` 的改動）：
  - 直播 > 50 ms：改前 0/1/0，改後 0/0/0。
  - 轉播 > 50 ms：改前 0/0/0，改後 1/0/0。
  - > 33 ms 兩邊都在 2–13 之間跳。
- 重播：見上面撤回 `watchLoop` 的部分。重播中 > 50 ms 全部 0。
- 自動駕駛的快速賽本來就常逾時，逾時的場次沒有算進去，另外補跑。

**測試**
- `tests/kart/webglProbe.test.ts` 共 7 個：
  - 一頁只開一個探測 context；軟體繪圖和沒有 WebGL 2 也都只問一次。
  - 閒置時才問；取消了就不問。
  - `runStepsNextFrame` 在第一幀之前一段都不跑；等的那一幀裡停了就回 `null`。
- `npx vitest run tests/kart`：1987 passed，物理 golden 不變。
## 68. 試驗：自己的車畫在「現在」，不再晚 0–1 步（2026-12-23，`feat/kart-feel-snappy`，只在 `?feel=snappy` 時）

唯讀審查「按鍵到畫面」時找到的第 1 項。物理是固定 1/60 秒一步（`shared/kart/clock.ts`），畫面畫在上一步與這一步之間（`spikeLoop.ts` 的 `poseBetween(previous, current, clock.alpha)`），所以看到的位置比最新的物理狀態晚 (1 − alpha) 步，也就是 0–16.7 ms。
- 60 Hz 下每幀剛好一步，alpha 幾乎固定。第一個有時間的幀跑一步後剩 0，所以時間戳很準的 60.000 Hz 螢幕上，alpha 會長時間停在 0 附近，等於整整晚一步：按鍵當幀就進了物理，但要到下一幀才看得到。
- 59.94 Hz 之類的螢幕，alpha 約每 17 秒繞一圈，平均晚約 8 ms。120／144 Hz 也一樣，因為物理仍是每 16.7 ms 一步。
- §27.1 的「按鍵到畫完」量的是讀到按鍵的那一幀畫完的時間，不含這段內插的延遲。

擁有者同意先做試驗版：預設完全不變，只在網址參數開啟時改。

### 做法

`src/kart/snappyPose.ts` 的 `drawnPose(from, to, alpha, snappy)`：
- **關（預設）**：直接回傳 `poseBetween(from, to, alpha)`，逐位元相同（單元測試比 `toStrictEqual`）。
- **開**：從最新一步 `to` 依它自己的速度往前推 alpha 步的時間（`x + vx·alpha·STEP_SECONDS`，`z` 同理），也就是車「現在」的位置。
  - 朝向照最後一步的轉動率往前推 alpha 步。
  - 高度只在兩步都著地時照最後一步的坡度往前推。在空中或剛落地時用最新一步的高度，以免落地前那一幀把車畫進路面。
  - alpha 限制在 0–1，所以最多往前推一步（16.7 ms）。

為什麼選外插、不選「累加器初始值設在 0.8 步」：
- 累加器的做法只對時間戳很準的 60.000 Hz 有用。59.94 Hz 與高刷新率螢幕上 alpha 本來就會繞，平均還是晚半步。
- 它也會把每一步發生的牆上時間提早約 13 ms，等於改變多人房送 frame 的時間點。
- 外插在任何刷新率下都固定省下那 0–1 步，物理與網路完全不碰。
- 用速度（不是兩步的差）往前推：撞牆那一步之後的速度已經是反彈後的，不會持續往牆裡推。只有撞上前的那一幀可能多畫進牆裡一點（最多速度 × 一步，約 0.5 m），這一點請擁有者試玩時看。
- 換步時位置是連續的：差異只有一步內的速度變化 × 一步，正常加速時是毫米級。

不變的部分：
- 物理、判圈、道具判定、送給房間的資料、鏡頭自己的彈簧（鏡頭跟的是 `current` 的朝向與速度，位置跟車）、別人的車都照舊。
- 物理 golden（`flatGolden`、`branchGolden`）照樣通過。

### 怎麼開

- 網址加 `?feel=snappy`，例如 `/kart?feel=snappy` 或 `/r/<房號>?feel=snappy`。
- `src/lib/feelTrial.ts` 把它存進 sessionStorage（`tku-arcade.kart.feel`），之後換頁、網址上沒有參數也照樣有效；同一個分頁之後的單人、房間比賽都有效。存的時機有兩個：
  - 每場比賽開始時讀網址一次。`/kart` 的選單、駕訓班、挑戰改網址時都保留其他參數。
  - 房間的 chunk（`RoomPage.tsx`）一進來，只要網址帶 `feel=`，就動態載入 `feelTrial.ts` 存起來。大廳閒置時也會先抓房間的 chunk，所以 `/?feel=snappy` 再進房間也有效。
- 不放在 `main.tsx`，也不靜態 import：大廳首屏的 budget 只剩 10 bytes。放進 `main.tsx` 會變成 103.1／103 kB；多兩個靜態 import 會多出一個共用 chunk，index 裡的相依清單就多 18 bytes。
- `?feel=off`（或任何別的值）關掉。關掉分頁就沒了。
- 開著時 `window.__kartSpike.feel === 'snappy'`。`kart-fps.mjs --feel snappy` 用同一個 key 開啟，並在 `--scene jank` 的結果印出 `feel: snappy`。

### 開與關的幀時間（1920×1080@1 高畫質，UHD 770，河濱對 7 台電腦車 2 圈道具賽，`kart-fps.mjs --scene jank --screens fhd --qualities high --laps 2 [--feel snappy]`，build 後的站，開關交錯）

| | 關（4 場） | 開（4 場） |
| --- | --- | --- |
| 比賽中 p50 / p95 / p99 | 16.7 / 16.7–16.8 / 16.8 ms | 16.7 / 16.7–16.8 / 16.8 ms |
| 比賽中 > 33 ms 的幀（每場） | 3、1、1、0 | 1、12、1、1 |
| 比賽中 > 50 ms 的幀 | 0 | 0 |
| 幀裡的 JS（ms／秒） | 198、231、194、212 | 197、228、200、207 |
| 按鍵到讀進物理 p50（§27.1） | 8.5、10.3、7.0、10.0 ms | 7.7、9.3、8.3、8.2 ms |
| 空等一幀以上 | 0 | 0 |

- 幀時間沒有差別。開的那場 12 幀集中在 10–30 秒，同一場第 20.4 秒抽到加速道具（那一秒 4 幀 > 33 ms）。其他 3 場開的都是 1 幀，關的那 4 場沒有抽到加速道具。`drawnPose` 每幀只多幾次乘加。
- 「按鍵到讀進物理」與「到畫完」本來就不含內插的延遲，兩邊一樣是預期的。這個試驗省下的 0–16.7 ms 在畫出來的位置上，要靠人眼感覺，所以交給擁有者試玩（`NEXT.md` §2.1）。
- 只量了 `/kart` 對電腦車。房間比賽走同一個 `spikeLoop`，開關的方式相同，沒有另外量幀時間。

### 給擁有者試的

開與關各跑幾圈，最好同一條賽道：
- 轉向、起步、噴射時，車在畫面上的反應是否更跟手。
- 撞牆、落地、被撞或被打中打轉時，車身有沒有抖動或閃一下。

好的話，之後再決定要不要變成預設。手感是擁有者簽核的，物理沒有變。

## 69. 卡丁車輸入：暫停中按住的鍵恢復後立刻生效；手把快速點按不再漏掉（2026-12-23，`fix/kart-held-keys`）

手感與物理都不變（物理 golden 逐位元不變）。只改「哪些按鍵與按鈕會被讀到」。

### 1. 暫停中或選單開著時按下的鍵（確定的問題）

**原因**
- `onKeyDown` 在暫停時，以及 `!enabled` 時（不能暫停的比賽打開選單，`RaceView.tsx` 的 `onOpenChange`），都在 `held.add` 之前就 return。
- `!enabled` 的每一幀還會 `held.clear()`。
- 所以恢復後還按著的鍵，要等作業系統連發才生效，Windows 約 500 ms。兩個鍵一起按著時，連發只送最後按的那個，另一個要放開重按。

**修法**（`src/kart/keyHold.ts` 的 `keyDownRole`）
- 一個按鍵分成三種：
  - `drive`：照舊，加進按住、記點按、擋掉頁面預設。
  - `hold`：暫停中或 `!enabled`。只加進按住，不驅動、不記點按、不擋頁面預設，選單照常收得到。
  - `ignore`：輸入欄位的鍵、Alt／Meta／Ctrl 組合鍵、不是駕駛用的鍵。
- `!enabled` 的幀不再清空按住的鍵，只清點按旗標與觸控。
- `keyup` 照舊一律移除，`blur` 照舊全部清空。

### 2. 手把快速點按（可能的問題）

**原因**
- 手把只在要畫的那一幀取樣，pacer 跳過的那一格不讀。
- 而且沒有點按旗標：兩個畫出的幀之間按下又放開（pacer 鎖 30、頁面慢），就看不到。

**修法**（`keyHold.ts` 的 `padTaps`）
- 每個 rAF 都讀一次手把，含 pacer 跳過的那一格；暖機中不讀。
- 噴射、道具、油門、重來的按鈕從放開變成按下時，設 `boostTapped`／`itemTapped`／`throttleTapped`／`resetTapped`，和鍵盤一樣。
- 第一次讀到時不算點按，沒接手把就重來。
- 暫停中或 `!enabled` 只更新狀態，不記點按。

### 量測（`kart-fps`，河濱，1920×1080@1，高畫質，前後交錯各 3 場）

| | 改前 | 改後 |
| --- | --- | --- |
| GO 後新編 program | 0／0／0 | 0／0／0 |
| 比賽中 > 33 ms | 1／0／0 | 0／1／3 |
| 比賽中 > 50 ms | 0／0／0 | 0／0／0 |
| GO 前開場 > 50 ms | 0／0／0 | 0／0／0 |
| load to GO | 9.1／8.9／9.3 s | 9.0／9.1／9.2 s |

改後 > 33 ms 那 3 幀，最長剛好 50 ms，落在場次起伏內。每個 rAF 多讀一次手把，在 1080p@1 量不出成本。

### 測試（`tests/kart/keyHold.test.ts`，8 個）
- 暫停中與 `!enabled` 是 `hold`；輸入欄位、組合鍵、非駕駛鍵是 `ignore`。
- 暫停中按住油門與左轉，恢復後下一個物理步（`readInput` → `stepRun`）就有油門與轉向，速度比沒按時快。
- 手把：第一次讀不算點按；按下記一次點按，按住不重複；四個點按動作各自對應按鈕。
- 在 pacer 跳過的那一格按下、畫出的那一幀已經放開，下一步仍有噴射。
- `npx vitest run tests/kart`：2004 passed，物理 golden 不變。kart-spike 逐行 41 passed，kart-race、kart-online 都通過。

## 70. WebGL 的探測只記住「有 WebGL 2、而且是硬體」（2026-12-23，`fix/lobby-dialog-webgl-probe`）

§67.2（#283）把 `supportsWebGL2()`／`softwareRenderer()` 改成整頁只問一次。審查看到的邊角：GPU 重置後，瀏覽器可能封鎖這個網站的 WebGL，或改用處理器畫，之後又恢復。記住的答案不會知道這些變化：
- 記住「是硬體」，在軟體繪圖下會照硬體的設定開 post 與環境貼圖。
- 記住「沒有 WebGL」，之後每個卡丁車畫面都說沒有 WebGL，直到重新整理。

**改了什麼**（`src/kart/webgl.ts`）：只記住「有 WebGL 2、而且是硬體」這種正面的結果，其他結果下次再問。
- 一般的電腦與手機都是硬體，§67 省下的那 3–17 ms 照舊。
- 沒有 WebGL 2 或用處理器畫的機器，每建一次場景會多問一次，和 §67 之前一樣。
- 選這個做法，而不是在比賽遇到 `webglcontextlost` 時清掉：不用在每個用 WebGL 的地方加監聽。

單元測試（`tests/kart/webglProbe.test.ts`）：
- 用處理器畫、沒有 WebGL 2 時，下一次會再問。
- 依序「被封鎖 → 處理器 → 硬體」時，三次都問到，最後記住硬體。

## 71. 今天合併後的整體回歸檢查，卡丁車（2026-12-23，`docs/regression-sweep-2`，只改文件）

今天 main 合了 #271–#288。照 §64 的做法重量一次：
- 機器：UHD 770，1920×1080@1，高畫質，自動解析度。
- 比賽：困難 7 台道具賽，1 圈，`--gpu`，每張 1 場。
- 量測時沒有同時跑測試，別條線拿著鎖時就等。

**用的 main**
- 16 張賽道與前五種模式：main `5d7c0b92`（#286 之後）。
- 重播、大獎賽、snappy：main `ba072f5a`（#287、#288 之後）。
- #289（聊天）、#290（卡丁車房的寬度）都在量完之後才合併，沒有包含。

**中斷**
- 第一段量到一半，可用記憶體掉到約 900 MB，照規則停下。
- 期間系統時間從 17:42 跳到 19:57，機器可能睡眠過。跨過那段的數字一律不採用；那段沒有量完的場次，後來在 `ba072f5a` 上重跑。

### 71.1 16 張賽道（`kart-fps.mjs --scene jank --screens fhd --qualities high --laps 1 --track <賽道>`）

| 賽道 | 比賽中 > 33 ms（> 50 ms） | §64 | 開場 > 33 ms | §64 開場 | GO 後新編 program |
| --- | --- | --- | --- | --- | --- |
| 河濱 | 1（0） | 2（0） | 4 | 1 | 0 |
| 港邊 | 1（0） | 2（0） | 2 | 10 | 0 |
| 淡江校園 | 1（0） | 0（0） | 7 | 3 | 0 |
| 老街 | 1（0） | 0（0） | 4 | 5 | 0 |
| 觀音 | 1（0） | 0（0） | 4 | 2 | 0 |
| 紅樹林 | 0（0） | 1（0） | 3 | 3 | 0 |
| 砲台 | 1（0） | 0（0） | 4 | 2 | 0 |
| 淡海（夜） | 1（0） | 1（0） | 4 | 4 | 0 |
| 大屯 | 0（0） | 0（0） | 4 | 4 | 0 |
| 碼頭 | 5（0） | 0（0） | 4 | 3 | 0 |
| 燈籠巷 | 1（0） | 0（0） | 4 | 2 | 0 |
| 工地 | 0（0） | 0（0） | 4 | 7 | 0 |
| 竹圍 | 1（0） | 0（0） | 3 | 3 | 0 |
| 防波堤 | 0（0） | 0（0） | 2 | 3 | 0 |
| 北投 | 0（0） | 0（0） | 6 | 3 | 0 |
| 八里 | 1（0） | 1（0） | 4 | 1 | 0 |

- 比賽中沒有任何一幀超過 50 ms，p99 都是 16.8 ms。
- GO 後新編 program 16 場都是 0。
- 比賽中 > 33 ms 合計 15 幀，§64 是 7 幀，多出的大多是碼頭那場的 5 幀。每張只有 1 場，都是 33 ms 的單幀，不算變差。
- **開場的 66.7 ms 不是今天的改動造成的**
  - 淡江 2 場和防波堤 1 場，開場（載入畫面剛收、開場繞場的第一幀）各有一幀 66.7 ms。§64 的開場最長是 50.1 ms。
  - 原因都是 `intro@0.0s none seen (gpu, compositor)`，也就是第一幀在 GPU／合成器上的成本。
  - 在淡江把 §64 最後一版的 main（`m270`，`3fb73a6e`）和 `5d7c0b92` 交錯各跑 3 場：舊版開場最長 66.6、50.1、66.7 ms，新版 50、33.4、50 ms。舊版本來就會有，所以不是退化，不需要 bisect。

### 71.2 模式（`--scene modes --mode …`）

| 模式 | 今天 > 33／> 50，最長 | §64 |
| --- | --- | --- |
| 計時賽帶幽靈（前 70 秒） | 1／0，33 ms | 0／0，17 ms |
| 駕訓班 | 0／0，17 ms | 0／0，17 ms |
| 挑戰 | 1／0，33 ms | 0／0，17 ms |
| 觀戰 | 0／0，17 ms | 2／0，33 ms |
| 轉播 | 1／0，33 ms | 0／0，17 ms |
| 重播（2 場） | 1／0，33 ms；7／0，33 ms | 8／1，67 ms；7／1，50 ms |
| 精華（2 場） | 2／0，33 ms；1／0，33 ms | 0／0；1／0 |
| 大獎賽，兩場比賽（2 次） | 2、4／0；3、1／0 | 0／0；0／0 |
| 大獎賽，抵達到頒獎台、每場頒獎台 | 0–2／0，最長 33 ms | 1／0，33 ms；0 |
| 盃的頒獎台與成績卡 | 頒獎台 1 幀 50 ms、0；成績卡 0、1 幀 33 ms | 頒獎台 0；成績卡 1 幀 33 ms |

- 重播開始那一刻的 > 50 ms（§64 兩場都有）這次沒有出現，載入畫面在 1265–1296 ms 收掉。
- 盃的頒獎台那一幀剛好 50 ms，不算 > 50。

### 71.3 試驗 `--feel snappy`（河濱，2 場，`ba072f5a`）

| | 比賽中 > 33（> 50） | 開場 > 33（> 50） | GO 後新編 program |
| --- | --- | --- | --- |
| 第 1 場 | 0（0） | 2（0） | 0 |
| 第 2 場 | 1（0） | 2（1 幀 50.1 ms） | 0 |

和一般模式的河濱（比賽中 1（0），開場 4）同一個範圍。試驗模式沒有退化。

### 結論

沒有一項變差：
- 比賽中 > 50 ms 沒有從 0 變多。
- GO 後新編 program 全部是 0。
- 開場那幾幀 66.7 ms，舊版也一樣會有。

所以不需要 bisect。

## 72. 多人房連續 rematch 的長時間測試（2026-12-23／12-28，`feat/room-long`）

§55／§57 的長時間測試是單機對電腦。這次量房間：一個房主、一個客人、六台電腦車，同一間房連續按「再來一局」。

### 72.1 量法（`scripts/kart-fps.mjs --scene room-long`）

- 兩個頁面都在同一個 Playwright Chromium，真 GPU 旗標（ANGLE D3D11）、headless。
  - 客人：1080p@1、高畫質。房主：640×360、低畫質（同 §47，當作另一台機器）。
  - 兩個頁面在同一張 UHD 770 上一起畫，所以 > 33 ms 的幀比單機量測多很多，只拿來看趨勢。
- 河濱，3 圈道具賽；房主按 Rematch，客人不用再按準備。跑滿 `--minutes 20` 而且至少 `--races 8` 場才停。
- **網路**：前 4 場正常，第 5 場起客人變成「來回 100 ms＋2 % 丟包」。
  - CDP `Network.emulateNetworkConditions` 的延遲對 WebSocket 無效。加上 100 ms 後，ping 還是 20–61 ms，所以改由頁面自己包住 WebSocket 加延遲（同 `--net`，但可以中途切換）。
  - WebSocket 走 TCP，不會真的掉訊息，所以「丟包」做成：每則訊息（兩個方向各自）有 2 % 的機率晚 200–300 ms 才到（TCP 重送），而且排在它後面的訊息也要一起等。CDP 的 `packetLoss` 只對 WebRTC 有效；用 `routeWebSocket` 直接丟掉訊息則和真實情況不符，所以都沒有用。
  - 切換後量到的 ping 是 140–422 ms（平常 140–166 ms，碰到重送的會更久）。
- **每場記錄**（兩邊都記）：
  - 比賽中 > 33 ms 與 > 50 ms 的幀。
  - 別人的車跳動次數，用 §61 的分類器：jumps 和畫出來的路徑跳動 drawn，附原因。
  - 收到的 socket 訊息數。
  - 從按 Rematch 到兩邊畫面出現 GO 的時間（包含倒數）。
- **約每 5 分鐘**，比賽開始第 5 秒取樣一次兩邊的資料：
  - JS heap：先 `HeapProfiler.collectGarbage` 兩次，GC 期間的幀不計入。
  - DOM 節點數、事件監聽數。
  - WebGL 物件估計的顯示卡記憶體、context 數、program、貼圖、幾何數。
  - 本機 Worker 程序（`workerd`，房間的 Durable Object 在裡面）的記憶體。
- `--diag` 改成每場都取樣，並列出 window 與 document 上依事件分類的監聽數。`--snap 2,4,8` 在那幾場另外存客人的 heap snapshot。

```bash
npm run build && npm run preview -- --port 6101
node scripts/kart-fps.mjs --base http://localhost:6101 --scene room-long --screens fhd --qualities high --minutes 20 --races 8 --lossy-from 5 --race-laps 3
```

規定每段 10 分鐘內，但這項要量的是「同一間房越玩越久」，所以主測試是一段連續 20.7 分鐘（之前的單機測試是分三段、每段開新的瀏覽器）。後面的診斷與前後比較都在 10 分鐘內。

### 72.2 主測試：20.7 分鐘、9 場

main `3c677702`，2026-12-23 22:21 開跑，開跑時可用記憶體 3980 MB。中斷之前就已跑完，這段時間裡系統時間沒有跳。

| 場 | 網路 | Rematch→GO 秒（客／主） | 比賽中（分） | 客 > 33／> 50 | 主 > 33／> 50 | 客：jumps／drawn | drawn 前三名原因 | 客收到訊息 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 正常 | 7.7／7.7（開始遊戲） | 2.10 | 87／16 | 120／24 | 67／85 | long-frame 33、blend 8、between 7 | 4062 |
| 2 | 正常 | 6.5／6.5 | 2.15 | 105／15 | 247／33 | 144／67 | long-frame 25、blend 7、between 7 | 4884 |
| 3 | 正常 | 6.6／6.6 | 2.26 | 95／19 | 112／24 | 57／99 | long-frame 55、between 14、item:hail 8 | 5047 |
| 4 | 正常 | 6.5／6.5 | 2.02 | 75／17 | 154／18 | 51／54 | blend 13、long-frame 10、between 6 | 3936 |
| 5 | 100 ms＋2 % | 6.4／6.4 | 2.15 | 76／20 | 143／26 | 632／416 | blend 225、long-frame 40、stale 32 | 4565 |
| 6 | 100 ms＋2 % | 6.4／6.4 | 2.09 | 89／18 | 195／27 | 350／274 | blend 156、gap 41、long-frame 31 | 4169 |
| 7 | 100 ms＋2 % | 7.6／7.6 | 2.13 | 84／13 | 219／22 | 435／398 | blend 189、long-frame 72、gap 30 | 3881 |
| 8 | 100 ms＋2 % | 7.5／7.5 | 2.11 | 47／21 | 69／26 | 1240／754 | blend 380、stale 154、long-frame 52 | 4951 |
| 9 | 100 ms＋2 % | 6.5／6.5 | 2.17 | 75／17 | 242／20 | 495／312 | blend 182、gap 33、long-frame 14 | 4113 |

- 重送：每場約 125–145 則訊息（兩個方向合計）晚到 200–300 ms。
- 最後再按一次 Rematch，6.4 秒到 GO。

**資源（比賽開始第 5 秒，先 GC）**

| 分鐘 | 客 heap MB | 客 DOM | 客監聽 | 客 WebGL MB | 主 heap MB | 主 DOM | 主監聽 | 主 WebGL MB | workerd MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.4（第 1 場） | 27.3 | 567 | 270 | 144.6 | 25.3 | 509 | 301 | 28.8 | 204.5 |
| 7.3（第 4 場） | 34.2 | 627 | 443 | 144.6 | 32.0 | 749 | 499 | 28.8 | 244.5 |
| 11.7（第 6 場） | 35.1 | 563 | 417 | 172.3 | 32.6 | 530 | 418 | 28.8 | 236.0 |
| 16.2（第 8 場） | 35.8 | 533 | 465 | 144.6 | 33.4 | 541 | 445 | 28.8 | 223.1 |
| 20.7（第 10 場） | 37.4 | 646 | 498 | 144.6 | 34.2 | 532 | 470 | 28.8 | 232.3 |

兩邊一直都是 1 個 context、program 49／37、貼圖 83／54，幾何也都固定（客 498、主 411）。

**看判準**
1. **越玩越卡：沒有。**
   - 客人每場 > 33 ms 是 47–105 幀，> 50 ms 是 13–21 幀，沒有往上走；房主也一樣。
   - 數字本身高，是因為兩個頁面一起擠同一張內顯。
2. **Rematch 越來越慢：沒有。** 每次 6.4–7.7 秒，其中約 3 秒是倒數。兩邊看到 GO 的時間差不到 15 ms。
3. **顯示卡記憶體、DOM、監聽：沒有累積。**
   - 客人的 WebGL 是 144.6 MB，有一次 172.3 MB（那一場的道具效果）。
   - DOM 隨畫面上下。
   - 監聽數從第 1 場的 270 升到第 2 場以後的 410–500，之後就不再升（見 72.3）。
4. **伺服器：沒有累積。** workerd 程序在 180–305 MB 之間上下，沒有一直升。
   - wrangler 本機看不到單一 DO 的記憶體。訊息量用客人收到的訊息數代替：每場 3900–5050 則，沒有越來越多。
5. **網路變差以後**：別人的車跳動多了 5–15 倍，主要是 blend（§63 的平滑拉回）、stale、gap。這是延遲和重送本身造成的，沒有隨場次增加（632、350、435、1240、495）。
6. **heap：兩邊都一直慢慢增加。** 客人從第 4 場的 34.2 MB 到第 10 場的 37.4 MB，房主從 32.0 到 34.2 MB，大約每場 0.4–0.5 MB。這一項算問題，原因查在下面。

### 72.3 heap 為什麼一直加

1 圈一場，每場取樣（`--diag`），main `da7221c4`。

- **監聽數**：window 與 document 上依事件分類的監聽，第 2 場起每一場都一樣，只多了一個 `tku-arcade:kart-progress`。總數在 413–495 之間來回，沒有累積。
- **heap snapshot**：拍第 2、4、8 場，比對三張。
  - 用「第 2–4 場之間才出現、到第 8 場還在」的物件，加上支配樹（retained size）比對第 4 與第 8 場。
  - 唯一一個隨場次變大的容器：three.js 給所有 Sprite 共用的那一個 geometry（`Sprite` 模組裡只建一次）。
  - 每個畫過 sprite 的 renderer（加速時噴口的閃光）都會在這個 geometry 掛一個 `dispose` 監聽（three.js 的 `WebGLGeometries`）。這個 geometry 從來沒被 dispose，所以每一場的 renderer 都被它留住：它的 attributes、binding states，連已經丟掉的 WebGL context 物件也在。
  - 第 2 場時掛著 0–2 個，第 8 場時 8 個。第 4 到第 8 場，它留住的大小增加了 222 KB，約每場 55 KB。
  - 這和 §11 的貼圖洩漏是同一種（§11 修的是 three.js 的 DFG 查表與車身細節貼圖）。
- **其他增加的部分**都不是哪個容器在變大：
  - 第 2 到第 7 場的 3.3 MB 裡，1.5 MB 是 V8 編譯好的程式碼。
  - 其餘是比賽之間換來換去的物件，以及量測腳本自己的紀錄（`__pageGaps`、`__links`、Performance 的 timeline 緩衝）。

**修法**（`src/kart/art/sharedTextures.ts`）：`releaseSharedTextures` 在 renderer 走之前，順便 dispose 這個共用的 Sprite geometry。
- 四個會建 renderer 的地方本來就會呼叫它：比賽、頒獎台、等待室、車庫。
- dispose 只會清掉各個 renderer 在 GPU 上的那份，並拿掉監聽。geometry 本身照樣能用，還在畫的 renderer 下一幀會把那 4 個頂點重新上傳。外觀不變。
- 單元測試：`tests/kart/sharedTextures.test.ts`。

### 72.4 修正前後（1 圈 6 場，每場取樣，交錯各 3 次）

修正前是 `da7221c4`，修正後是這個分支。

| | 修正前 | 修正後 |
| --- | --- | --- |
| 客 heap，第 2 場到最後每場增加 MB | 0.70、0.58、0.92 | 0.72、0.92、0.48 |
| 主 heap，同上 | 0.42、0.62、0.64 | 0.22、0.46、0.22 |
| 客每場 > 33 ms | 40–83 | 34–80 |
| Rematch→GO（第 2 場以後） | 6.4–6.8 s | 6.4–8.4 s（只有 1 次 8.4） |
| 共用 Sprite geometry 上的 `dispose` 監聽（heap snapshot） | 第 8 場 8 個 | 第 6 場沒有一個物件掛超過 2 個 |

- 每場 55 KB 遠比場次之間的起伏小，所以用 heap 量不出差別：客人兩邊重疊。房主是修正後 3 次都比較低，但最接近的兩次（0.46 對 0.42）也重疊。
- 看得出差別的是 snapshot：修正後，舊 renderer 不再被這個 geometry 留住。
- Rematch→GO 修正後有 1 次 8.4 s，拍 snapshot 的那一次也有 7.8 和 8.1 s。修正前的主測試（3 圈）也有 7.5–7.7 s 的。多做的只是 dispose 一個 4 個頂點的 geometry，不可能多花 1–2 秒，所以判斷是起伏（建場景、兩個頁面一起載入）。
- **1080p@1 沒變差**：單機河濱 1 圈，`--scene jank`，交錯各 3 場。
  - 比賽中 > 50 ms：兩邊都是 0。
  - 比賽中 > 33 ms：修正前 0／6／0，修正後 0／0／0。
  - 開場 > 33 ms：修正前 2／3／3，修正後 2／3／6（都是開場那幾幀 50 ms，§71 說過舊版也有）。
  - GO 後新編 program：全部 0。

### 72.5 結論

- 越玩越卡、rematch 越來越慢、顯示卡記憶體、DOM、監聽、伺服器：都沒有問題。
- heap 每場約 0.5 MB 慢慢增加。找到並修掉一個會留住每一場 renderer 的共用 geometry，約每場 55 KB。
- 剩下的增加，snapshot 裡找不到隨場次變大的容器，主要是編譯好的程式碼和量測自己的紀錄。20 分鐘多了約 3 MB，沒有影響到幀。
- 要確認會不會停下來，需要更長的單段（例如 1 小時）。這次受「每段 10 分鐘」的規定限制，沒有量。

## 73. 比賽中每幀的 JS：最熱的函式，沒岔路的賽道問地面高度也用格子（2026-12-28，`perf/race-frame-js`）

§68 量到比賽中幀裡的 JS 約 194–231 ms/s。這一輪先找出現在最熱的是哪些函式，再修不改手感、不改外觀的部分。

### 73.1 量法

- 情境：最新 main，1920×1080@1，高畫質，UHD 770，河濱對 7 台電腦車，2 圈道具賽。指令是 `kart-fps.mjs --scene jank --screens fhd --qualities high --laps 2`。
- profile：`--profile 30` 錄 GO 後 20 秒起的 30 秒（CDP `Profiler`，每 200 µs 取樣一次），build 用 `--minify false`。修正前與修正後各錄 3 次。
- 新增兩個量測工具：
  - `kart-fps.mjs --profile-out a.cpuprofile`：把原始 profile 存下來。
  - `scripts/kart-profile-parts.mjs a.cpuprofile ...`：把每個取樣歸到一個來源，依序找堆疊裡第一個符合的。例如電腦車自己的物理算在「電腦車」，renderer 底下的矩陣算在「three.js render」。印出每個來源的 ms/s、self time 前 25 名的函式和它們的來源，以及每個來源裡最忙的函式。
- 幀的數字（幀裡的 JS、回收次數、超過 33 ms 的幀）用正式的壓縮 build 量，修正前後交錯，不錄 profile。

### 73.2 修正前：時間花在哪裡（ms/s，3 次）

| 來源 | 1 | 2 | 3 |
|---|---|---|---|
| three.js render（`renderer.render` 底下全部） | 99.6 | 98.1 | 96.8 |
| (program)（V8 與瀏覽器原生，沒有 JS 堆疊） | 26.4 | 28.8 | 30.1 |
| 電腦車（AI 與它們的物理） | 20.5 | 16.9 | 15.9 |
| 幀裡其他（`spikeLoop` 的 frame、名牌、`RaceView` 的 others 等） | 14.2 | 13.9 | 13.1 |
| 別人的車（模型、車燈、特效） | 10.7 | 10.0 | 11.5 |
| 自己的車的模型與鏡頭 | 7.0 | 6.3 | 5.7 |
| HUD／React（含 `useCloseCountdown`、小地圖） | 4.0 | 4.4 | 4.5 |
| remotes（別人的車的位置） | 3.6 | 4.2 | 5.5 |
| 聲音 | 3.2 | 3.8 | 5.0 |
| 回收（GC） | 2.2 | 0.8 | 0.9 |
| 道具與被打中的特效 | 2.1 | 1.8 | 1.2 |
| 量測自己（`performance.memory`） | 2.0 | 2.0 | 2.5 |
| 粒子、速度線、自己的特效 | 1.9 | 2.2 | 1.4 |
| 物理（自己的車） | 1.5 | 1.2 | 1.3 |
| **合計（不含 idle）** | 200.9 | 195.9 | 197.1 |

Self time 前 20 名（修正前 3 次的範圍，ms/s）：

| # | 函式 | ms/s | 來源 |
|---|---|---|---|
| 1 | (program) | 26–30 | V8／原生 |
| 2 | `groundAt` | **8.7–11.4** | 物理：電腦車 7、別人的車畫高度 1–2、自己的車 0.5 |
| 3 | `updateMatrixWorld` | 7.6–10.1 | three.js render |
| 4 | `setProgram` | 7.9–8.5 | three.js render |
| 5 | `projectObject` | 5.6–7.1 | three.js render |
| 6 | `update`（three.js 的 `WebGLObjects`） | 3.8–5.3 | three.js render |
| 7 | `update`（Scene.js：每台車的特效） | 4.7–5.1 | 別人的車 |
| 8 | `refreshUniformsCommon` | 4.6–5.1 | three.js render |
| 9 | `renderBufferDirect` | 3.9–4.1 | three.js render |
| 10 | `bindVertexArray`（原生） | 3.4–5.1 | three.js render |
| 11 | `bufferSubData`（原生） | 2.7–4.2 | three.js render |
| 12 | `getBindingState` | 2.9–3.3 | three.js render |
| 13 | `setValue`（uniform） | 2.4–3.3 | three.js render |
| 14 | `frame`（spikeLoop） | 3.0–3.7 | 幀裡其他 |
| 15 | `intersectsObject`（視錐剔除） | 0–2.8 | three.js render |
| 16 | `needsUpdate` | 2.3–2.6 | three.js render |
| 17 | `upload`（uniform） | 2.3–2.6 | three.js render |
| 18 | `multiplyMatrices` | 2.2–2.5 | three.js render |
| 19 | `uniformMatrix4fv`（原生） | 2.1–2.8 | three.js render |
| 20 | `get memory` | 2.0–2.5 | 量測自己 |

讀法：
- 一半是 three.js 畫圖的 CPU 端：每幀約 180 筆 draw 的 uniform、狀態和矩陣，分散在幾十個函式，沒有單一熱點。§17、§21 已經做過少畫幾筆、少換 shader。
- 我們自己的程式碼裡，單一最熱的是 `groundAt`。React、HUD、聲音、GC 都只有幾 ms/s。每秒配置約 14 MB，回收每場 38–41 次，沒有一次落在長幀，回收本身 1–2 ms/s，所以減少配置的收益很小，這輪沒做。
- `groundAt` 熱的原因：沒有岔路的賽道（河濱等）每次問地面高度，都把整條中心線的每一段量一遍（§26.4 第 2 項留下的）。電腦車每一步問好幾次（物理落地、`settleTerrain`、看別的車），別人的車畫高度時也問。

### 73.3 改了什麼（物理逐位元相同）

- `shared/kart/terrain.ts` 的 `groundAt`：沒有岔路的賽道，也用 §26 那個每 32 m 一格的索引（`segmentGrid`），只量這格列出的段，順序和全掃相同。
- 判斷：被略過的段離這格的每一點都超過 `reach`。只要量到的最近距離 ≤ `reach − 1 m`（多留 1 m 給格子的進位），被略過的段就不可能更近或一樣近；量的順序和全掃相同，所以選到的是同一段、同樣的算式，結果逐位元相同。否則（離路超過約 19 m、在格子外）照舊全掃。
- 掃描的暫存改成模組層的一個物件（`nearest`），每次查詢不配置新的 closure。
- 測試 `tests/kart/groundGrid.test.ts`：
  - 所有沒岔路、有地形的內建賽道（含反向，16 張），每張 6 000 個點：路上、路邊 30 m 內、整個範圍外推 200 m。高度提示有給、有不給。立體交叉的區域另外由 `levels.ts` 決定，沒有改動，所以排除。
  - 新的 `groundAt` 和舊的全掃（照抄，含傾斜）的 JSON 完全相同。
  - 把門檻改成無限大（永遠相信格子）時，16 張全部失敗，證明這個測試抓得到差異。
- `flatGolden`、`branchGolden` 和整個 `tests/kart`、`tests/shared` 都通過（146 個檔、2275 個測試）。

### 73.4 前後

**profile（ms/s，修正前 3 次 → 修正後 3 次）**
- `groundAt` 的 self time：11.4／8.7／9.4 → **0.6／0.4／0.6**。
- 電腦車這一項：20.5／16.9／15.9 → 10.3／15.2／18.1。
- 合計：200.9／195.9／197.1 → 192.9／220.8／220.6。後兩次錄的時候機器比較忙：three.js render 本身也從 97–100 變成 111–118，而這部分程式沒有改動。所以合計看不出差別。

**幀（壓縮 build，交錯量：前、後、後、前、前、後）**

| | 幀裡的 JS（ms/s） | 全部 JS（ms/s） | 比賽中回收 | > 33 ms 的幀 | > 50 ms |
|---|---|---|---|---|---|
| 修正前 | 190、220、203 | 232、264、246 | 39、38、41 | 2、33、23 | 0、0、1 |
| 修正後 | 200、250、216 | 237、290、253 | 38、38、39 | 6、70、33 | 0、0、0 |

- 這段時間另外三條線在排隊用機器。同一個版本兩次之間，幀裡的 JS 可以差到 50 ms/s，超過 33 ms 的幀差到 30 個以上。`groundAt` 省下的約 9–10 ms/s 被這個雜訊蓋過，幀的數字看不出差別。
- 修正後超過 33 ms 的幀那一場（70 個）的 > 50 ms 是 0。修正前也有 33 個的場次，跟這次改動沒有關係。
- **確定的**：`groundAt` 這一項從約 10 ms/s 降到 0.5 ms/s，三次錄都一樣，結果逐位元相同。CPU 4× 的手機上電腦車的物理佔比更高，省下的比例應該更大，但這次沒有量。

### 73.5 還剩什麼

1. three.js 的 `updateMatrixWorld`（8–10 ms/s）：場景大約 450 個物件每幀都重算矩陣。靜態佈景可以設 `matrixAutoUpdate = false`，但要先逐一確認每個佈景模組有哪些東西會動（§16.1 沒做的那項）。
2. `setProgram`、uniform、狀態切換（合計約 30 ms/s）：每筆 draw 換材質時重送 uniform。要共用材質或再合併 draw，外觀要逐像素比對。
3. 別人的車的特效 `update`（約 5 ms/s）、`RaceView` 的 `others` 每幀為每台車做新物件（約 2 ms/s，加上配置）。
4. 量測自己的 `performance.memory`（2 ms/s）只在 `kart-fps` 量的時候才有，玩家不會付這個成本。

## 74. 多人房 1 小時長跑：heap 停在 34–38 MB，不再增加（2026-12-28，`docs/room-long-hour`，只改文件）

§72 跑了幾段 8–10 場的短跑，heap 每場約多 0.5 MB，但從那些數字看不出它最後會不會停。擁有者核准跑一段 1 小時，確認這件事。

### 74.1 量法

- **建置**：main `d4661af7`（含 §72 的 Sprite 幾何修正）的正式建置，`vite preview`。
- **場景**：`kart-fps --scene room-long`，跟 §72 同一個場景：
  - 1 個房主、1 個客人，各在自己的 Chromium，加上電腦車。
  - 每場 3 圈，跑完由房主按 rematch。
  - 1920×1080 高畫質，軟體 GL（`--gpu` 關），跟 §72 一樣。
- **長度**：單段跑滿 60 分鐘，共 27 場；最後再補跑一場取最後一個樣本。網路全程不設延遲（`--lossy-from 999`）。
- **取樣**：
  - 每場結束取一次，約每 2.2 分鐘一次，比要求的「每 5 分鐘」密。
  - 每個樣本都在兩次 GC 之後量，記：兩個頁面的 heap、DOM 節點數、window／document 上的 listener 數、WebGL 記憶體、program 數，以及 workerd 的記憶體。
- **heap snapshot**（客人）：
  - `--snap` 是照場次拍的，所以挑落在那幾分鐘的場次：第 5 場（10.9 分鐘）、第 14 場（31.0 分鐘）、第 27 場（60.0 分鐘）。
- **機器只跑這一項**：
  - 開始前先等到沒有鎖、其他 worktree 沒有在跑 build／測試／量測／headless Chrome，而且可用記憶體 ≥ 3 GB。
  - 拿到鎖後整段都拿著，從 19:20 到 20:21。

```bash
node scripts/kart-fps.mjs --scene room-long --screens fhd --qualities high --minutes 60 --races 8 \
  --lossy-from 999 --race-laps 3 --diag --snap 5,14,27 --json rl60.json
```

### 74.2 每 10 分鐘的樣本

只列每 10 分鐘左右那一個樣本。heap 是兩次 GC 之後的 MB。

| 分鐘 | 客人 heap | 客人 DOM | 客人 listener | 客人 WebGL MB | 房主 heap | 房主 DOM | workerd MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0.3 | 27.8 | 564 | 274 | 121.8 | 25.5 | 515 | 204 |
| 11.1 | 34.5 | 530 | 413 | 121.8 | 31.2 | 532 | 213 |
| 20.0 | 36.6 | 529 | 440 | 121.8 | 32.6 | 531 | 239 |
| 24.5 | **38.2**（最高） | 613 | 547 | 143.2 | 34.1 | 696 | 243 |
| 31.3 | 37.6 | 552 | 440 | 121.8 | 33.9 | 532 | 233 |
| 35.8 | 35.7 | 596 | 443 | 121.8 | **35.3**（最高） | 537 | 236 |
| 40.3 | 34.5 | 532 | 441 | 121.8 | 32.8 | 742 | 258 |
| 51.5 | 35.0 | 532 | 467 | 121.8 | 32.0 | 691 | 266 |
| 60.3 | 34.3 | 530 | 413 | 121.8 | 31.3 | 672 | 240 |

- **heap**：
  - 前 25 分鐘兩邊都在增加（客人 27.8 → 38.2，房主 25.5 → 34.1），速度跟 §72 一樣，每場約 0.5 MB。
  - 之後就沒再往上：客人在 33.4–37.6 之間來回，最後 34.3；房主最高 35.3（36 分鐘），最後 31.3。
  - 最後 30 分鐘（第 14～27 場）兩邊都是平的，甚至略降。
- **其他項目都不會累積**：
  - DOM 和 listener 隨畫面在 413–547、526–742 之間上下，不會一路增加。
  - WebGL 記憶體在 121.8 和 143.2 MB 兩個值之間切換（結算畫面開著時多一塊）。
  - context 一直是 1 個；program 一直是 49 個，幾何一直是 494 個；workerd 在 204–346 MB 之間來回。

### 74.3 三份 snapshot

| | 第 5 場（10.9 分鐘） | 第 14 場（31.0 分鐘） | 第 27 場（60.0 分鐘） |
| --- | --- | --- | --- |
| snapshot 總大小 | 74.72 MB | 78.37 MB | 75.26 MB |

- **第 5 → 14 場，+3.65 MB**：
  - 幾乎都是 `(object elements)` 陣列 +1.94 MB 和編譯後的程式碼 `(code)` +1.39 MB。後者是 V8 把常用函式優化後的機器碼。
  - 其餘每類都不到 0.1 MB。
- **第 14 → 27 場，−3.11 MB**：
  - 同樣這兩類又變小：陣列 −2.65 MB、程式碼 −0.50 MB。
  - 漲最多的一類是字串，也只有 +53 KB（個數還少了 3,613 個）。
- 沒有一類物件跟著場數一直增加，所以沒有再拆 dominator 找原因。§72 看到的每場 0.5 MB，是 V8 的陣列空間和編譯快取在暖機，到 25 分鐘左右就飽和了。

### 74.4 其他

- **rematch 到 GO**：
  - 大多是 6.5–6.9 秒，跟 §72 一樣。
  - 第 2 場以後有 11 場比較慢（7.3–12.3 秒），分散在 1 小時裡，沒有越來越慢。第 1 場是第一次開賽，7.4 秒。
  - 最慢的兩場是第 14 場 12.3 秒和第 16 場 11.4 秒。第 14 場那次剛拍完 snapshot（客人頁面停住約 5 秒）；第 16 場沒有拍 snapshot，原因不明。
  - 最後 5 場：6.6、6.5、7.9、6.9、8.9 秒。
- **比賽中超過 33 ms 的幀**：
  - 每 10 分鐘的範圍：客人 63–204，房主 67–352。開始和結束的範圍差不多，沒有越跑越多。
  - 這是 2 個 Chromium 加軟體 GL 擠在同一台機器上的數字，只拿來比前後，不代表實機手感。
- **網路**：沒有任何重送，每場約 3,600–5,000 則訊息。

### 74.5 結論

- 1 小時、27 場連續 rematch，heap 在 25 分鐘左右停在客人 34–38 MB、房主 31–35 MB，之後 35 分鐘沒有再增加。
- DOM、listener、WebGL 記憶體、program、workerd 都沒有累積。
- 不需要再改程式。§72 剩下的「每場約 0.5 MB」不是洩漏，是暖機。

## 75. 比賽中每幀的 JS 第二輪：不動的佈景不再每幀算矩陣，別人的車少做一些事（2026-12-28，`perf/static-scenery`）

§73.5 的第 1、3 項。外觀與手感不變，物理沒有改動。

### 75.1 改了什麼

1. **不動的佈景只算一次矩陣**（`src/kart/art/still.ts`）
   - three.js 每幀都要從每個物件的位置、旋轉、縮放重算它的矩陣，再乘上父物件的矩陣（`updateMatrixWorld`）。賽道佈景有幾百個物件，大多數一動也不動，每幀算出來的都是同一個答案。
   - 賽道建好後（`trackArtSteps` 的最後），`freezeStill` 把賽道 group 底下沒有標成 `moving` 的物件都設成 `matrixAutoUpdate = false`，並先呼叫一次 `updateMatrix()`。
   - 只要上層有物件會動，凍結物件的世界矩陣照樣會被重算。
   - 逐一看過每個佈景模組的 `update`／`clock`：
     - 會改物件位置、旋轉或縮放的，只有摩天輪的轉盤與車廂、熱氣球（`festival.ts`）、燈塔的光束（`harbourArt.ts`）、圓環裡的兩個光圈（`localArt.ts`），在建立的地方標成 `moving`。
     - 其他會動的都不是靠物件的位置、旋轉或縮放：
       - 水面：貼圖偏移與 shader 的時間。
       - 旗子：頂點。
       - 會動的障礙物：instanced 的 `setMatrixAt`。
       - 技術點與高台的燈：材質顏色。
     - 這些不受凍結影響。
   - 測試 `tests/kart/stillScenery.test.ts`：16 張賽道 × 最高、最低畫質，各跑 90 幀（`update` 每次 1 秒，障礙物的 clock 每次 61 步）。每幀檢查：
     - 凍結的物件位置、旋轉、縮放都和剛建好時相同。
     - 每 15 幀把凍結的物件全部解凍重算一次，所有物件的 `matrixWorld` 和凍結時逐位元相同。
     - 標成 `moving` 的物件，矩陣全都還在變。
     - 物件有一半以上是凍結的。
2. **別人的車的特效**（`effects.ts`）
   - 煙、火花、噴射火焰各自記一個「可能還有活的」旗標：丟出一顆時設起來，整個池子都死光才清掉。沒有活的時候，整個池子不走（別人的車大多數時間什麼都沒丟），所以更新與畫出的那幾顆和原本完全一樣。
   - 噴射火焰與尾焰的顏色，原本每幀用 `Color.set(字串)` 重新解析 CSS 顏色，現在只在噴射種類變了時才設，顏色值相同。
3. **`netRace` 的 `others`**
   - 每台車一個物件用整場，每幀改寫它的值，放在同一個陣列裡交出去。原本每幀每台車要新建好幾個物件與展開。
   - 沒有的欄位（沒有隊伍噴射、沒有手勢、沒有服裝）是 `undefined`，讀法和原本「沒有這個 key」相同。
   - 交出去的車只有 `Scene.ts` 的 `others` 當下讀完，不會留著。
   - 例外是開場預熱：它要跨好幾幀讀，所以 `spikeLoop.ts` 交給它的是一份複本。

### 75.2 profile 前後（1080p 高畫質，河濱 7 台電腦車，道具賽，`--profile 30`，未壓縮 build，前、後、後、前、前、後交錯）

| ms/s（含底下呼叫的） | 修正前 3 次 | 修正後 3 次 |
|---|---|---|
| `updateMatrixWorld` | 10.1、9.8、9.3 | **7.7、7.2、7.9** |
| `updateMatrixWorld` self | 8.5、8.7、7.9 | 6.5、6.0、6.5 |
| 特效等的 `update`（Scene.js） | 11.1、10.5、10.8 | **8.9、8.7、9.0** |
| `RaceView` 的 `others` | 3.2、3.5、2.7 | 2.0、2.6、3.0 |
| GC | 2.1、1.6、1.3 | 1.0、0.7、1.6 |
| 合計（不含 idle） | 216.5、198.7、218.1 | 195.5、183.4、199.0 |

- `updateMatrixWorld` 每秒少約 2.2 ms，特效每秒少約 2 ms，三次都一樣。
- `others` 平均少約 0.6 ms，但在雜訊邊上。
- 剩下的 `updateMatrixWorld` 大多是八台車自己（車身、輪子、車手骨架）。車的零件有很多是跟著車動的，這輪沒有碰。

### 75.3 機器上沒有別的程序時，#304 加上這次，和 #304 之前比

條件：拿到鎖、確認機器上沒有任何 node 程序、可用記憶體 4.5–4.9 GB 才開始。壓縮 build，修正前是 #304 之前的 main（`6b44f19d`），修正後是這個分支（含 #304）。順序是前、後、後、前、前、後。

| | 幀裡的 JS（ms/s） | 全部 JS（ms/s） | 比賽中回收 | > 33 ms 的幀 | > 50 ms |
|---|---|---|---|---|---|
| 修正前 | 179、201、209 | 219、242、254 | 39、40、38 | 2、2、1 | 0、0、0 |
| 修正後 | 208、199、197 | 246、237、235 | 36、37、38 | 3、1、5 | 0、0、0 |

- **#304 那次「修正後超過 33 ms 的幀變多」是機器忙造成的。** 機器空的時候兩邊每場都只有 1–5 個，而且都集中在 GO 後約 6 秒，也就是第一次撿到道具那一串（`cue:pickup`、第一次使用道具），兩個版本都一樣。原因欄都是「沒有看到 JS 或 GC」（GPU、合成器）。§73 那次修正後的 70 與 33，是另外三條線同時在跑的時候量的。
- 兩邊都沒有超過 50 ms 的幀。
- 幀裡的 JS：同一個版本三次之間可以差 30 ms/s，兩邊的平均（196 對 201）在這個範圍內，看不出差別。profile 上省下的（`groundAt` 約 9、矩陣約 2、特效約 2 ms/s）比這個雜訊小。
- 回收次數修正後少 1–3 次（配置少了）。

### 75.4 還剩什麼

1. 八台車的 `updateMatrixWorld`：車身上不動的零件，可以相對車身凍結。但車有遠近兩版會換、車手有骨架，要另外確認。
2. `setProgram`、uniform、狀態切換（§73.5 第 2 項）：這輪沒做。

## 76. 離開的車不再留在 `others` 的物件表裡（2026-12-29，`fix/bot-names-quiet-wake`）

- §75 讓 `netRace` 的 `others` 每台車整場沿用同一個物件（`drawnBySeat`），但離開的車沒有拿掉，會一直留到比賽結束。
- 現在表裡的車比這一幀畫的多時，才把不在這一幀的座位拿掉。平常數量一樣，不做任何事。
- 只影響畫面用的物件，不碰物理和網路。回來的車拿到新物件，每個欄位照 §75 每幀整個寫一次，畫出來一樣。
- 測試：`tests/kart/gridStart.test.ts`，起跑格上一台車標成出局後就不在表裡，同一座位回來時是新的物件、位置和車款正確；其他車的物件沿用不變。修正前這個測試會失敗。
- 沒有量測：一場最多幾個座位，只是不留舊物件。

## 77. 比賽中每幀的 JS 第三輪：八台車身上不動的零件也只算一次矩陣（2026-12-29，`perf/kart-still-parts`）

§75.4 的第 1 項。外觀、手感不變，物理沒有改動。

### 77.1 逐一確認會動的部分

`buildKartModel` 的最後呼叫 `freezeStill(group)`（`still.ts`，§75），只凍結沒有標成 `moving` 的物件。車的最上層 group（`Scene.ts` 每幀放位置、轉向）不凍。逐一看過 `update`、`detail`、`poseDriver` 和車手模型：

| 部分 | 怎麼動 | 處理 |
|---|---|---|
| 車身（`chassis`） | 側傾、抬頭、彈簧、bike 的側移 | `moving` |
| 變形（`kit.morph` 的對象） | 噴射時位置、旋轉、縮放 | `morph` 時自動 `moving` |
| 方向盤 | `wheel.rotation.z` | 有骨架時 `moving` |
| bike 的龍頭 | `bar.rotation.y` | bike 且有骨架時 `moving`；四輪車的 `bar` 不動，凍結 |
| 車手骨架 | 骨盆、軀幹、頭、手臂、手肘、髖、膝、腳踝 | 有骨架時 `moving` |
| 手形 | `setHands` 用縮放切換，每隻手幾個手形骨頭 | `driverModel.ts` 建立時 `moving` |
| 道具、愛心、圍巾與馬尾 | 縮放、位置、旋轉 | 有骨架時 `moving` |
| 擾流片（vane） | `rotation.y` | `moving` |
| 車底光暈（沒有共用光池時） | 縮放 | `moving` |
| 低畫質車手 | 合併成一塊，從此不動；方向盤也不轉 | 凍結 |
| 遠近兩版（`detail`） | 只把近版零件拿下、遠版掛上，切 `visible` | 不改位置，凍結。遠版建好時不在樹上，另外 `freezeStill(look, true)` |
| 陰影替身（`stands`） | 只切 `visible` | 凍結 |
| 噴射口錨點 | 只讀世界座標 | 凍結；特效、夜燈、獎盃是建好後才掛上，不受影響 |

- 材質顏色、光池（instanced）、骨架的 bone texture 都不是靠物件的位置、旋轉、縮放，不受凍結影響。
- 凍結物件的世界矩陣照樣每幀跟著車身重算（車身會動），省下的是每個物件從位置、旋轉、縮放組矩陣那一步。
- 一台車約 45–120 個物件，凍結的約一半（玩家的車約 48 個凍結、43 個會動；低畫質約 32／13）。會動的大多是車手的關節與手形骨頭。

### 77.2 測試（`tests/kart/stillKart.test.ts`）

16 張賽道各 3 台車，共 48 台。角色輪流是玩家的車（含陰影替身）、別人的車（每 12 幀切遠近）、ghost、等待室站著的車手、低畫質；車身、車手、服裝也輪流，全部都有。每台跑 90 幀（每幀 1/60 秒），包含轉向、甩尾、N2O 與小噴射（變形）、騰空與落地、暈眩、揮手、握拳、頒獎台、勝利動作（Hartie 的飛吻愛心）。

- 建好時：最上層以外的每個物件不是凍結就是 `moving`。
- 每幀：凍結物件的位置、旋轉、縮放和剛建好時相同。
- 每 10 幀：把凍結的全部解凍重算，所有物件的 `matrixWorld` 和凍結時逐位元相同。
- 最後：標成 `moving` 而且畫得到的物件（在樹上、縮放不是一直為 0）全都動過。沒用到的手形、還沒飛出的最後幾顆愛心縮放一直是 0，不算。
- 反向檢查：把擾流片或手形的 `moving` 拿掉，分別有 16、39 台失敗（「moved but is frozen」）。

`npx vitest run tests/kart` 全部通過（139 個檔案、2122 個測試，含物理 golden）；e2e `kart-spike` 41 passed、`kart-race` 2 passed。

### 77.3 profile 前後（1080p 高畫質，河濱 7 台電腦車，道具賽，`--profile 30`，未壓縮 build，前後交錯 3 次）

條件：拿到鎖、機器上沒有其他 node 程序、可用記憶體 6.6 GB 才開始。洩漏線的等鎖迴圈在 12:00–12:40 逾時後照樣執行，還刪了鎖；那段時間量的兩次作廢。12:44 重新拿鎖（鎖裡放了自己的標記，每次量完確認還在），6 次全部重量，順序是前、後、前、後、前、後。

| ms/s | 修正前 3 次 | 修正後 3 次 |
|---|---|---|
| `updateMatrixWorld` self | 9.1、8.8、8.2 | **6.4、6.1、6.7** |
| `updateMatrixWorld`（含底下呼叫的） | 11.3、10.4、9.7 | 8.7、8.3、9.9 |
| 幀裡的 JS | 182、182、179 | 174、187、176 |
| 全部 JS | 218、217、214 | 209、224、211 |
| 比賽中回收 | 34、35、36 | 34、42、36 |
| > 33 ms／> 50 ms 的幀 | 2／1、2／1、4／1 | 2／1、2／1、1／1 |

- `updateMatrixWorld` 自己的時間（組矩陣 inline 在裡面）每秒少約 2.3 ms，前後三次都沒有重疊。
- 含底下呼叫的：修正後第 3 次那場 `multiplyMatrices` 特別多（4.6，其他幾場 2.7–3.5），所以和修正前重疊；另外兩次少 2 ms 以上。
- 整幀 JS、回收、長幀都在雜訊內，看不出差別。兩邊每場都有一個 > 50 ms 的幀（開場）。

### 77.4 還剩什麼

- 剩下的 `updateMatrixWorld` 主要是世界矩陣相乘（`multiplyMatrices`，約 3 ms/s）：車身每幀都動，底下的零件都要跟著重算。要再省就得把零件合併，或改成相對車身的 instancing，會動到畫面，這輪不做。
- `setProgram`、uniform、狀態切換（§73.5 第 2 項）仍未做。

## 78. 車庫的 3D 預覽：30 fps，閒置 30 秒停住（2026-12-29，`perf/preview-quiet`）

擁有者核准。用在 /kart 的車庫（GaragePanel）、等待室的換車面板（RoomGarage）、結算的車庫與大獎賽頒獎台（CupView）。

### 78.1 改了什麼

- **自轉上限 30 fps**（`src/kart/roster/previewLoop.ts`）
  - 原本每個 rAF 都畫（60 Hz 螢幕就是 60 fps）。
  - 現在自轉時至少隔 `PREVIEW_FRAME_MS`（33.3 ms）才畫一張，提早 4 ms 以內的也畫，60 Hz 螢幕剛好隔一張畫一張。
  - 每張轉的角度照兩張之間的時間算，轉速不變。
  - **拖曳時不設上限**，每個 rAF 都畫，跟手的程度和原本一樣。
  - 交給下一幀的工作（車款編譯、環境貼圖，`stageWarm.ts`）每個 rAF 都照跑，載入速度不變。
- **閒置 30 秒停住**
  - 30 秒沒有按鍵、滑鼠、觸控、滾輪、手把，就不再要下一個 rAF：不轉、不畫，停在當下的角度。
  - 沒有計時器：每一幀檢查一次，到了就停。
  - 例外：拖曳中、還有交給下一幀的工作、畫面需要重畫（新車剛放上去、畫布尺寸變了會被清空）時都不停。
- **喚醒**：以下情況立刻恢復，第一張的時間差當成 0，不會一口氣轉一大圈：
  - 任何輸入（包括在預覽上按下、拖曳）
  - 切回分頁
  - 換車、換車手、換服裝（`show`）
  - N2O 開關、姿勢（勝利動作、頒獎台）改變
- **在等待室裡和等待室共用同一個閒置判斷**
  - `KartLobby` 用 `PreviewQuiet` context 把 `useLobbyQuiet` 的 watch 交給換車面板裡的預覽。
  - 等待室和預覽一起變安靜、一起醒。預覽的 `show` 等呼叫也會叫醒等待室，CSS 跟著回來。
  - 其他地方（/kart 的車庫、結算、頒獎台）沒有等待室，預覽自己聽輸入。
  - 輸入的監聽從 `useLobbyQuiet` 抽成 `src/kart/lobby/quietInputs.ts` 的 `wakeOnInput`，兩邊共用，行為不變。
- **reduced-motion 照舊**：不自轉；閒置後同樣停畫。
- `frameChores()` 多一個 `pending()`。

### 78.2 測試

- `tests/kart/previewLoop.test.ts`，用手動的 rAF 和時鐘：
  - 60 Hz 下兩秒畫 59–61 張，每張的秒數是 2/60；144 Hz 下一秒 27–33 張。
  - 拖曳時每一幀都畫。
  - 30 秒沒有動作就不再要 rAF；之後再過 60 秒也不畫。
  - wake 之後立刻恢復，第一張的秒數是 0，然後重新等滿 30 秒。
  - 拖曳中或有工作時不停；`kick` 會為了工作重新開始。
  - 卸下後不再要 rAF，也不再聽 wake。
  - `wakeOnInput`：輸入、切回分頁會叫醒；停掉後計時器數量為 0，事件也不再叫醒。
- 既有測試：`lobbyQuiet.test.tsx`、`tests/kart` 全部（140 檔、2134 個）、`RoomPage.test.tsx` 都通過。
- e2e：`kart-characters` 與 `kart-race` 共 8 passed，`kart-lobby` 與 `kart-cup` 共 8 passed，`kart-spike` 41 passed。
- 實機確認（headed Chromium、Intel UHD 770）：兩種情況都是第 5、7 秒畫面不同（在轉）、第 40、45 秒畫面相同（停住）、之後拖一下畫面立刻改變。

### 78.3 量測（BOARD-PERF §32 的量法）

- build 後的站，headed Chromium 加 GPU 參數，1920×1080，英文。拿到鎖、可用記憶體 ≥ 3 GB。
- 打開車庫後 5 秒開始量 60 秒；「閒置後」是第 35–65 秒（最後一次輸入是打開車庫的那一下）。
- 單位：主執行緒 ms/s（TaskDuration）、GPU 程序的 CPU ms/s、內顯 3D 使用率。
- A 是 main（`efb197c6`），B 是這個分支，順序 A、B、B、A。B 的第一次跑到一半瀏覽器被關掉（沒有找到原因，同一個 build 另外跑 45 秒沒有 crash），作廢重跑。

**等待室＋換車面板**

| | 60 秒：主執行緒 | 60 秒：GPU 程序 | 60 秒：3D | 閒置後：主執行緒 | 閒置後：GPU 程序 | 閒置後：3D |
|---|---|---|---|---|---|---|
| A1 | 337.1 | 691.5 | 37.3 % | 299.9 | 652.8 | 22.5 % |
| B1 | 194.4 | 416.4 | 29.0 % | **92.9** | **191.7** | **8.7 %** |
| B2 | 138.1 | 291.2 | 28.4 % | **86.6** | **174.0** | **8.4 %** |
| A2 | 300.6 | 613.6 | 36.5 % | 269.6 | 589.6 | 22.1 % |

- 閒置後：主執行緒約 285 → 90 ms/s，GPU 程序約 620 → 183 ms/s，3D 22 % → 8.5 %。
- 剩下的是等待室自己的 3D 舞台（閒置時 15 fps，§41）和頁面。
- 整段 60 秒也明顯下降：前 30 秒預覽就只畫 30 fps。

**/kart 的車庫**

| | 60 秒：主執行緒 | 60 秒：GPU 程序 | 60 秒：3D | 閒置後：主執行緒 | 閒置後：GPU 程序 | 閒置後：3D |
|---|---|---|---|---|---|---|
| A1 | 351.5 | 602.3 | 68.0 % | 361.1 | 601.5 | 67.5 % |
| B1 | 265.1 | 549.9 | 74.3 % | 280.1 | 578.1 | 72.3 % |
| B2 | 304.8 | 543.2 | 64.4 % | 276.5 | 502.7 | 63.9 % |
| A2 | 283.4 | 489.0 | 56.0 % | 291.4 | 506.6 | 55.0 % |

- **整頁看不出差別。** /kart 的車庫後面還有整個選單場景以 60 fps 在畫（3D 55–74 %），預覽只是其中一小部分，兩次 A 之間就差了 70 ms/s。
- 預覽本身確實停了：第 40、45 秒的畫面逐位元相同。
- 選單場景在車庫打開時要不要也停，是另一件事，沒有改。

**截圖**：兩種情況的第 5 秒和第 40 秒（`kart-preview` 元素）。第 40 秒的畫面完整，停在當下的角度，車身、車手、光暈都在。外觀和 A 相同（同一個 model 與光線，只是角度不同）。

### 78.4 還剩什麼

- /kart 的車庫打開時，後面的選單場景照樣全速在畫。如果要省，要另外決定車庫打開時選單場景是否降速。

## 79. 今天合併後的整體回歸檢查，卡丁車（2026-12-29，`docs/regression-sweep-3`，只改文件）

比照 §71（#293），把今天合併的 #300–#319 和今天早上的 main 前後交錯對照。桌遊與進站的部分在 BOARD-PERF §51。

- **前（A）**：main `284f592c`（#307，今天早上）。
- **後（B）**：main `5f770b99`（#319 之後）。
  - #320 以後的 PR 是量到一半才合併的。BOARD-PERF §51 的 `perf:loads` 另外對照了 `330d1924`（含 #320、#322、#324）。
  - #324 改了 /kart 車庫打開時後面的比賽場景，這一節的車庫數字沒有包含它。
- **機器**：UHD 770，1920×1080@1，高畫質，`--gpu`，困難 7 台道具賽 1 圈。
- **規則**：拿到機器鎖、可用記憶體 ≥ 3 GB 才跑；鎖裡放 owner 標記，別條線拿著就排隊。
- **中斷**：
  - 量到一半時用量到了上限，停了約 2 小時（19:30–21:42）。
  - 那時沒有在跑的量測，排隊中的那一段（桌遊第 4 組）是恢復後才開始跑的，所以沒有作廢的數字。

### 79.1 16 張賽道（`kart-fps.mjs --scene jank --screens fhd --qualities high --laps 1 --track <賽道>`）

每張前後各 1 場，順序交錯：第 1 張先 A 再 B，第 2 張先 B 再 A，以此類推。

| 賽道 | 比賽中 > 33 ms（> 50 ms）前 | 後 | 開場 > 33 ms（> 50 ms）前 | 後 | 載入到 GO（秒）前／後 | GO 後新編 program 前／後 |
| --- | --- | --- | --- | --- | --- | --- |
| 河濱 | 2（0） | 5（0） | 9（0） | 5（0） | 12.2／8.9 | 0／0 |
| 港邊 | 2（0） | 3（0） | 9（0） | 9（0） | 9.3／9.0 | 0／0 |
| 淡江校園 | 0（0） | 0（0） | 2（0） | 2（1） | 10.0／9.8 | 0／0 |
| 老街 | 3（0） | 2（0） | 1（0） | 2（0） | 9.3／9.5 | 0／0 |
| 觀音 | 1（0） | 1（0） | 2（0） | 8（0） | 9.3／8.9 | 0／0 |
| 紅樹林 | 0（0） | 0（0） | 8（0） | 13（0） | 8.7／8.4 | 0／0 |
| 砲台 | 0（0） | 2（0） | 2（0） | 8（0） | 9.3／9.2 | 0／0 |
| 淡海（夜） | 3（0） | 1（0） | 4（1） | 3（0） | 9.8／10.1 | 0／0 |
| 大屯 | 0（0） | 1（0） | 6（0） | 4（0） | 9.6／9.5 | 0／0 |
| 碼頭 | 2（0） | 1（0） | 2（0） | 1（0） | 9.9／9.9 | 0／0 |
| 燈籠巷 | 2（0） | 1（0） | 3（0） | 7（0） | 9.3／9.4 | 0／0 |
| 工地 | 1（0） | 1（0） | 2（0） | 3（0） | 10.0／10.3 | 0／0 |
| 竹圍 | 0（0） | 1（0） | 3（0） | 3（0） | 9.6／9.1 | 0／0 |
| 防波堤 | 1（0） | 1（0） | 3（0） | 2（0） | 10.0／10.0 | 0／0 |
| 北投 | 2（0） | 2（0） | 4（0） | 4（0） | 10.1／9.7 | 0／0 |
| 八里 | 2（0） | 2（0） | 1（0） | 1（0） | 10.1／10.1 | 0／0 |

- **比賽中**：前後都沒有超過 50 ms 的幀。超過 33 ms 的合計前 21 幀、後 24 幀，最長都是 33.4 ms。
- **GO 後新編 program**：32 場都是 0。
- **載入到 GO**：中位數前 9.8 秒、後 9.5 秒。
- **開場超過 33 ms 的幀**：合計前 61、後 75 幀。
  - 多出的集中在觀音（2 → 8）、砲台（2 → 8）、燈籠巷、紅樹林。
  - 這兩張各補跑前後交錯 3 + 3 場：
    - 砲台：前 2、2、1；後 2、2、7。
    - 觀音：前 3、3、2；後 3、2、1。
  - 範圍重疊，只有後的一場砲台是 7，不算變差。
  - 開場超過 50 ms 的前後各 1 幀（淡海 66.6 ms、淡江 50.1 ms），都是第一幀 GPU／合成器的成本（`intro@0.0s none seen`），§71 已知。

### 79.2 多人房（`--scene jank --guest`，量客人那一頁；A B B A）

| | 比賽中 > 33（> 50） | 開場 > 33 | 別人的車跳動 > 0.25 m（每台每分鐘） | GO 客人比房主晚 | GO 後新編 program |
| --- | --- | --- | --- | --- | --- |
| 前 1 | 2（0） | 2 | 0.57 | 0 ms | 0 |
| 後 1 | 1（0） | 1 | 0.95 | 0 ms | 0 |
| 後 2 | 1（0） | 2 | 1.12 | 0 ms | 0 |
| 前 2 | 1（0） | 1 | 1.72 | 0 ms | 0 |

socket 訊息每秒 42–44 則，前後一樣。

### 79.3 計時賽與大獎賽（`--scene modes --mode trial|cup`，B A A B 與 A B B A）

| | 前 | 後 |
| --- | --- | --- |
| 計時賽帶幽靈（70 秒）：> 33／> 50，最長 | 1／0，33 ms；0／0，17 ms | 1／0，33 ms；3／0，50 ms |
| 大獎賽第 1、2 場比賽 > 33 | 1、4；3、0 | 0、0；0、0 |
| 抵達到頒獎台、每場頒獎台 > 33 | 0–2，最長 33 ms | 0–1，最長 33 ms |
| 盃的頒獎台與成績卡 | 頒獎台 0、0；成績卡 1 幀 50 ms、0 | 頒獎台 1 幀 33 ms、0；成績卡 1 幀 50 ms、1 幀 33 ms |

- 沒有一段超過 50 ms。
- 成績卡那一幀 50 ms 前後都有，§71 也有。
- 計時賽後的第 2 場有一幀剛好 50 ms，不算 > 50。

### 79.4 等待室與車庫預覽：閒置後 30 秒的窗

量法：
- 和 BOARD-PERF §42、本文件 §78 一樣：正式 build、`vite preview`、headed Chromium 加 GPU 參數、1920×1080、英文、前景。
- 最後一次輸入算 T0。整段是 T0 後第 5–65 秒；「閒置後」是第 35–65 秒。
- 量三樣：主執行緒 ms/s（CDP TaskDuration）、GPU 程序 ms/s（Windows 程序 CPU 時間），以及內顯 3D 使用率（`GPU Engine … engtype_3D` 計數器，每秒一筆）。
- 用的是暫用腳本 `e2e/tmp-quiet.ts`，沒有 commit。
- 等待室：Ann 加 2 台電腦車，最後一次輸入是第 2 台電腦車的加入。
- 車庫：/kart 開啟 3 秒後按車庫，按下那一下就是最後一次輸入。
- 順序 A B B A。

| | 等待室 整段：主執行緒／GPU 程序／3D | 等待室 閒置後 | 閒置後第 35 秒有 `data-quiet` |
| --- | --- | --- | --- |
| 前 1 | 328.8／689.7／55.8 % | 304.2／615.9／55.9 % | 否 |
| 後 1 | 258.3／462.9／30.1 % | **217.8／338.5／11.4 %** | 是 |
| 後 2 | 256.9／490.4／33.0 % | **182.1／297.7／11.0 %** | 是 |
| 前 2 | 333.3／712.9／56.8 % | 339.4／719.3／56.3 % | 否 |

| | /kart 車庫 整段：主執行緒／GPU 程序／3D | 車庫 閒置後 |
| --- | --- | --- |
| 前 1 | 335.0／563.6／65.6 % | 344.5／578.3／65.5 % |
| 後 1 | 309.6／610.5／58.4 % | 319.4／623.1／49.2 % |
| 後 2 | 309.5／600.5／65.1 % | 277.3／572.6／66.0 % |
| 前 2 | 273.6／537.9／69.7 % | 301.6／584.3／66.4 % |

- **等待室**：閒置後 3D 從約 56 % 降到 11 %，GPU 程序約 668 → 318 ms/s。這是 #300（3D 15 fps）、#310（CSS 動畫停）、#316（預覽停）合起來的效果，和 BOARD-PERF §42 的 12 % 一致。
  - 主執行緒閒置後還有約 200 ms/s，比 §42 的 83 ms/s 多。這次的等待室有換車面板的預覽，§42 沒有，所以兩邊不能直接比。前後交錯的差別很清楚。
- **/kart 車庫**：
  - 前後看不出差別，和 §78.3 一樣：後面的選單場景仍以 60 fps 在畫（3D 55–70 %），預覽只是其中一小部分。
  - 這件事 #324（§80）已經處理，不在這次的範圍。
- 沒有一項變差。

### 79.5 結論

沒有一項變差：
- 比賽中 > 50 ms 的幀前後都是 0。
- GO 後新編 program 全部是 0。
- 載入到 GO 沒有變慢。
- 開場的幀補跑後前後範圍重疊。
- 多人房、計時賽、大獎賽都在同一個範圍。
- 等待室閒置後明顯變省。

所以不需要找是哪個 PR 造成的。

## 80. /kart 的車庫打開時，後面的比賽場景降到 15 fps，閒置 30 秒停畫（2026-12-29，`perf/garage-menu-quiet`）

擁有者核准（§78.4 留下的那項）。§79 是量測線的。

### 80.1 通用開關：`spikeLoop` 的 `pace`

`startSpikeLoop` 多了一個選項 `pace: () => 'full' | 'low' | 'hold'`（`src/kart/framePace.ts`），每一幀問一次。要用哪個值由頁面依狀態決定。

| pace | 畫面 | 比賽本身 |
|---|---|---|
| `full` | 照原本每幀畫 | 照原本 |
| `low` | 至少隔 66.7 ms 才跑一幀（提早 4 ms 以內也跑），60 Hz 螢幕每 4 個 vsync 一張 | 跳過的幀什麼都不做，和 §24 的 pacer 一樣；下一個跑的幀把經過的時間用同樣的固定步數補上 |
| `hold` | 不畫（`scene.hold`，進入時多畫一張，之後停在那一張） | 每 200 ms 跑一次步進，小於時鐘一次最多接受的 250 ms，所以不會掉時間 |

- **比賽的時鐘行為在三種 pace 下都不變**：步數只看經過的時間（`advanceClock`），跟畫幾張無關；計時、倒數、電腦車、音樂（`music.set` 每次步進都呼叫，音樂有自己的時鐘）照舊。
- 手把每個 rAF 照讀，點按不會漏（§69）。
- 刻意放慢的幀，以及放慢後回到 full 的第一幀，不餵給降解析度的 `shed`（`scene.pace`），以免它以為機器跟不上。
- 這頁只要放慢過一次，就不送那次的 fps 遙測（數字會偏低）。
- 這次只接上車庫：
  - `useGaragePace`：車庫打開時是 `low`，閒置 30 秒是 `hold`，關掉車庫立刻回到 `full`。
  - 閒置判斷只有一個，由 `PreviewQuiet` 交給車庫的 3D 預覽（§78），兩邊一起安靜、一起醒。
  - 只有車庫開著時才監聽輸入（`wakeOnInput`）。打開車庫本身也算一次輸入。
  - `pace` 函式整頁共用同一個，比賽迴圈不會因此重開。
- 其他面板（設定、對戰電腦、大獎賽、調校、操作設定）、主選單閒置、計時賽成績畫面，要等擁有者核准；核准後只要在頁面上決定 pace 就好，不用改機制。
- reduced-motion 不受影響。

### 80.2 測試（`tests/kart/garagePace.test.ts`）

- `paceDue`：
  - `full` 每幀都跑；
  - `low` 在 60 Hz 與 144 Hz 下 2 秒都是 27–31 幀；
  - `hold` 4 秒 18–21 次，任兩次間隔都小於 250 ms；
  - 第一幀一定跑。
- `garagePace`：車庫關著永遠 `full`；打開是 `low`；閒置滿 30 秒是 `hold`。
- `useGaragePace`：
  - 車庫關著時是 `full`，沒有計時器。
  - 打開 → `low`；30 秒 → `hold`；滑鼠一動立刻回到 `low`，再等滿 30 秒；關掉立刻 `full`，計時器歸 0。
  - `pace` 與 watch 整頁不換。
  - 車庫開著時卸載：計時器歸 0，輸入不再叫醒。
- `tests/kart` 全部通過。e2e 見 80.4。

### 80.3 量測（BOARD-PERF §32 的量法，/kart 車庫）

- build 後的站，headed Chromium 加 GPU 參數，1920×1080，英文。拿到鎖、鎖裡放 owner 標記、可用記憶體 ≥ 3 GB。
- 打開車庫後第 5–65 秒是整段 60 秒；第 35–65 秒是閒置後。最後一次輸入是打開車庫的那一下。
- A 是 main（`0055e95c`），B 是這個分支，順序 A、B、B、A。

| | 60 秒：主執行緒 | 60 秒：GPU 程序 | 60 秒：3D | 閒置後：主執行緒 | 閒置後：GPU 程序 | 閒置後：3D |
|---|---|---|---|---|---|---|
| A1 | 302.2 | 607.9 | 58.0 % | 288.6 | 613.0 | 67.1 % |
| B1 | 112.0 | 177.9 | 7.4 % | **52.8** | **64.3** | **0.5 %** |
| B2 | 154.0 | 232.0 | 7.7 % | **61.4** | **73.3** | **0.6 %** |
| A2 | 314.5 | 607.4 | 57.8 % | 280.8 | 584.0 | 66.7 % |

（單位：主執行緒、GPU 程序都是 ms/s。）

- 閒置後：主執行緒約 285 → 57 ms/s，GPU 程序約 600 → 69 ms/s，3D 67 % → 0.5 %。
- 整段 60 秒（前 30 秒是 15 fps）：主執行緒約 308 → 133 ms/s，3D 58 % → 7.5 %。
- 同一次量測裡另外確認：
  - 比賽畫面（`canvas[data-engine]`）在第 44、47 秒：B 兩次都逐位元相同（停住），A 兩次都不同。
  - 關掉車庫後 1 秒內，連續兩張比賽畫面都不同（已恢復）。
- **截圖**：車庫打開後第 5 秒與第 40 秒的整頁都看過。B 第 40 秒的比賽畫面完整，停在當下那一張；車庫預覽也停住。和 A 比外觀相同，只有 A 的畫面還在動。

### 80.4 e2e

`kart-spike` 41 passed，`kart-characters`（含車庫）6 passed。

## 81. 線上大廳：「N 秒前更新」自己每秒更新，整頁不再每秒 render（2026-12-29，`perf/online-age`）

§79 給量測線、§80 給修正線，這一節先寫在 §78 後面。

**背景**：卡丁車選單頁閒置盤點的第 4 項。外觀不變，所以直接做。
- `OnlineView` 在最上層呼叫 `useAge(list.at)`，裡面有一個 1 秒的 `setInterval`。
- 結果整個線上大廳（房間列表、建立房間的表單、篩選）每秒 render 一次，只為了「N 秒前更新」那幾個字。
- 列表是即時推送（顯示「Live」，根本不顯示秒數）的時候也一樣每秒 render。

**改了什麼**（`src/kart/online/OnlineView.tsx`）
- `useAge` 搬進新的小元件 `UpdatedAgo`，它只顯示那一行字。
- 只有在不是即時推送、要顯示秒數的時候才掛上 `UpdatedAgo`；即時推送時不掛，所以連那個計時器都沒有。
- 文字、樣式、`data-testid` 都不變。
- 小差別：秒數從 `UpdatedAgo` 掛上的那一刻開始算，以前是從整頁掛上的那一刻。兩者都只拿來跟 `list.at` 相減，顯示的秒數一樣。

**測試**：新增 `tests/kart/onlineAge.test.tsx`。
- 用輪詢的列表（沒有 WebSocket），列出 2 間房。
- 假的 `setInterval`／`Date` 往前推 3 秒後：文字從 0 變成 3，房間列 render 的次數不變。用包一層 `roomState` 來計數，每一列每次 render 會呼叫它一次。
- 把同一個測試套在 main 的 `OnlineView` 上會失敗（expected 4 to be 2：兩列各多 render 一次）。這證明搬移前每次 tick 都會 render 房間列表，搬移後不會。
- 既有的 `tests/kart/onlineView.test.tsx` 照舊通過（兩檔合計 10 個）。

**量測**：同 BOARD-PERF §32 的環境。
- 正式 build、`vite preview`、headed Chromium 加 GPU 參數（UHD 770）、1920×1080、英文、前景。
- 開 `/kart?online`，等 5 秒，再閒置 60 秒，看 CDP `Performance.getMetrics`。
- A＝main `0055e95c`，B＝這個分支，順序 A B B A。
- 量的時候列表是即時推送（`data-live="true"`），沒有房間：探針開的房間沒有進公開列表。所以這是「只有頁面本身」的情況，房間越多，A 每秒 render 的東西也越多。

| | 主執行緒 ms/s | 其中 JS ms/s | 60 秒的樣式重算 | 60 秒的 layout |
|---|---|---|---|---|
| A1 | 7.09 | 3.24 | 29 | 1 |
| B2 | 3.43 | 0.58 | 31 | 1 |
| B3 | 3.54 | 0.65 | 25 | 1 |
| A4 | 5.36 | 2.77 | 26 | 1 |

- JS 從約 3.0 ms/s 降到約 0.6 ms/s，就是每秒那一次整頁 render。主執行緒合計約 6.2 → 3.5 ms/s。
- 樣式重算和 layout 兩邊一樣。以前每秒 render 也沒有改到 DOM（即時推送時文字不變），只是白做 React 的比對。
- 絕對值很小：每秒省約 2.5 ms，GPU 沒有差別。這一項主要是讓頁面閒置時不再固定每秒做一次多餘的工作。

**本機**：budget main site 101.0 / 103 kB，KartScreen 139.7 / 150 kB。

## 82. /kart 背景比賽：面板、成績畫面、閒置的主選單也降速（2026-12-29，`perf/kart-menu-pace`）

擁有者核准。接在 §80 的 `pace` 開關上，機制不變，只改頁面怎麼決定。main 上用到 §81，所以這節是 §82（§79 是量測線預留的）。

### 82.1 規則（`framePace.ts` 的 `menuPace`、`useMenuPace.ts`）

| 頁面 | 規則 |
|---|---|
| 有面板開著：車庫、設定、對戰電腦、大獎賽、調校、操作設定、觸控設定 | `low`；閒置 30 秒後 `hold`；有輸入回到 `low`；關掉面板立刻 `full` |
| 計時賽跑完，停在成績畫面（`phase === 'finished'`，終點表演結束後） | `low`；閒置 30 秒後 `hold` |
| 主選單，沒有面板，車沒在動 | `full`；閒置 30 秒後 `low`；有輸入立刻 `full`。不會自動跳出暫停選單 |
| 比賽中（車在動，或 30 秒內有任何輸入） | 一律 `full` |

- 「車在動」看比賽 HUD 的速度（不是 0 就算）。所以 autopilot、車還在滑行時都是 `full`，開車的手感不會變。
- 閒置判斷整頁只有一個（`createQuietWatch`）：
  - 整頁一直聽輸入（`wakeOnInput`：按鍵、滑鼠、觸控、滾輪、手把、切回分頁）。
  - 換畫面（開關面板、出現成績畫面）也算一次輸入，30 秒重新算。
  - 車庫預覽也用同一個判斷（`PreviewQuiet`，§78）。
- 觸控設定面板在 `TouchControls` 裡面，多了一個 `onPanel` 回報開關。其他用到 `TouchControls` 的頁面不傳，行為不變。
- `useGaragePace` 換成 `useMenuPace`；`garagePace` 換成 `menuPace`。車庫的行為和 §80 一樣。
- 比賽時鐘：`pace` 機制沒改（§80.1），每一幀照經過的時間補同樣的固定步數。成績畫面的時間在 `hold` 時照樣更新。

### 82.2 測試

- `tests/kart/menuPace.test.ts`：
  - `paceDue`：
    - `full` 每幀都跑；`low` 在 60 Hz 與 144 Hz 下都是 15 fps 左右；
    - `hold` 每次間隔都小於 250 ms；
    - **比賽時鐘**：20 秒內用 `low`、`hold`、以及 full→low→hold→full 混著跑，每個有跑的幀，累積的步數都和每幀都跑時逐一相同。
  - `menuPace`：
    - 面板與成績畫面：`low`，30 秒後 `hold`，車在不在動都一樣；
    - 主選單：30 秒內或車在動時 `full`，停著且閒置 30 秒是 `low`；車在動時，再久沒輸入都是 `full`。
  - `useMenuPace`：
    - 主選單 30 秒後 `low`，按鍵立刻 `full`；
    - 車在動一直 `full`，停下就 `low`；
    - 面板：`low` → 30 秒 `hold` → 滑鼠一動回 `low` → 關掉 `full`；
    - 成績畫面：`low` → `hold`；
    - `pace` 與 watch 整頁不換；
    - 卸載後計時器歸 0，輸入不再叫醒。
- `tests/kart` 全部通過（2147 個，含物理 golden，物理沒有改動）。e2e 見 82.4。

### 82.3 量測（BOARD-PERF §32 的量法）

- build 後的站，headed Chromium 加 GPU 參數，1920×1080，英文。拿到鎖、鎖裡放 owner 標記、可用記憶體 ≥ 3 GB。
- A 是 main（`ee661fb4`），B 是這個分支，順序 A、B、B、A。
- 兩種情況：
  - 主選單：載入 /kart 後什麼都不碰，車停在起跑線。
  - 設定面板：載入 3 秒後打開設定。
- 時間窗：從開始後第 5 秒起量 60 秒；「閒置後」是第 35–65 秒。
- 成績畫面要跑完一整場計時賽，自動化不容易，沒有量；它和面板走同一條規則，有單元測試覆蓋。

**主選單（閒置）**

| | 60 秒：主執行緒 | 60 秒：GPU 程序 | 60 秒：3D | 閒置後：主執行緒 | 閒置後：GPU 程序 | 閒置後：3D |
|---|---|---|---|---|---|---|
| A1 | 143.4 | 251.7 | 80.7 % | 144.5 | 251.1 | 79.6 % |
| B1 | 102.8 | 168.3 | 38.6 % | **74.4** | **103.0** | **10.5 %** |
| B2 | 103.0 | 166.1 | 38.7 % | **76.9** | **106.5** | **11.1 %** |
| A2 | 157.0 | 262.0 | 80.6 % | 161.3 | 262.4 | 80.7 % |

**設定面板**

| | 60 秒：主執行緒 | 60 秒：GPU 程序 | 60 秒：3D | 閒置後：主執行緒 | 閒置後：GPU 程序 | 閒置後：3D |
|---|---|---|---|---|---|---|
| A1 | 148.4 | 264.0 | 79.9 % | 143.9 | 263.6 | 80.2 % |
| B1 | 61.1 | 74.7 | 5.5 % | **36.2** | **40.0** | **0.5 %** |
| B2 | 59.6 | 76.4 | 5.3 % | **35.6** | **44.7** | **0.5 %** |
| A2 | 143.8 | 257.4 | 79.9 % | 140.3 | 258.2 | 79.2 % |

（單位：主執行緒、GPU 程序都是 ms/s。）

- 主選單閒置後：主執行緒約 153 → 76 ms/s，GPU 程序約 257 → 105 ms/s，3D 80 % → 11 %（降到 15 fps）。
- 設定面板閒置後：主執行緒約 142 → 36 ms/s，GPU 程序約 261 → 42 ms/s，3D 80 % → 0.5 %（停畫）。
- 截圖：兩種情況第 5 秒與第 40 秒的整頁都看過。
  - 主選單第 40 秒是 15 fps 的正常畫面。
  - 設定第 40 秒背景停在當下那一張，畫面完整。
  - 兩種情況右上角的計時都照走（第 40 秒顯示 0:36–0:39）。
- 關掉設定後 1 秒內，比賽畫面恢復在動。

### 82.4 e2e

- 本機 kart-spike 41 個裡 39 過；kart-characters 和 phones 的 kart 部分也過。
- 失敗的三個（kart-spike 926、1174，kart-characters 101）原因相同：點「Close the garage」時被上排選單蓋住。
- 這三個在 main `ee661fb4` 的程式碼上本機重跑，也一樣失敗（kart-spike 926、1221 是 12-30 重跑的）。這是 #323 改 kart 上排帶進來的，和降速無關。
- phones 的 iPhone 兩個沒跑：本機沒有安裝 WebKit。
- 上排擋住關閉鈕的問題已由 `fix/kart-garage-close`（隨 #329 合併）修好：在寬螢幕上，面板改成畫在上排之上。修好後本機 kart-spike 41 個、kart-characters 6 個全過。

### 82.5 審查修正：觸控設定開著時換成鍵盤或手把（2026-12-30，`fix/review-pace-worker`）

- 問題：觸控設定面板開著時，改用鍵盤或手把開車，觸控按鈕和面板會一起收起（`shown` 變成 false），但 `open` 還是 true。`TouchControls` 一直回報「面板開著」，比賽就停在 15 fps，要重新整理才恢復。
- 修法：回報的條件改成 `open && shown`。按鈕再出現時，面板照舊還開著，跟以前一樣。
- 測試：`tests/kart/touchPanelPace.test.tsx` 重現「第一次觸控 → 打開設定（low）→ 換別的裝置 → 按鈕和面板收起，pace 回到 full」。拿掉修正時這個測試會失敗。
- `tests/kart` 2148 個通過（物理 golden 沒有改動）；本機 e2e kart-touch 與 kart-touch-portrait 22 個全過。
