import { chromium } from 'playwright-core';
import ffmpegPath from 'ffmpeg-static';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_ROOT = path.join(ROOT, 'private_docs', 'video_series');
const MASTER_DIR = path.join(OUT_ROOT, 'master');
const EPISODES_DIR = path.join(OUT_ROOT, 'episodes');
const TMP_DIR = path.join(OUT_ROOT, '.tmp_captures');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PREVIEW_PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function formatSrtTime(sec) {
  const safe = Math.max(0, sec);
  const h = String(Math.floor(safe / 3600)).padStart(2, '0');
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const s = String(Math.floor(safe % 60)).padStart(2, '0');
  const ms = String(Math.round((safe % 1) * 1000)).padStart(3, '0');
  return `${h}:${m}:${s},${ms}`;
}

function writeScripts(dir, title, cues) {
  let srt = '';
  const enLines = [`# ${title} (English Narration & Captions)`];
  const pidginLines = [`# ${title} (Pidgin Draft - Review Before Recording)`];

  cues.forEach((cue, i) => {
    srt += `${i + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.en}\n\n`;
    enLines.push(`[${cue.start.toFixed(1)}s - ${cue.end.toFixed(1)}s] ${cue.en}`);
    pidginLines.push(`[${cue.start.toFixed(1)}s - ${cue.end.toFixed(1)}s] ${cue.pidgin}`);
  });

  fs.writeFileSync(path.join(dir, 'captions.srt'), srt, 'utf8');
  fs.writeFileSync(path.join(dir, 'narration-en.txt'), enLines.join('\n') + '\n', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'narration-pidgin-draft.txt'),
    pidginLines.join('\n') + '\n',
    'utf8'
  );
}

/**
 * Installs a persistent DOM caption overlay across page navigations via sessionStorage
 * so every captured video frame has crisp, burned-in explanatory subtitles.
 */
