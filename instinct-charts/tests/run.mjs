#!/usr/bin/env node
/* مشغّل الاختبارات:  npm test  */

import { report } from './harness.mjs';

await import('./indicators.test.mjs');
await import('./ict.test.mjs');
await import('./volume-profile.test.mjs');
await import('./flowzones.test.mjs');
await import('./trendlines.test.mjs');
await import('./liquidity.test.mjs');
await import('./backtest.test.mjs');
await import('./corporate.test.mjs');
await import('./corpactions.test.mjs');
await import('./trend.test.mjs');
await import('./fundamentals.test.mjs');
await import('./egxlive.test.mjs');
await import('./tvchart.test.mjs');
await import('./packbars.test.mjs');
await import('./marketindex.test.mjs');
await import('./moneyflow.test.mjs');
await import('./financials.test.mjs');
await import('./fairvalue.test.mjs');
await import('./swing.test.mjs');
await import('./trading.test.mjs');
await import('./scanner-swing.test.mjs');
await import('./coupons.test.mjs');
await import('./investorflow.test.mjs');
await import('./picks.test.mjs');
await import('./waves.test.mjs');
await import('./lme.test.mjs');
await import('./weather.test.mjs');
await import('./signals.test.mjs');
await import('./replay.test.mjs');

process.exit(report() === 0 ? 0 : 1);
