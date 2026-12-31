# Third-party references

## Bilibili QR authorization for FGO CN

The optional account authorization flow uses Bilibili Passport. Protocol references include the [community QR documentation](https://github.com/bilibili-plugins/bilibili-api-collect/blob/master/docs/login/login_action/QR.md), [TV request parameters](https://github.com/cibimo/bilibiliLogin/blob/main/firstLogin.py), and [FGO CN login integration](https://github.com/AkatuRegumi/fgo-cn-toplogin-extractor). These projects do not provide or receive user credentials.

## Atlas Academy FGO CN data

The administrator can retrieve public CN data from the [Atlas Academy API](https://api.atlasacademy.io/docs) using the [CN static exports](https://api.atlasacademy.io/export/CN/). The application stores selected card and summon metadata locally. No upstream data files or artwork are bundled.

## genshin-db metadata snapshot

`packages/gacha-core/src/catalog/genshin-items.json` is extracted from
[`theBowja/genshin-db`](https://github.com/theBowja/genshin-db), npm version
`5.2.14`. It contains factual item IDs, types, rarities and names, without images,
descriptions, character statistics or game assets. The exact source version is
pinned in the package manifest and lockfile.

Copyright (c) 2020 theBowja. The complete MIT notice is distributed in
[`packages/gacha-core/METADATA_LICENSE`](packages/gacha-core/METADATA_LICENSE).
Genshin Impact and its game content belong to their respective owners. This
project is not affiliated with miHoYo.

## Apache ECharts and ZRender

The statistics page uses [Apache ECharts 6.1.0](https://echarts.apache.org/)
(Apache-2.0) and its ZRender 6.1.0 dependency (BSD-3-Clause).
The npm packages' license and notice texts are retained in
`apps/web/public/licenses/` and copied into the built web distribution:

- [ECharts license](apps/web/public/licenses/echarts-LICENSE.txt)
- [ECharts notice](apps/web/public/licenses/echarts-NOTICE.txt)
- [ZRender license](apps/web/public/licenses/zrender-LICENSE.txt)

## QR Code browser encoder

The Miyoushe account page uses [node-qrcode 1.5.4](https://github.com/soldair/node-qrcode)
and its DijkstraJS 1.0.3 dependency to encode QR images locally in the browser.
Both use the MIT License. Their complete notices are distributed with the web build:

- [node-qrcode license](apps/web/public/licenses/qrcode-LICENSE.txt)
- [DijkstraJS license](apps/web/public/licenses/dijkstrajs-LICENSE.txt)

## UIGF JSON Schemas

The versioned JSON Schemas in `packages/uigf/src/schemas/` were extracted from
[UIGF-org/UIGF-org.github.io](https://github.com/UIGF-org/UIGF-org.github.io), commit
`0bba3809236602d4ada66a84a17de4e0ab89d170`, under the MIT License:

- `docs/zh/standards/uigf-legacy-v4.0.md`
- `docs/zh/standards/uigf-legacy-v4.1.md`
- `docs/zh/standards/uigf.md` (v4.2)

Copyright (c) 2022 Masterain. The complete license is reproduced in
[packages/uigf/SCHEMA_LICENSE](packages/uigf/SCHEMA_LICENSE).
Only formatting has changed; the complete upstream schemas are retained.

## paimon-moe character banner data

`packages/gacha-core/src/catalog/character-banners.json` is derived from
[MadeBaruna/paimon-moe](https://github.com/MadeBaruna/paimon-moe),
`src/data/banners.js` at revision `105d0ebd1d551de96668b805d88c2c9a0590177a`.
Only character banner dates, timing flags and featured IDs are retained. The
original MIT license, Copyright (c) 2021 Made Baruna, is reproduced in
`packages/gacha-core/BANNERS_LICENSE`. This application is not affiliated with
paimon.moe or miHoYo. Historical coverage and boundaries depend on the source.

## Official CN top-up protocol references

The Genshin top-up provider implements request fields and state transitions
researched from the publicly served miHoYo top-up web frontend 2.58.0 at
[pay.mihoyo.com/ys/](https://pay.mihoyo.com/ys/index.html), including its
`bundle_bbf5aaa55aa6bf4e8454.js`, `0_05373b53a3029602dd87.js`,
`2_cc9b8b1a0b295719bf68.js` and official `checkout-flow/main-2.58.js`.
No downloaded application bundle or game assets are redistributed. This project
is not affiliated with miHoYo. Real payment availability requires account-specific
verification; test fixtures do not create orders or move money.

The server uses [Acorn](https://github.com/acornjs/acorn) 8.19.0 (MIT) to parse
banner data without evaluating downloaded JavaScript. Its original license is
distributed with the installed runtime package.

## TeyvatGuide

The Miyoushe provider implements protocol behavior and parameters researched from
[BTMuli/TeyvatGuide](https://github.com/BTMuli/TeyvatGuide), commit
`72c3f371673e40cf0c2153535ddddafd24462fbc`, especially:

R28 additionally researched V2 passport exchange and web credential handling in
`cce4ad5836c94f472b560b394bb3a875a1d8261e` (2026-11-21), especially
`src/request/passportReq.ts` and `src/utils/account/accountCookie.ts`.

- `src/request/passportReq.ts`
- `src/request/takumiReq.ts`
- `src/request/hk4eReq.ts`
- `src/request/lunaReq.ts` (R18 game check-in activities and protocol behavior)
- `src/utils/network/getRequestHeader.ts`
- `src/utils/bbs/TGBbs.ts`

Its MIT notice is reproduced here. This application is not affiliated with miHoYo,
HoYoLAB, or TeyvatGuide. Endpoint availability requires independent validation.

```text
The MIT License (MIT)

Copyright (C) 2023-present BTMuli<bt-muli@outlook.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