async function attachCaptionEngine(context) {
  await context.addInitScript(() => {
    const render = (badge, text) => {
      if (!document.body) return;
      let bar = document.getElementById('bm-video-caption-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'bm-video-caption-bar';
        bar.style.cssText = [
          'position:fixed',
          'bottom:16px',
          'left:50%',
          'transform:translateX(-50%)',
          'max-width:min(92vw, 940px)',
          'width:max-content',
          'background:rgba(12, 34, 34, 0.94)',
          'color:#FFFFFF',
          'border:1px solid rgba(255,255,255,0.2)',
          'border-radius:12px',
          'padding:10px 18px',
          'box-shadow:0 14px 32px rgba(0,0,0,0.32)',
          'font-family:"DM Sans",system-ui,-apple-system,sans-serif',
          'z-index:2147483647',
          'display:flex',
          'align-items:center',
          'gap:10px',
          'pointer-events:none',
        ].join(';');

        const badgeEl = document.createElement('span');
        badgeEl.id = 'bm-cap-badge';
        badgeEl.style.cssText = [
          'background:#EA580C',
          'color:#FFFFFF',
          'font-size:11px',
          'font-weight:700',
          'letter-spacing:0.05em',
          'text-transform:uppercase',
          'padding:3px 8px',
          'border-radius:999px',
          'white-space:nowrap',
          'flex-shrink:0',
        ].join(';');

        const textEl = document.createElement('span');
        textEl.id = 'bm-cap-text';
        textEl.style.cssText = [
          'font-size:14px',
          'font-weight:500',
          'line-height:1.35',
          'color:#F9F8F6',
        ].join(';');

        bar.appendChild(badgeEl);
        bar.appendChild(textEl);
        document.body.appendChild(bar);
      }

      const b = document.getElementById('bm-cap-badge');
      const t = document.getElementById('bm-cap-text');
      if (b) b.textContent = badge || 'BESIDEMALL';
      if (t) t.textContent = text || '';
      bar.style.display = text ? 'flex' : 'none';
    };

    window.__bmSetCaption = (badge, text) => {
      try {
        window.sessionStorage.setItem('bm_cap_badge', badge || '');
        window.sessionStorage.setItem('bm_cap_text', text || '');
      } catch {
        // ignore storage errors
      }
      render(badge, text);
    };

    const restore = () => {
      try {
        const b = window.sessionStorage.getItem('bm_cap_badge') || '';
        const t = window.sessionStorage.getItem('bm_cap_text') || '';
        if (t) render(b, t);
      } catch {
        // ignore
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', restore);
    } else {
      restore();
    }
  });
}

async function setCaption(page, tracker, badge, en, pidgin) {
  const nowSec = (Date.now() - tracker.startedAt) / 1000;
  if (tracker.cues.length > 0) {
    tracker.cues[tracker.cues.length - 1].end = nowSec;
  }
  tracker.cues.push({
    start: nowSec,
    end: nowSec + 3.5,
    en,
    pidgin,
  });

  await page.evaluate(
    ({ b, txt }) => {
      if (typeof window.__bmSetCaption === 'function') {
        window.__bmSetCaption(b, txt);
      }
    },
    { b: badge, txt: en }
  );
}

const ROLE_MASTERS = [
  {
    slug: '01-client-complete-journey',
    title: 'Client Master Guide: Shop, KG Basket, Lock & Pay, Group Pool, Gift Drop & Pay For Me',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Client · 01 Storefront',
        'Browse vetted Nigerian foodstuff staples cleanly across all 36 states and the FCT.',
        'Browse clean Nigerian foodstuff staples across all 36 states plus Abuja.'
      );
      await sleep(1800);
      await page.mouse.wheel(0, 360);
      await sleep(1100);
      await page.selectOption('select[aria-label="Select delivery state"]', 'Enugu');
      await sleep(1000);

      await page.goto(`${BASE_URL}/catalog/stone-free-parboiled-local-rice-25kg`, {
        waitUntil: 'networkidle',
      });
      await setCaption(
        page,
        tracker,
        'Client · 02 KG & Reviews',
        'Inspect sealed bag weight in kg, shopper photo reviews, and toggle custom kilogram orders.',
        'Check sealed bag kg weight, real buyer reviews, or choose your own custom kg.'
      );
      await sleep(1400);
      const customCheck = page.locator('text=Order by custom kg');
      if (await customCheck.count()) {
        await customCheck.click();
        await sleep(900);
      }
      await page.locator('button:has-text("Add to Basket")').click();
      await sleep(900);
      await page.locator('header button:has-text("kg")').first().click();
      await setCaption(
        page,
        tracker,
        'Client · 03 Basket & Fleet',
        'Total basket weight calculates delivery fee and auto-selects Bike vs Car/Van transport.',
        'Basket calculate total kg weight, delivery fee, and bike or van carrier sharp sharp.'
      );
      await sleep(1700);
      const closeCartBtn = page.locator('button[aria-label="Close basket drawer"]');
      if (await closeCartBtn.count()) {
        await closeCartBtn.click();
        await sleep(500);
      }

      await page.goto(`${BASE_URL}/store/agrobridge-mills-abuja`, {
        waitUntil: 'networkidle',
      });
      await setCaption(
        page,
        tracker,
        'Client · 04 Store Link',
        'Open any verified supplier shareable store link to check neatness, quality & timeliness scores.',
        'Open supplier personal store link to verify quality, neatness and timely rating.'
      );
      await sleep(1600);

      await page.goto(`${BASE_URL}/account`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Client · 05 Lock & Pay',
        'Track Lock & Pay 50% deposit plans, 7–10 day balance windows, and verified Escrow releases.',
        'Monitor Lock and Pay 50% deposit and remaining balance window inside your wallet.'
      );
      await sleep(1900);

      await page.goto(`${BASE_URL}/group/BM-POOL-9012`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Client · 06 Buy Together',
        'Join a 3-axis Group Pool: split bills or creator-pays-all, and shared or individual addresses.',
        'Join Buy Together pool: choose split payment or shared estate gate delivery.'
      );
      await sleep(1500);
      await page.mouse.wheel(0, 300);
      await sleep(900);
      await page.locator('button:has-text("Claim & Pay My Slot")').click();
      await sleep(1500);

      await page.goto(`${BASE_URL}/gift/BM-GIFT-3310`, { waitUntil: 'networkidle' });
      const giftBodyText = await page.locator('main').innerText();
      if (giftBodyText.includes('₦')) {
        throw new Error('QA Gate 3 Failed: Currency symbol leaked on /gift/BM-GIFT-3310');
      }
      await setCaption(
        page,
        tracker,
        'Client · 07 Gift Drop',
        'Surprise Gift Claim reveals your gift hamper with ZERO naira prices exposed to the recipient.',
        'Surprise Gift receiver go read note claim food package without seeing price at all.'
      );
      await page.fill('input[placeholder="Recipient full name"]', 'Ngozi Okafor');
      await page.fill('input[placeholder="Recipient active phone number"]', '08031234567');
      await page.fill('input[placeholder="City / Area"]', 'Wuse II');
      await page.fill('textarea[placeholder*="Full street address"]', '14 Aminu Kano Crescent');
      await sleep(900);
      await page.locator('button:has-text("Confirm & Claim Gift Delivery")').click();
      await sleep(1500);

      await page.goto(`${BASE_URL}/pay-for-me/BM-PFM-4109`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Client · 08 Pay For Me',
        'Share a Pay For Me cart link so family, friends, or diaspora sponsors settle the transfer.',
        'Send Pay For Me link give sponsor or diaspora family to settle transfer clean.'
      );
      await sleep(1800);
    },
  },
  {
    slug: '02-vendor-and-rider-complete-journey',
    title: 'Vendor & Rider Master Guide: Store Link, KG Weigh-In, Price Review, Wave Dispatch & PIN Handoff',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/store/agrobridge-mills-abuja`, {
        waitUntil: 'networkidle',
      });
      await setCaption(
        page,
        tracker,
        'Vendor · 01 Storefront',
        'Every vetted vendor gets a custom /store/:slug URL showing live catalog & 4-factor rating.',
        'Every approved supplier get shareable storefront link plus 4-factor scorecard.'
      );
      await sleep(1600);

      await page.goto(`${BASE_URL}/vendor`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Vendor · 02 KG Weigh-In',
        'Vendors enter measured digital scale weight, snap sealed pouch photo, and trigger Auto-Dispatch.',
        'Vendor enter scale kg weight, upload sealed nylon photo, then ping riders.'
      );
      await sleep(1400);
      const readyBtn = page.locator('button:has-text("Ready for Pickup")').first();
      if (await readyBtn.count()) {
        await readyBtn.click();
        await sleep(1500);
      }

      await page.mouse.wheel(0, 320);
      await setCaption(
        page,
        tracker,
        'Vendor · 03 Price Review',
        'Submit new Solo or Pool naira prices directly into Owner Price Review Queue awaiting approval.',
        'Vendor fit send new product price straight go Owner Price Review queue.'
      );
      await sleep(1300);
      const submitPriceBtn = page.locator('button:has-text("Submit for Admin Approval")');
      if (await submitPriceBtn.count()) {
        await submitPriceBtn.click();
        await sleep(1400);
      }

      await page.goto(`${BASE_URL}/rider`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Rider · 04 Wave Dispatch',
        'Delivery Agents see Wave-1 jobs auto-matched to Bike vs Van weight limits plus 5-factor scorecard.',
        'Rider see Wave-1 delivery jobs wey match their vehicle capacity plus scorecard.'
      );
      await sleep(1500);
      const acceptBtn = page.locator('button:has-text("Accept Pickup")').first();
      if (await acceptBtn.count()) {
        await acceptBtn.click();
        await sleep(1400);
      }

      await page.mouse.wheel(0, 380);
      await setCaption(
        page,
        tracker,
        'Rider · 05 PIN & Queries',
        'Confirm pickup via 4-digit Vendor Handover Code, chat live, complete drop PIN, or answer Queries.',
        'Collect 4-digit vendor handover code, chat live, deliver with customer PIN, or reply Queries.'
      );
      await sleep(1800);
    },
  },
  {
    slug: '03-admin-command-center-complete',
    title: 'Admin Command Center Master: KPIs, CRM Overrides, Messaging, Email Studio, Logistics, Settings & Audit',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 01 Executive KPIs',
        'Unified Command Center tracks GMV, Lock & Pay exposure, fleet SLA, Resend quota, and open queues.',
        'Admin overview show total sales, Lock and Pay balances, fleet health, and action queues.'
      );
      await sleep(1900);

      await page.goto(`${BASE_URL}/admin/crm`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 02 CRM & Overrides',
        'Inspect buyers, adjust VIP/Watchlist tiers, and set Per-Client Lock & Pay deposits & windows.',
        'Check buyer CRM, switch trust tiers, and set custom Lock and Pay days per client.'
      );
      await sleep(1400);
      const editLockBtn = page.locator('button:has-text("Edit Lock & Pay")').first();
      if (await editLockBtn.count()) {
        await editLockBtn.click();
        await sleep(1300);
        await page.locator('button:has-text("Save Client Terms")').click();
        await sleep(1100);
      }
      await page.locator('button:has-text("Vendors")').first().click();
      await sleep(1300);

      await page.goto(`${BASE_URL}/admin/messages`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 03 Alerts & Inbox',
        'Send targeted in-app or email alerts to Vendors/Clients/Riders and reply in two-way support threads.',
        'Send direct alerts give vendors or buyers, and reply live inside two-way inbox.'
      );
      await page.fill(
        'input[placeholder*="Sealed Pouch"]',
        'Friday Sealed Sack Weight & Photo Check'
      );
      await page.fill(
        'textarea[placeholder*="Write concise instructions"]',
        'Please weigh all 25kg grain sacks cleanly before clicking Ready for Pickup.'
      );
      await sleep(900);
      await page.locator('button:has-text("Dispatch Notification")').click();
      await sleep(1400);

      await page.goto(`${BASE_URL}/admin/marketing`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 04 Email Marketing',
        'Segment subscribers, preview responsive emails live, and broadcast via Resend 100/day free tier.',
        'Select audience segment, check email preview, and send campaign via Resend free quota.'
      );
      await sleep(1300);
      const sendBroadcastBtn = page.locator('button:has-text("Send Broadcast")');
      if (await sendBroadcastBtn.count()) {
        await sendBroadcastBtn.click();
        await sleep(1600);
      }

      await page.goto(`${BASE_URL}/admin/payments`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 05 Bank Verification',
        'Match corporate transfer BM-PAY references to unlock Lock & Pay holds and Escrow orders.',
        'Verify customer transfer references to release Lock and Pay holds and orders.'
      );
      await sleep(1500);

      await page.goto(`${BASE_URL}/admin/logistics`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 06 Fleet & Disputes',
        'Audit Vendor vs Rider delays, adjudicate formal Queries, and choose who pays return shipping.',
        'Monitor vendor vs rider speed, judge queries, and choose who go pay return shipping.'
      );
      await sleep(1600);

      await page.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 07 Owner Controls',
        'Edit Lock & Pay rules, commission, return shipping defaults, approve prices & launch ads.',
        'Owner fit change deposit percent, approve vendor prices, and publish platform ads.'
      );
      await sleep(1200);
      await page.locator('button:has-text("Price Review Queue")').click();
      await sleep(1000);
      const approvePriceBtn = page.locator('button:has-text("Approve Price")').first();
      if (await approvePriceBtn.count()) {
        await approvePriceBtn.click();
        await sleep(1000);
      }
      await page.locator('button:has-text("Platform Ads Manager")').click();
      await sleep(1000);

      await page.goto(`${BASE_URL}/admin/security`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Admin · 08 RBAC & Audit',
        'Assign multi-role staff clearances and review the immutable Admin Audit Log for every change.',
        'Manage staff RBAC permissions and check audit trail for every admin action.'
      );
      await sleep(1900);
    },
  },
];

const QUICK_EPISODES = [
  {
    slug: '01-foodstuff-storefront-and-kg-basket',
    title: 'Episode 1: Foodstuff Storefront, State Zones & KG Basket',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Episode 1 · Storefront',
        'Select your delivery state across Nigeria and add sealed bags or custom kilograms.',
        'Pick your state across Nigeria and add foodstuff by sealed pack or custom kg.'
      );
      await sleep(1300);
      await page.selectOption('select[aria-label="Select delivery state"]', 'Enugu');
      await sleep(900);
      await page.goto(`${BASE_URL}/catalog/stone-free-parboiled-local-rice-25kg`, {
        waitUntil: 'networkidle',
      });
      const customCheck = page.locator('text=Order by custom kg');
      if (await customCheck.count()) await customCheck.click();
      await sleep(800);
      await page.locator('button:has-text("Add to Basket")').click();
      await sleep(800);
      await page.locator('header button:has-text("kg")').first().click();
      await sleep(1600);
    },
  },
  {
    slug: '02-three-axis-buy-together-pool',
    title: 'Episode 2: 3-Axis Buy Together & Estate Drop Pool',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/group/BM-POOL-9012`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Episode 2 · Buy Together',
        'Configure split-pay or host-pays-all, and shared drop or individual delivery addresses.',
        'Split payment or make creator pay all, with shared gate or individual address drop.'
      );
      await sleep(1400);
      await page.mouse.wheel(0, 320);
      await sleep(900);
      await page.locator('button:has-text("Claim & Pay My Slot")').click();
      await sleep(1600);
    },
  },
  {
    slug: '03-gift-drop-claim-and-pay-for-me',
    title: 'Episode 3: Price-Hidden Gift Claim & Pay For Me Links',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/gift/BM-GIFT-3310`, { waitUntil: 'networkidle' });
      const bodyText = await page.locator('main').innerText();
      if (bodyText.includes('₦')) {
        throw new Error('QA Gate 3 Failed: Currency symbol leaked on /gift/BM-GIFT-3310');
      }
      await setCaption(
        page,
        tracker,
        'Episode 3 · Gift & Sponsor',
        'Surprise Gift Claim hides all naira prices while Pay For Me lets sponsors pay remotely.',
        'Gift receiver no go see price at all, or send Pay For Me link give sponsor.'
      );
      await page.fill('input[placeholder="Recipient full name"]', 'Ngozi Okafor');
      await page.fill('input[placeholder="Recipient active phone number"]', '08031234567');
      await page.fill('input[placeholder="City / Area"]', 'Wuse II');
      await page.fill('textarea[placeholder*="Full street address"]', '14 Aminu Kano Crescent');
      await sleep(900);
      await page.locator('button:has-text("Confirm & Claim Gift Delivery")').click();
      await sleep(1200);
      await page.goto(`${BASE_URL}/pay-for-me/BM-PFM-4109`, { waitUntil: 'networkidle' });
      await sleep(1400);
    },
  },
  {
    slug: '04-vendor-store-link-and-portal',
    title: 'Episode 4: Shareable Vendor Storefront & Pre-Dispatch Scale Proof',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/store/agrobridge-mills-abuja`, {
        waitUntil: 'networkidle',
      });
      await setCaption(
        page,
        tracker,
        'Episode 4 · Vendor Flow',
        'Verified vendors share custom store links, weigh sealed food bags, and trigger dispatch.',
        'Approved supplier share store link, weigh sealed bag on scale, and ping riders.'
      );
      await sleep(1300);
      await page.goto(`${BASE_URL}/vendor`, { waitUntil: 'networkidle' });
      await sleep(1100);
      const readyBtn = page.locator('button:has-text("Ready for Pickup")').first();
      if (await readyBtn.count()) {
        await readyBtn.click();
        await sleep(1400);
      }
    },
  },
  {
    slug: '05-rider-auto-dispatch-and-handoff',
    title: 'Episode 5: Rider Auto-Dispatch Wave & 2-Way PIN Handoff',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/rider`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Episode 5 · Rider Flow',
        'Riders claim vehicle-matched Wave-1 orders and confirm 4-digit vendor/recipient codes.',
        'Riders accept Wave-1 pickups and verify 4-digit handover and delivery PINs.'
      );
      await sleep(1300);
      const acceptBtn = page.locator('button:has-text("Accept Pickup")').first();
      if (await acceptBtn.count()) {
        await acceptBtn.click();
        await sleep(1200);
      }
      await page.mouse.wheel(0, 340);
      await sleep(1300);
    },
  },
  {
    slug: '06-admin-command-center-overview',
    title: 'Episode 6: Admin Command Center, CRM Messaging, Marketing & Policies',
    run: async (page, tracker) => {
      await page.goto(`${BASE_URL}/admin`, { waitUntil: 'networkidle' });
      await setCaption(
        page,
        tracker,
        'Episode 6 · Admin Ops',
        'Control CRM Lock & Pay overrides, notifications, Resend campaigns, disputes & owner rules.',
        'Manage client Lock and Pay overrides, alerts, Resend emails, disputes and settings.'
      );
      await sleep(1400);
      await page.goto(`${BASE_URL}/admin/messages`, { waitUntil: 'networkidle' });
      await sleep(1200);
      await page.goto(`${BASE_URL}/admin/marketing`, { waitUntil: 'networkidle' });
      await sleep(1200);
      await page.goto(`${BASE_URL}/admin/settings`, { waitUntil: 'networkidle' });
      await sleep(1400);
    },
  },
];

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(300);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

function convertToMp4(webmPath, mp4Path) {
  execFileSync(
    ffmpegPath,
    [
      '-y',
      '-i',
      webmPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      mp4Path,
    ],
    { stdio: 'ignore' }
  );
}

function concatMaster16x9(inputPaths, outputMp4Path) {
  const args = ['-y'];
  inputPaths.forEach((p) => {
    args.push('-i', p);
  });
  const inputsFilter = inputPaths.map((_, idx) => `[${idx}:v]`).join('');
  args.push(
    '-filter_complex',
    `${inputsFilter}concat=n=${inputPaths.length}:v=1:a=0[outv]`,
    '-map',
    '[outv]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outputMp4Path
  );
  execFileSync(ffmpegPath, args, { stdio: 'ignore' });
}

async function recordVariant(browser, item, outDir, variantName, viewport) {
  const capDir = path.join(TMP_DIR, `${item.slug}-${variantName}`);
  fs.mkdirSync(capDir, { recursive: true });

  const context = await browser.newContext({
    viewport,
    recordVideo: { dir: capDir, size: viewport },
  });
  await attachCaptionEngine(context);

  const page = await context.newPage();
  const video = page.video();
  const tracker = { startedAt: Date.now(), cues: [] };

  await item.run(page, tracker);

  const finalSec = (Date.now() - tracker.startedAt) / 1000;
  if (tracker.cues.length > 0) {
    tracker.cues[tracker.cues.length - 1].end = finalSec;
  }

  await context.close();

  const webmPath = await video.path();
  const mp4Path = path.join(outDir, `footage-${variantName}.mp4`);
  convertToMp4(webmPath, mp4Path);

  return { mp4Path, cues: tracker.cues, durationSec: finalSec };
}

async function main() {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Chrome executable not found at ${CHROME_PATH}`);
  }
  if (!ffmpegPath) {
    throw new Error('ffmpeg-static binary missing');
  }

  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(MASTER_DIR, { recursive: true });
  fs.mkdirSync(EPISODES_DIR, { recursive: true });

  const server = spawn(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
      'preview',
      '--port',
      String(PREVIEW_PORT),
      '--strictPort',
      '--host',
      '127.0.0.1',
    ],
    { cwd: ROOT, stdio: 'ignore' }
  );

  try {
    await waitForServer(BASE_URL);
    const browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-gpu'],
    });

    const readmeLines = [
      '# BesideMall Complete Video Library (Burned-In Captions)',
      '',
      'All recordings run offline against the compiled Vite build inside headless Chrome with live burned-in on-screen captions and zero real PII. Stored strictly inside `private_docs/` (excluded from Git via `.gitignore`).',
      '',
      '## Full Platform Master Video (Client + Vendor/Rider + Admin Combined)',
      '- `master/00-besidemall-full-platform-all-actions-16x9.mp4` (`1280x720` full walkthrough across every user, vendor, rider, and admin action)',
      '- `master/00-besidemall-full-platform-all-actions-captions.srt`',
      '',
      '## Role Complete Master Videos (16x9 + 9x16 + SRT + Scripts)',
      '| # | Role Master | Folder |',
      '| --- | --- | --- |',
    ];

    const master16x9Paths = [];
    const combinedCues = [];
    let offsetSec = 0;

    for (let i = 0; i < ROLE_MASTERS.length; i += 1) {
      const m = ROLE_MASTERS[i];
      const outDir = path.join(MASTER_DIR, m.slug);
      fs.mkdirSync(outDir, { recursive: true });

      console.log(`Recording Master ${m.slug} (9x16 & 16x9 with burned-in captions)...`);
      await recordVariant(browser, m, outDir, '9x16', { width: 430, height: 764 });
      const res16x9 = await recordVariant(browser, m, outDir, '16x9', {
        width: 1280,
        height: 720,
      });

      writeScripts(outDir, m.title, res16x9.cues);
      master16x9Paths.push(res16x9.mp4Path);

      res16x9.cues.forEach((cue) => {
        combinedCues.push({
          start: offsetSec + cue.start,
          end: offsetSec + cue.end,
          en: cue.en,
          pidgin: cue.pidgin,
        });
      });
      offsetSec += res16x9.durationSec;

      readmeLines.push(`| ${i + 1} | ${m.title} | \`master/${m.slug}/\` |`);
    }

    console.log('Concatenating 00-besidemall-full-platform-all-actions-16x9.mp4...');
    const combinedMp4 = path.join(
      MASTER_DIR,
      '00-besidemall-full-platform-all-actions-16x9.mp4'
    );
    concatMaster16x9(master16x9Paths, combinedMp4);
    let combinedSrt = '';
    combinedCues.forEach((cue, idx) => {
      combinedSrt += `${idx + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.en}\n\n`;
    });
    fs.writeFileSync(
      path.join(MASTER_DIR, '00-besidemall-full-platform-all-actions-captions.srt'),
      combinedSrt,
      'utf8'
    );

    readmeLines.push(
      '',
      '## Focused Feature Episodes (16x9 + 9x16 + SRT + Scripts)',
      '| # | Episode | Folder |',
      '| --- | --- | --- |'
    );

    for (let i = 0; i < QUICK_EPISODES.length; i += 1) {
      const ep = QUICK_EPISODES[i];
      const epDir = path.join(EPISODES_DIR, ep.slug);
      fs.mkdirSync(epDir, { recursive: true });

      console.log(`Recording Episode ${ep.slug} (9x16 & 16x9 with burned-in captions)...`);
      await recordVariant(browser, ep, epDir, '9x16', { width: 430, height: 764 });
      const res16x9 = await recordVariant(browser, ep, epDir, '16x9', {
        width: 1280,
        height: 720,
      });
      writeScripts(epDir, ep.title, res16x9.cues);

      readmeLines.push(`| ${i + 1} | ${ep.title} | \`episodes/${ep.slug}/\` |`);
    }

    fs.writeFileSync(path.join(OUT_ROOT, 'README.md'), readmeLines.join('\n') + '\n', 'utf8');
    await browser.close();
  } finally {
    server.kill();
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  }

  console.log(
    'Complete BesideMall video suite ready: 1 combined full-platform master + 3 role masters (6 MP4s) + 6 feature episodes (12 MP4s) + burned-in captions & scripts.'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
