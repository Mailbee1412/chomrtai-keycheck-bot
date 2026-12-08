import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.SHOP_DATA_DIR) {
  process.env.SHOP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-test-'));
}
process.env.DISCORD_TOKEN = 'test';
process.env.DISCORD_CLIENT_ID = 'test';
process.env.SHOP_CHANNEL_ID = 'ch-shop';
process.env.SHOP_CATEGORY_ID = 'cat-shop';
process.env.SHOP_ORDER_LOG_CHANNEL_ID = 'ch-log';
process.env.SUPPORT_FORM_STAFF_ROLE_IDS = 'role-staff';
process.env.SHOP_STAFF_ROLE_IDS = '';
process.env.DOTENV_CONFIG_PATH = path.join(os.tmpdir(), 'chomrtai-no-env');

const calls = [];
const mkReply = (name) => async (p) => {
  calls.push([name, p]);
};

function shopChannel() {
  return {
    id: 'ch-shop',
    parentId: 'cat-shop',
    guild: { iconURL: () => 'https://cdn.example/icon.png' },
    isTextBased: () => true,
    isThread: () => false,
    send: async (p) => calls.push(['send', p]),
  };
}

function guild() {
  return {
    id: 'g1',
    roles: { everyone: { id: 'role-everyone' } },
    channels: {
      create: async (opts) => {
        calls.push(['channelCreate', opts]);
        return {
          id: 'ch-room',
          send: async (p) => calls.push(['roomSend', p]),
        };
      },
    },
  };
}

function client() {
  return {
    channels: {
      fetch: async (id) => {
        calls.push(['fetch', id]);
        if (id === 'ch-shop') return shopChannel();
        if (id === 'ch-log') return { id, send: async (p) => calls.push(['logSend', p]) };
        if (String(id).startsWith('ch-room')) return { id, delete: async (reason) => calls.push(['channelDelete', id, reason]) };
        return { id, isTextBased: () => true, send: async (p) => calls.push(['send', p]) };
      },
    },
    users: { fetch: async () => ({ id: 'u1', tag: 'tester#1' }) },
    user: { id: 'bot1' },
  };
}

function baseInteraction(customId) {
  return {
    isButton: () => false,
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    customId,
    user: { id: 'u1', username: 'tester', tag: 'tester#1' },
    member: { id: 'u1', roles: { cache: { some: () => false } }, permissions: { has: () => false } },
    reply: mkReply('reply'),
    update: mkReply('update'),
    deferUpdate: mkReply('deferUpdate'),
    deferReply: mkReply('deferReply'),
    editReply: mkReply('editReply'),
    client: client(),
    guild: guild(),
  };
}

function buttonInteraction(customId) {
  const i = baseInteraction(customId);
  i.isButton = () => true;
  return i;
}

function selectInteraction(customId, values) {
  const i = baseInteraction(customId);
  i.isStringSelectMenu = () => true;
  i.values = values;
  return i;
}

function closeInteraction({ staff = false, manageChannels = false, administrator = false, failDelete = false } = {}) {
  const i = buttonInteraction('shop:close');
  i.channelId = 'ch-room';
  i.member = {
    id: 'u1',
    roles: { cache: { some: (fn) => (staff ? fn({ id: 'role-staff' }) : false) } },
    permissions: {
      // 8n = Administrator, 16n = ManageChannels (เหมือน PermissionFlagsBits)
      has: (flag) => (flag === 8n ? administrator : flag === 16n ? manageChannels : false),
    },
  };
  i.channel = {
    id: 'ch-room',
    permissionOverwrites: {
      cache: new Map([
        ['role-everyone', { id: 'role-everyone', type: 0 }],
        ['u1', { id: 'u1', type: 1 }],
        ['role-staff', { id: 'role-staff', type: 0 }],
      ]),
    },
    delete: async (reason) => {
      if (failDelete) throw new Error('Missing Permissions');
      calls.push(['channelDelete', 'ch-room', reason]);
    },
  };
  return i;
}

function requestCloseInteraction({ staff = false, administrator = false, sendFails = false } = {}) {
  const i = buttonInteraction('shop:requestClose');
  i.channelId = 'ch-request';
  i.member = {
    id: 'u1',
    roles: { cache: { some: (fn) => (staff ? fn({ id: 'role-staff' }) : false) } },
    permissions: { has: (flag) => (flag === 8n ? administrator : false) },
  };
  i.channel = {
    id: 'ch-request',
    send: async (p) => {
      if (sendFails) throw new Error('Missing Access');
      calls.push(['roomSend', p]);
    },
  };
  return i;
}

function slipButtonInteraction() {
  const i = buttonInteraction('shop:slip');
  i.showModal = async (m) => calls.push(['showModal', m]);
  return i;
}

let slipSeq = 0;
const slipUrl = (url) => url || `https://cdn.example/slip-${++slipSeq}.png`;

function slipSubmitInteraction(amount, quantity = '', roomId = 'ch-room', url = null) {
  const i = baseInteraction('shop:slipModal');
  i.isModalSubmit = () => true;
  i.fields = {
    getTextInputValue: (id) => (id === 'amount' ? amount : id === 'quantity' ? quantity : ''),
    getUploadedFiles: () => new Map([['s1', { url: slipUrl(url), name: 'slip.png' }]]),
  };
  i.channel = { id: roomId, send: async (p) => calls.push(['roomSlipSend', p]) };
  return i;
}

function slipSelectInteraction(quantityValue, amount, roomId = 'ch-room', url = null) {
  const i = baseInteraction('shop:slipModal');
  i.isModalSubmit = () => true;
  i.fields = {
    getStringSelectValues: (id) => (id === 'quantity' ? [String(quantityValue)] : []),
    getTextInputValue: (id) => (id === 'amount' ? amount : ''),
    getUploadedFiles: () => new Map([['s1', { url: slipUrl(url), name: 'slip.png' }]]),
  };
  i.channel = { id: roomId, send: async (p) => calls.push(['roomSlipSend', p]) };
  return i;
}

let failed = 0;
const check = (n, c, e = '') => {
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' -> ' + e : ''}`);
  if (!c) failed++;
};

const store = await import('../src/features/shop/store.js');
const { buildProductSelect, buildRoomButtons, buildSlipModal, buildPackageOptions } = await import('../src/features/shop/ui.js');
const {
  handleShopInteraction,
  postShopPanel,
  postDailySummary,
  postPeriodSummary,
  weekRange,
  monthRange,
  weekAnchorForSendDay,
  msUntilNextDailyTime,
  msUntilNextWeeklyTime,
  msUntilNextMonthlyTime,
  msUntilNextMonthStartTime,
  isEarlySummaryTime,
  saveLocalCopies,
  parseWeekday,
} = await import('../src/features/shop/handler.js');
const {
  buildServiceRoomContent,
  buildDailySummaryEmbed,
  buildDailySummaryCsv,
  buildOrderListEmbeds,
  slipCheckStatus,
  parseThaiDateTime,
  formatDateTime,
} = await import('../src/features/shop/embeds.js');
const { buildDailySummaryXlsx } = await import('../src/features/shop/xlsx.js');
const {
  SUMMARY_COMMAND_NAME,
  normalizeSummaryDayKey,
  handleSummaryCommand,
} = await import('../src/features/shop/summaryCommand.js');
const {
  AUDIT_COMMAND_NAME,
  normalizeAuditDayKey,
  analyzeOrders,
  buildAuditEmbed,
  handleAuditCommand,
} = await import('../src/features/shop/auditCommand.js');
const { DATA_DIR } = await import('../src/config.js');

// ---------- store ----------
store.ensureSeeded();
const products = store.listProducts({ onlyEnabled: true });
const topProducts = store.listTopProducts({ onlyEnabled: true });
check('มีบริการเริ่มต้น 9 รายการ (5 หลัก + 4 คีย์ย่อย)', products.length === 9, String(products.length));
check('มีบริการระดับบนสุด 5 รายการ', topProducts.length === 5, String(topProducts.length));
check('ดึงบริการด้วย id ได้', store.getProduct('api-key')?.name === '🔑 ◦ API Key', String(store.getProduct('api-key')?.name));
check('Api key เป็นกลุ่มที่มี 4 ตัวเลือกย่อย', store.getChildren('api-key').length === 4, String(store.getChildren('api-key').length));
check('Commission Bot เปลี่ยนชื่อเป็น Sillytarvern', store.getProduct('commission-bot')?.name === '🧸 ◦ Commission Bot Sillytarvern', String(store.getProduct('commission-bot')?.name));
check('Commission Bot ไม่ใช่กลุ่มย่อยอีกต่อไป', store.getProduct('commission-bot')?.type === 'bot', String(store.getProduct('commission-bot')?.type));
check('Commission Bot ไม่มีตัวเลือกย่อย', store.getChildren('commission-bot').length === 0, String(store.getChildren('commission-bot').length));
check('ไม่มีบริการย่อย commission-bot-1..4 แล้ว', ['commission-bot-1','commission-bot-2','commission-bot-3','commission-bot-4'].every((id) => !store.getProduct(id)));
check('ตัวเลือกย่อยอ้าง parent', ['api-key-long-island', 'api-key-margarita', 'api-key-angel-shot', 'api-key-cosmo'].every((id) => store.getProduct(id)?.parent === 'api-key'));
check('ไม่มีสินค้าที่ถูกลบ (Midnight Kiss)', !store.getProduct('api-key-midnight-kiss'), String(store.getProduct('api-key-midnight-kiss')?.name));

// migration เก่าที่เคยเติมสินค้าซึ่งถูกลบไปแล้ว ต้องไม่ทำให้สินค้ากลับมา
const productsPath = path.join(process.env.SHOP_DATA_DIR, 'shop-products.json');
const migrationsPath = path.join(process.env.SHOP_DATA_DIR, 'shop-migrations.json');
fs.writeFileSync(productsPath, JSON.stringify(products.filter((p) => p.id !== 'api-key-midnight-kiss')));
fs.writeFileSync(migrationsPath, JSON.stringify([]));
store.ensureSeeded();
check('สินค้าที่ถูกลบไม่กลับมาหลัง ensureSeeded', !store.getProduct('api-key-midnight-kiss'));
const seedCount = store.readProducts().length;
store.ensureSeeded();
check('migration ไม่เพิ่มซ้ำ', store.readProducts().length === seedCount, String(store.readProducts().length));
check('มีบริการครบตามหมวด', ['theme', 'nitro-boost', 'commission-bot', 'inquiry'].every((id) => store.getProduct(id)));
check('ไม่มีหมวด Email สำหรับ Vertex', !store.getProduct('vertex-email'), String(store.getProduct('vertex-email')?.name));
check('มีตัวเลือกสอบถามเพิ่มเติม', store.getProduct('inquiry')?.name === '💬 ◦ สอบถามเพิ่มเติม', String(store.getProduct('inquiry')?.name));

// ---------- ui ----------
const sel = buildProductSelect(topProducts).toJSON();
check('เมนูเลือกบริการอยู่ใน action row', sel.type === 1 && sel.components?.[0]?.type === 3, JSON.stringify(sel.type));
check('เมนูหลักมี 5 ตัวเลือก', (sel.components[0].options?.length || 0) === 5, String(sel.components[0].options?.length));
check('option อ้าง product id', sel.components[0].options[0].value === 'api-key');
check('option ไม่บอกราคา', sel.components[0].options[0].description === undefined, String(sel.components[0].options[0].description));
const subSel = buildProductSelect(store.getChildren('api-key'), 'เลือกประเภท').toJSON();
check('เมนูย่อย Api key มี 4 ตัวเลือก', (subSel.components[0].options?.length || 0) === 4, String(subSel.components[0].options?.length));
const firstLabel = String(sel.components[0].options[0].label);
check('ชื่อบริการใช้จุด ◦ คั่น (ไม่มีจุดนำหน้า)', firstLabel.includes(' ◦ ') && !firstLabel.startsWith('◦ '), firstLabel);
check('ข้อย่อยบริการใช้จุด ◦ เช่นกัน', String(subSel.components[0].options[0].label).includes(' ◦ '), String(subSel.components[0].options[0].label));

// ---------- ฟอร์มแนบสลิป: เมนูเลือกแพ็ก ----------
const pkgs = buildPackageOptions(store.getProduct('api-key-margarita'));
check('แพ็กสินค้าคีย์ 5 ระดับ (100–500 ข้อความ)', pkgs.length === 5 && pkgs[0].qty === 100 && pkgs[4].qty === 500, JSON.stringify(pkgs));
check('แพ็กราคาตรงเรต (39/100 → 39…195)', pkgs[0].price === 39 && pkgs[4].price === 195, JSON.stringify(pkgs.map((p) => p.price)));
check('ป้ายแพ็กบอกจำนวน+ราคา', pkgs[2].label.includes('300 ข้อความ') && pkgs[2].label.includes('117 ฿'), pkgs[2].label);
const slipModalJson = JSON.stringify(buildSlipModal(store.getProduct('api-key-margarita')).toJSON().components);
check('บริการมีเรต → ฟอร์มมีเมนูเลือกจำนวน', slipModalJson.includes('เลือกจำนวนที่ซื้อ') && slipModalJson.includes('quantity'), slipModalJson.slice(0, 120));
check('ฟอร์มแนบสลิปไม่มีช่องจำนวนเงิน', !slipModalJson.includes('จำนวนเงิน') && !slipModalJson.includes('amount'), slipModalJson.slice(0, 120));
const plainModalJson = JSON.stringify(buildSlipModal(store.getProduct('theme')).toJSON().components);
check('บริการไม่มีเรต → ฟอร์มใช้ช่องกรอกจำนวน', !plainModalJson.includes('เลือกจำนวนที่ซื้อ') && plainModalJson.includes('quantity') && !plainModalJson.includes('จำนวนเงิน'), plainModalJson.slice(0, 120));
check('บริการไม่มีเรต → ไม่มีแพ็ก', buildPackageOptions(store.getProduct('theme')).length === 0);
const hideQtyModalJson = JSON.stringify(
  buildSlipModal(store.getProduct('api-key-cosmo'), { hideQuantity: true }).toJSON().components,
);
check('ฟอร์มสลิปแบบ override: ซ่อนช่องจำนวน', !hideQtyModalJson.includes('quantity'), hideQtyModalJson.slice(0, 120));

// ---------- panel (embed การ์ดสี + โลโก้เซิร์ฟเวอร์, ไม่มีปุ่มเปิด/ปิดร้าน) ----------
calls.length = 0;
await postShopPanel(client());
const panel = calls.find((c) => c[0] === 'send');
check('โพสต์แผงร้านค้า', Boolean(panel), JSON.stringify(calls.map((c) => c[0])));
const panelEmbed = panel?.[1]?.embeds?.[0]?.toJSON?.() || {};
const panelDesc = panelEmbed.description || '';
check('แผงเป็นการ์ด embed', Boolean(panel?.[1]?.embeds?.length), JSON.stringify(Object.keys(panel?.[1] || {})));
check('การ์ดมีสี', typeof panelEmbed.color === 'number', String(panelEmbed.color));
check('การ์ดมีโลโก้เซิร์ฟเวอร์', Boolean(panelEmbed.thumbnail?.url), String(panelEmbed.thumbnail?.url));
check('การ์ดโชว์บริการหลัก (API Key)', panelDesc.includes('API Key') && panelDesc.includes('Theme') && panelDesc.includes('สอบถามเพิ่มเติม'), panelDesc.slice(0, 60));
check('การ์ดไม่โชว์ตัวเลือกย่อย', !panelDesc.includes('Long Island'), panelDesc.slice(0, 80));
check('การ์ดโชว์ชื่อบริการแบบมีจุด ◦ คั่น', panelDesc.includes('🔑 ◦ API Key') && panelDesc.includes('💬 ◦ สอบถามเพิ่มเติม'), panelDesc.slice(0, 120));
check('การ์ดโชว์ชื่อ Commission Bot Sillytarvern', panelDesc.includes('Commission Bot Sillytarvern'), panelDesc.slice(0, 180));
check('การ์ดไม่บอกราคา', !panelDesc.includes('฿'));
const panelComp = JSON.stringify(panel?.[1]?.components || []);
check('แผงมีเมนูเลือกบริการบนแผงเลย', panelComp.includes('shop:product'));
check('แผงไม่มีปุ่มเปิดร้าน', !panelComp.includes('shop:open'));
check('แผงไม่มีปุ่มปิดร้าน', !panelComp.includes('shop:closeShop'));

// ---------- แบบ B: กด Api key → สร้างห้องทันที (ยังไม่ต้องเลือกประเภท) ----------
const ordersFilePath = path.join(process.env.SHOP_DATA_DIR, 'shop-room-orders.json');
const counterFilePath = path.join(process.env.SHOP_DATA_DIR, 'shop-counter.json');
calls.length = 0;
check('กด Api key สำเร็จ', (await handleShopInteraction(selectInteraction('shop:product', ['api-key']))) === true);
const apiGroupRoom = calls.find((c) => c[0] === 'channelCreate');
check('กด Api key สร้างห้องทันที (ไม่มีเมนูย่อย)', Boolean(apiGroupRoom), JSON.stringify(calls.map((c) => c[0])));
check('ชื่อห้อง API ใช้ชื่อย่อ api-key', /^order-\d{4}-api-key-tester$/.test(apiGroupRoom?.[1]?.name || ''), String(apiGroupRoom?.[1]?.name));
check('กด Api key ไม่มีเมนูให้เลือกประเภท', !calls.some((c) => c[0] === 'reply' && /เลือกประเภท/.test(JSON.stringify(c[1]))));
const apiGroupSend = calls.find((c) => c[0] === 'roomSend');
const apiGroupJson = JSON.stringify(apiGroupSend?.[1] || {});
check('ห้อง API ยังไม่แนบ QR/ปุ่มสลิป (รอตั้งราคา)', !apiGroupJson.includes('shop:slip') && !(apiGroupSend?.[1]?.files?.length || 0), apiGroupJson.slice(0, 120));
check('ห้อง API บอกให้รอทีมงานแจ้งราคา', /ราคา/.test(apiGroupSend?.[1]?.content || ''), (apiGroupSend?.[1]?.content || '').slice(0, 160));
check('ออเดอร์ API ถูกทำเครื่องหมายว่ารอระบุประเภท', store.getOrder('ch-room')?.pendingType === true);
// เคลียร์ออเดอร์/ตัวนับ เพื่อให้เทสต์ลำดับห้องด้านล่างเริ่มที่ 0001 เหมือนเดิม
fs.writeFileSync(ordersFilePath, '[]');
fs.writeFileSync(counterFilePath, JSON.stringify({ order: 0 }));


// ---------- เลือกประเภทย่อย → สร้างห้อง ----------
calls.length = 0;
check('เลือกประเภทย่อย สำเร็จ', (await handleShopInteraction(selectInteraction('shop:product', ['api-key-long-island']))) === true);
check('เลือกบริการไม่ทับแผง (ไม่ update)', !calls.some((c) => c[0] === 'update'), JSON.stringify(calls.map((c) => c[0])));
const roomCreate = calls.find((c) => c[0] === 'channelCreate');
check('สร้างช่องออเดอร์ส่วนตัว', Boolean(roomCreate) && roomCreate[1].type === 0, JSON.stringify(roomCreate?.[1]?.type));
check('ช่องออเดอร์อยู่ในหมวดที่กำหนด', roomCreate?.[1]?.parent === 'cat-shop', String(roomCreate?.[1]?.parent));
check(
  'ชื่อห้อง = order-<ลำดับ 4 หลัก>-<ชื่อย่อสินค้า>-<ผู้ใช้>',
  roomCreate?.[1]?.name === 'order-0001-long-island-tester',
  String(roomCreate?.[1]?.name),
);
const overwrites = roomCreate?.[1]?.permissionOverwrites || [];
const everyoneOw = overwrites.find((o) => o.id === 'role-everyone');
const buyerOw = overwrites.find((o) => o.id === 'u1');
const staffOw = overwrites.find((o) => o.id === 'role-staff');
check('ห้ามทุกคนมองเห็น', Boolean(everyoneOw) && everyoneOw.deny.length > 0);
check('อนุญาตผู้ซื้อเห็น', Boolean(buyerOw) && buyerOw.allow.length > 0);
check('อนุญาตทีมงานเห็น', Boolean(staffOw) && staffOw.allow.length > 0);
const roomSend = calls.find((c) => c[0] === 'roomSend');
const roomContent = roomSend?.[1]?.content || '';
check('โพสต์รายละเอียดในห้อง', roomContent.includes('Long Island') && roomContent.includes('วิธีชำระเงิน'), roomContent.slice(0, 80));
check('โพสต์มีคำอธิบายเฉพาะบริการ', roomContent.includes('คีย์ API โมเดล Gemini Pro / Flash'));
check('โพสต์แนะนำให้แนบสลิป', roomContent.includes('แนบสลิป'));
check('โพสต์บอกราคาเป็นชุดแพ็ก (ไม่มีบรรทัดเรต)', roomContent.includes('✦ ราคา') && roomContent.includes('500 ข้อความ : 245 ฿') && !roomContent.includes('/ 100 ข้อความ'), roomContent.slice(0, 90));
check('โพสต์แท็กทีมงาน', roomContent.includes('<@&role-staff>'));
const roomBtn = JSON.stringify(roomSend?.[1]?.components || []);
check('ห้องมีปุ่มแจ้งปิดห้อง (ผู้ซื้อกดได้)', roomBtn.includes('shop:requestClose') && roomBtn.includes('แจ้งปิดห้อง'));
check('ห้องมีปุ่มปิดห้อง', roomBtn.includes('shop:close') && roomBtn.includes('ปิดห้อง'));
check('ห้องมีปุ่มแนบสลิป', roomBtn.includes('shop:slip') && roomBtn.includes('แนบสลิป'));
check('ตอบกลับพร้อมลิงก์ห้อง', calls.some((c) => c[0] === 'editReply' && /<#ch-room>/.test(JSON.stringify(c[1]))));
const recorded = store.listOrders({ openOnly: true });
check('บันทึกออเดอร์ในห้อง', recorded.length === 1 && recorded[0].roomId === 'ch-room', JSON.stringify(recorded));
check('ออเดอร์มีชื่อบริการ', recorded[0]?.productName === '🥃 ◦ Long Island [ Gemini Pro / Flash ]');
check('ออเดอร์เริ่มต้นยังไม่มียอด', recorded[0]?.amount === null);

// ---------- แนบสลิป ----------
calls.length = 0;
check('กดปุ่มแนบสลิป สำเร็จ', (await handleShopInteraction(slipButtonInteraction())) === true);
check('เปิดฟอร์มแนบสลิป', calls.some((c) => c[0] === 'showModal'));

calls.length = 0;
check('ส่งสลิป สำเร็จ', (await handleShopInteraction(slipSubmitInteraction('350'))) === true);
const slipPost = calls.find((c) => c[0] === 'logSend');
check('ส่งบันทึกสลิปเข้า log ทีมงาน', Boolean(slipPost), JSON.stringify(calls.map((c) => c[0])));
check('ไม่โพสต์สลิปในห้องลูกค้า', !calls.some((c) => c[0] === 'roomSlipSend'));
check('ข้อความสลิปมียอด', /350/.test(slipPost?.[1]?.content || ''));
check('แนบไฟล์สลิป', (slipPost?.[1]?.files?.length || 0) === 1);
check('บันทึกยอดจากสลิปในออเดอร์', store.getOrder('ch-room')?.amount === 350, JSON.stringify(store.getOrder('ch-room')));

calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['not-exist']));
check('บริการที่ไม่มีจริงถูกปฏิเสธ', calls.some((c) => c[0] === 'reply' && /ไม่พบบริการ/.test(JSON.stringify(c[1]))));

// ---------- close room ----------
// ---------- close room: ผู้ซื้อกดปิดไม่ได้ (เฉพาะทีมงาน) ----------
calls.length = 0;
check('ผู้ซื้อกดปิดห้อง → ถูกปฏิเสธ', (await handleShopInteraction(closeInteraction())) === true);
check('ผู้ซื้อกดปิดห้อง → ไม่ลบห้อง', !calls.some((c) => c[0] === 'channelDelete'), JSON.stringify(calls.map((c) => c[0])));
check(
  'ผู้ซื้อกดปิดห้อง → แจ้งเฉพาะทีมงาน',
  calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64 && /ทีมงาน/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('ผู้ซื้อกดปิดห้อง → ออเดอร์ยังเปิดอยู่', store.listOrders({ openOnly: true }).length === 1);

// ---------- close room: ทีมงานปิดได้ ----------
calls.length = 0;
check('ทีมงานกดปุ่มปิดห้อง สำเร็จ', (await handleShopInteraction(closeInteraction({ staff: true }))) === true);
const closeLog = calls.find((c) => c[0] === 'logSend');
const closeLogContent = closeLog?.[1]?.content || '';
check('แจ้งยอดไปช่อง log ตอนปิดห้อง', Boolean(closeLog) && /ปิดออเดอร์/.test(closeLogContent), JSON.stringify(calls.map((c) => c[0])));
check('แจ้งยอดจากสลิปครบ (ผู้ซื้อ/บริการ/ยอด/คนปิด)', closeLogContent.includes('<@u1>') && closeLogContent.includes('Long Island') && closeLogContent.includes('350') && closeLogContent.includes('ปิดโดย'));
check('แจ้งปิดออเดอร์บอกเลขที่ออเดอร์ (0001)', closeLogContent.includes('0001'), closeLogContent.slice(0, 200));
check('ลบห้องเมื่อปิด', calls.some((c) => c[0] === 'channelDelete' && c[1] === 'ch-room'), JSON.stringify(calls.map((c) => c[0])));
check('แจ้งผลปิดห้อง', calls.some((c) => c[0] === 'editReply' && /ปิดห้อง/.test(JSON.stringify(c[1]))));
check('มาร์กออเดอร์ว่าปิดแล้ว', store.listOrders({ openOnly: true }).length === 0);

// ---------- close room: แอดมิน (มีสิทธิ์ Administrator อย่างเดียว) ต้องปิดได้ ----------
calls.length = 0;
check(
  'แอดมิน (Administrator) ปิดห้องได้',
  (await handleShopInteraction(closeInteraction({ administrator: true }))) === true,
);
check(
  'แอดมิน (Administrator) → ลบห้องจริง',
  calls.some((c) => c[0] === 'channelDelete' && c[1] === 'ch-room'),
  JSON.stringify(calls.map((c) => c[0])),
);

// ---------- close room: ลบห้องไม่สำเร็จ ต้องแจ้งความจริง ไม่ใช่ขึ้นว่าสำเร็จ ----------
calls.length = 0;
check('ลบห้องไม่สำเร็จ → จัดการจบ', (await handleShopInteraction(closeInteraction({ staff: true, failDelete: true }))) === true);
check(
  'ลบห้องไม่สำเร็จ → ไม่ขึ้นว่าสำเร็จ',
  !calls.some((c) => c[0] === 'editReply' && /✅/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);
check(
  'ลบห้องไม่สำเร็จ → แจ้งเหตุผลให้ผู้ใช้',
  calls.some((c) => c[0] === 'editReply' && /ไม่สำเร็จ/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);

// ---------- close room: interaction.channel เป็น null (หลุด cache) ต้องยังลบได้ ----------
const nullChannel = closeInteraction({ staff: true });
nullChannel.channel = null;
calls.length = 0;
check('channel null → ปิดห้องได้', (await handleShopInteraction(nullChannel)) === true);
check('channel null → ลบห้องผ่าน fetch', calls.some((c) => c[0] === 'channelDelete' && c[1] === 'ch-room'), JSON.stringify(calls.map((c) => c[0])));

// ---------- ผู้ซื้อแจ้งปิดห้อง: แจ้งทีมงานเท่านั้น ไม่ปิด/ไม่ลบห้อง ----------
store.addOrder({
  roomId: 'ch-request',
  orderNo: 7,
  userId: 'u1',
  userName: 'tester',
  productId: 'api-key-long-island',
  productName: '🥃 ◦ Long Island [ Gemini Pro / Flash ]',
  unitPrice: 49,
  pricePer: 100,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});

calls.length = 0;
check('ผู้ซื้อกดแจ้งปิดห้องได้', (await handleShopInteraction(requestCloseInteraction())) === true);
check(
  'แจ้งปิดห้อง → ตอบเฉพาะผู้กด',
  calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64 && /แจ้งทีมงาน/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check(
  'แจ้งปิดห้อง → โพสต์ในห้องพร้อมแท็กทีมงาน',
  calls.some((c) => c[0] === 'roomSend' && /<@&role-staff>/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check(
  'แจ้งปิดห้อง → บอกเลขที่ออเดอร์',
  calls.some((c) => c[0] === 'roomSend' && /0007/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('แจ้งปิดห้อง → แจ้งช่อง log ด้วย', calls.some((c) => c[0] === 'logSend' && /แจ้ง/.test(c[1]?.content || '')));
check('แจ้งปิดห้อง → ไม่ลบห้อง', !calls.some((c) => c[0] === 'channelDelete'), JSON.stringify(calls.map((c) => c[0])));
check('แจ้งปิดห้อง → ออเดอร์ยังไม่ปิด', !store.getOrder('ch-request')?.closedAt);

// กดซ้ำภายใน 5 นาที → ไม่สแปม
calls.length = 0;
check('แจ้งซ้ำภายใน 5 นาที → จัดการจบ', (await handleShopInteraction(requestCloseInteraction())) === true);
check('แจ้งซ้ำ → ไม่โพสต์ซ้ำ', !calls.some((c) => c[0] === 'roomSend' || c[0] === 'logSend'), JSON.stringify(calls.map((c) => c[0])));
check(
  'แจ้งซ้ำ → บอกว่าแจ้งไปแล้ว',
  calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64 && /แจ้งทีมงานไปแล้ว/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);

// ทีมงานกดปุ่มแจ้งปิด → แนะนำให้ใช้ปุ่มปิดจริง
calls.length = 0;
check('ทีมงานกดแจ้งปิดห้อง → จัดการจบ', (await handleShopInteraction(requestCloseInteraction({ staff: true }))) === true);
check(
  'ทีมงานกดแจ้งปิด → แนะนำปุ่มปิดห้อง',
  calls.some((c) => c[0] === 'reply' && /ปิดห้อง \(ทีมงาน\)/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('ทีมงานกดแจ้งปิด → ไม่โพสต์แจ้งซ้ำ', !calls.some((c) => c[0] === 'roomSend'));

// ---------- embeds ----------
const content = buildServiceRoomContent(store.getProduct('theme'), { id: 'u1' });
check('ข้อความห้องไม่มีราคา', !content.includes('ราคา') && !content.includes('฿'));
check('ข้อความห้องมีคำอธิบาย', content.includes('Theme'));
check('ข้อความห้องไม่เกิน 2000 ตัว', content.length <= 2000, String(content.length));

// ---------- ห้องสอบถามเพิ่มเติม ----------
const inquiry = store.getProduct('inquiry');
const inquiryContent = buildServiceRoomContent(inquiry, { id: 'u1' });
check('ห้องสอบถามไม่มีวิธีชำระเงิน', !inquiryContent.includes('วิธีชำระเงิน') && !inquiryContent.includes('แนบสลิป'), inquiryContent.slice(0, 60));
check('ห้องสอบถามมีหัวข้อสอบถาม', inquiryContent.includes('สอบถาม'));
check('ห้องสอบถามมีรายละเอียด', inquiryContent.includes(inquiry.description));
const inquiryBtns = JSON.stringify(buildRoomButtons({ withSlip: false }).toJSON());
check('ปุ่มห้องสอบถามไม่มีแนบสลิป', !inquiryBtns.includes('shop:slip'), inquiryBtns);
check('ปุ่มห้องสอบถามมีปิดห้อง', inquiryBtns.includes('shop:close'));
const orderBtns = JSON.stringify(buildRoomButtons().toJSON());
check('ปุ่มห้องออเดอร์มีแนบสลิป+ปิดห้อง', orderBtns.includes('shop:slip') && orderBtns.includes('shop:close'));

// ---------- สรุปยอดรายได้รายวัน ----------
const dailyOrders = [
  {
    orderNo: 1,
    userId: 'u1',
    userName: 'tester',
    productName: '🥃 ◦ Long Island [ Gemini Pro / Flash ]',
    quantity: 100,
    expected: 100,
    amount: 100,
    priceMatch: true,
    slipWarnings: [],
    slipUrls: ['https://cdn.example/slip1.png'],
    transfer: {
      sendingBank: 'KBANK',
      receivingBank: 'SCB',
      senderName: 'สมชาย ใจดี',
      receiverName: 'ร้านของฉัน',
      paidAt: '2026-10-14T10:05:00Z',
      transRef: 'REF001',
    },
    createdAt: '2026-10-14T10:00:00Z',
    closedAt: '2026-10-14T11:00:00Z',
  },
  {
    orderNo: 2,
    userId: 'u2',
    userName: 'mint',
    productName: '🎨 ◦ Theme',
    quantity: 200,
    expected: 200,
    amount: 250,
    priceMatch: false,
    slipWarnings: ['ยอดโอนเกินราคา'],
    createdAt: '2026-10-14T12:00:00Z',
    closedAt: null,
  },
  {
    orderNo: 3,
    userId: 'u3',
    userName: 'nan',
    productName: '🎨 ◦ Theme',
    amount: null,
    createdAt: '2026-10-14T13:00:00Z',
    closedAt: null,
  },
];
const daily = buildDailySummaryEmbed({ dayKey: '2026-10-14', orders: dailyOrders }).toJSON();
const dailyText = JSON.stringify(daily);
check('สรุปรายวันมีวันที่', daily.title.includes('2026-10-14'), daily.title);
check('สรุปรายวันนับจำนวนออเดอร์', dailyText.includes('3'), dailyText.slice(0, 120));
check('สรุปรายวันรวมยอดจากสลิป (350)', dailyText.includes('350'), dailyText.slice(0, 200));
check('สรุปรายวันนับที่ยังไม่แนบสลิป', dailyText.includes('ยังไม่แนบสลิป'), '');
check('สรุปรายวันแยกตามบริการ', dailyText.includes('Theme × 2'), dailyText.slice(0, 300));
check('สรุปรายวันชี้ไปการ์ดรายการออเดอร์', dailyText.includes('ครบทั้ง 3 รายการ'), dailyText.slice(0, 300));
check('สรุปรายวันสรุปผลตรวจสลิป (ตรง 1 / ไม่ตรง 1)', dailyText.includes('ตรง : 1') && dailyText.includes('ไม่ตรง : 1'), dailyText.slice(0, 400));
check('สรุปรายวันมีเวลาข้อมูล ณ', dailyText.includes('ข้อมูล ณ'), dailyText.slice(0, 400));
check(
  'สรุปรายวันไม่บอกว่าไม่มีออเดอร์',
  !JSON.stringify(buildDailySummaryEmbed({ dayKey: '2026-10-14', orders: [] }).toJSON()).includes('350'),
);

const dailyDetailEmbeds = buildOrderListEmbeds({ dayKey: '2026-10-14', orders: dailyOrders }).map((e) =>
  e.toJSON(),
);
const dailyDetailText = JSON.stringify(dailyDetailEmbeds);
check('การ์ดรายการมีผู้ซื้อครบ', dailyDetailText.includes('<@u1>') && dailyDetailText.includes('<@u3>'), '');
check(
  'การ์ดรายการมีเลขที่ออเดอร์',
  dailyDetailText.includes('#0001') && dailyDetailText.includes('#0003'),
  dailyDetailText.slice(0, 300),
);
check(
  'การ์ดรายการแสดงครบ 3 รายการ',
  (dailyDetailText.match(/[✅🕓🔎⚠️] #/g) || []).length === 3,
  dailyDetailText.slice(0, 300),
);
check('การ์ดรายการเตือนยอดไม่ตรง + บอกยอดที่ควรได้', dailyDetailText.includes('⚠️ #0002') && dailyDetailText.includes('ควรได้ 200'), dailyDetailText.slice(0, 400));

const unverifiedCheck = slipCheckStatus({ amount: 100, expected: 100, priceMatch: true, slipWarnings: [] });
check(
  'ยอดตรงแต่ยังไม่ได้อ่านสลิป → รอตรวจ',
  unverifiedCheck.key === 'review' && unverifiedCheck.warnings.some((w) => w.includes('ยังไม่ได้ยืนยัน')),
  JSON.stringify(unverifiedCheck),
);
check(
  'ยอดตรง + อ่านสลิปแล้ว → ตรง',
  slipCheckStatus({
    amount: 100,
    expected: 100,
    priceMatch: true,
    slipWarnings: [],
    transfer: { transRef: 'REF001' },
  }).key === 'ok',
);
const slipButNoAmount = slipCheckStatus({
  amount: null,
  expected: 100,
  priceMatch: null,
  slipWarnings: [],
  slipUrls: ['https://cdn.example/slip.png'],
});
check(
  'แนบสลิปแล้วแต่อ่านยอดไม่ได้ → รอตรวจ',
  slipButNoAmount.key === 'review' &&
    slipButNoAmount.label === 'รอตรวจ' &&
    slipButNoAmount.warnings.some((w) => w.includes('อ่านยอดไม่ได้')),
  JSON.stringify(slipButNoAmount),
);
check(
  'ไม่มีสลิปเลย → ยังไม่แนบสลิป',
  slipCheckStatus({ amount: null, expected: 100, slipWarnings: [], slipUrls: [] }).key === 'pending',
);

const dailyCsv = buildDailySummaryCsv(dailyOrders);
check('CSV มีหัวตาราง', dailyCsv.includes('เลขที่') && dailyCsv.includes('ยอดจากสลิป'), dailyCsv.slice(0, 80));
check('CSV มีเลขที่ออเดอร์', dailyCsv.includes('0001') && dailyCsv.includes('0003'), dailyCsv.slice(0, 160));
check('CSV มีบริการและยอด', dailyCsv.includes('Long Island') && dailyCsv.includes('100'), '');
check('CSV มีบรรทัดครบ (หัว + 3 ออเดอร์)', dailyCsv.split('\r\n').length === 4, String(dailyCsv.split('\r\n').length));
check('CSV มีผลตรวจสลิป', dailyCsv.includes('ผลตรวจ') && dailyCsv.includes(',ตรง,') && dailyCsv.includes(',ไม่ตรง,'), dailyCsv.slice(0, 300));
check('CSV มีเลขอ้างอิงการโอน', dailyCsv.includes('REF001'), dailyCsv.slice(0, 400));

const dailyXlsx = await buildDailySummaryXlsx({ dayKey: '2026-10-14', orders: dailyOrders });
check(
  'สร้างไฟล์ Excel (.xlsx) ได้จริง',
  Buffer.isBuffer(dailyXlsx) && dailyXlsx.length > 1000 && dailyXlsx[0] === 0x50 && dailyXlsx[1] === 0x4b,
  `size=${dailyXlsx?.length}`,
);

const ExcelJS = (await import('exceljs')).default;
const readWorkbook = new ExcelJS.Workbook();
await readWorkbook.xlsx.load(dailyXlsx);
const orderSheet = readWorkbook.getWorksheet('ออเดอร์');
check('Excel มีชีต "ออเดอร์"', Boolean(orderSheet), readWorkbook.worksheets.map((w) => w.name).join(','));
check('Excel มีหัวตารางเลขที่', orderSheet?.getRow(1).getCell(1).value === 'เลขที่', String(orderSheet?.getRow(1).getCell(1).value));
check('Excel มีแถวออเดอร์ครบ 3 + แถวรวม', orderSheet?.rowCount === 5, String(orderSheet?.rowCount));
check('Excel เลขที่ออเดอร์ถูกต้อง', orderSheet?.getRow(2).getCell(1).value === '0001', String(orderSheet?.getRow(2).getCell(1).value));
check('Excel มียอดรวมท้ายตาราง', orderSheet?.getRow(5).getCell(5).value === 'รวม', String(orderSheet?.getRow(5).getCell(5).value));
check('Excel มีชีต "สรุป"', Boolean(readWorkbook.getWorksheet('สรุป')));
check('Excel มีคอลัมน์ผลตรวจ + ยอดที่ควรได้', orderSheet?.getRow(1).getCell(7).value.includes('ยอดที่ควรได้') && orderSheet?.getRow(1).getCell(9).value === 'ผลตรวจ', String(orderSheet?.getRow(1).getCell(9).value));
check('Excel แถวแรกผลตรวจ = ตรง', orderSheet?.getRow(2).getCell(9).value === 'ตรง', String(orderSheet?.getRow(2).getCell(9).value));
check('Excel แถวแรกยอดที่ควรได้ = 100', orderSheet?.getRow(2).getCell(7).value === 100, String(orderSheet?.getRow(2).getCell(7).value));
check('Excel แถวแรกผู้โอน = สมชาย ใจดี', orderSheet?.getRow(2).getCell(11).value === 'สมชาย ใจดี', String(orderSheet?.getRow(2).getCell(11).value));
check('Excel แถวแรกผู้รับ = ร้านของฉัน', orderSheet?.getRow(2).getCell(12).value === 'ร้านของฉัน', String(orderSheet?.getRow(2).getCell(12).value));
check('Excel แถวแรกเลขอ้างอิง = REF001', orderSheet?.getRow(2).getCell(14).value === 'REF001', String(orderSheet?.getRow(2).getCell(14).value));
check('Excel แถวที่สองผลตรวจ = ไม่ตรง', orderSheet?.getRow(3).getCell(9).value === 'ไม่ตรง', String(orderSheet?.getRow(3).getCell(9).value));
check('Excel มีลิงก์เปิดสลิป', orderSheet?.getRow(2).getCell(16).value?.hyperlink === 'https://cdn.example/slip1.png', JSON.stringify(orderSheet?.getRow(2).getCell(16).value));
check(
  'Excel ผลตรวจ "ตรง" เป็นสีเขียว',
  orderSheet?.getRow(2).getCell(9).fill?.fgColor?.argb === 'FFD1FAE5' &&
    orderSheet?.getRow(2).getCell(9).font?.color?.argb === 'FF047857',
  JSON.stringify({ fill: orderSheet?.getRow(2).getCell(9).fill, font: orderSheet?.getRow(2).getCell(9).font }),
);
check(
  'Excel ผลตรวจ "ไม่ตรง" เป็นสีแดง + ยอดแดง',
  orderSheet?.getRow(3).getCell(9).fill?.fgColor?.argb === 'FFFEE2E2' &&
    orderSheet?.getRow(3).getCell(8).font?.color?.argb === 'FFB91C1C',
  JSON.stringify({ fill: orderSheet?.getRow(3).getCell(9).fill, amount: orderSheet?.getRow(3).getCell(8).font }),
);
check(
  'Excel ผลตรวจ "ยังไม่แนบสลิป" เป็นสีเทา',
  orderSheet?.getRow(4).getCell(9).fill?.fgColor?.argb === 'FFE5E7EB',
  JSON.stringify(orderSheet?.getRow(4).getCell(9).fill),
);
check(
  'Excel ตรึงแถวหัวตาราง',
  orderSheet?.views?.[0]?.state === 'frozen' && orderSheet?.views?.[0]?.ySplit === 1,
  JSON.stringify(orderSheet?.views),
);
check(
  'Excel เปิดตัวกรองครอบเฉพาะแถวข้อมูล',
  orderSheet?.autoFilter === 'A1:Q4',
  String(orderSheet?.autoFilter),
);
check(
  'Excel ความกว้างคอลัมน์อ่านง่าย',
  orderSheet?.getColumn(1).width === 8 &&
    orderSheet?.getColumn(5).width === 40 &&
    orderSheet?.getColumn(15).width === 36 &&
    orderSheet?.getColumn(17).width === 10,
  [1, 5, 15, 17].map((c) => orderSheet?.getColumn(c).width).join(','),
);
check(
  'Excel หัวตารางสูงขึ้น + แถวรวมมีสี',
  orderSheet?.getRow(1).height === 26 && orderSheet?.getRow(5).fill?.fgColor?.argb === 'FFFFF4CC',
  JSON.stringify({ h: orderSheet?.getRow(1).height, fill: orderSheet?.getRow(5).fill }),
);

const reviewXlsx = await buildDailySummaryXlsx({
  dayKey: '2026-10-14',
  orders: [
    {
      orderNo: 9,
      userId: 'u9',
      userName: 'review',
      productName: '🎨 ◦ Theme',
      amount: 100,
      expected: 100,
      priceMatch: true,
      slipWarnings: [],
      slipUrls: ['https://cdn.example/slip9.png'],
      createdAt: '2026-10-14T10:00:00Z',
      closedAt: null,
    },
  ],
});
const reviewWorkbook = new ExcelJS.Workbook();
await reviewWorkbook.xlsx.load(reviewXlsx);
const reviewSheet = reviewWorkbook.getWorksheet('ออเดอร์');
check(
  'Excel ผลตรวจ "รอตรวจ" เป็นสีเหลือง',
  reviewSheet?.getRow(2).getCell(9).fill?.fgColor?.argb === 'FFFEF3C7' &&
    reviewSheet?.getRow(2).getCell(9).font?.color?.argb === 'FFB45309',
  JSON.stringify({ fill: reviewSheet?.getRow(2).getCell(9).fill, font: reviewSheet?.getRow(2).getCell(9).font }),
);

const weekXlsx = await buildDailySummaryXlsx({
  dayKey: '2026-06-08',
  orders: [dailyOrders[0]],
  title: 'สัปดาห์ 2026-06-08 ~ 2026-06-14',
});
const weekWorkbook = new ExcelJS.Workbook();
await weekWorkbook.xlsx.load(weekXlsx);
const weekSummarySheet = weekWorkbook.getWorksheet('สรุป');
check(
  'Excel สรุปแสดงชื่อช่วงที่กำหนด',
  weekSummarySheet?.getRow(1).getCell(2).value === 'สัปดาห์ 2026-06-08 ~ 2026-06-14',
  String(weekSummarySheet?.getRow(1).getCell(2).value),
);
check(
  'Excel สรุปมีแถว "สร้างเมื่อ"',
  weekSummarySheet?.getRow(2).getCell(1).value === 'สร้างเมื่อ' &&
    typeof weekSummarySheet?.getRow(2).getCell(2).value === 'string' &&
    weekSummarySheet.getRow(2).getCell(2).value.length > 0,
  JSON.stringify({
    label: weekSummarySheet?.getRow(2).getCell(1).value,
    value: weekSummarySheet?.getRow(2).getCell(2).value,
  }),
);

// ---------- สรุปออเดอร์เยอะ (30 รายการ): ต้องแสดงครบ ไม่มีการตัดหาย ----------
const manyOrders = Array.from({ length: 30 }, (_, i) => ({
  orderNo: i + 1,
  userId: `u${i + 1}`,
  userName: `user${i + 1}`,
  productName: i % 2 ? '🥃 ◦ Long Island [ Gemini Pro / Flash ]' : '🎨 ◦ Theme',
  amount: i % 7 === 0 ? null : 49 + i,
  createdAt: '2026-10-14T10:00:00Z',
  closedAt: null,
}));
let manyDetailEmbeds = null;
let manyError = null;
try {
  manyDetailEmbeds = buildOrderListEmbeds({ dayKey: '2026-10-14', orders: manyOrders }).map((e) => e.toJSON());
} catch (err) {
  manyError = err;
}
check('สรุป 30 ออเดอร์สร้าง embed ได้', Boolean(manyDetailEmbeds), manyError?.message || '');
const manyDetailText = JSON.stringify(manyDetailEmbeds);
check(
  'สรุป 30 ออเดอร์: มีเลขที่ครบทุกออเดอร์',
  manyOrders.every((o) => manyDetailText.includes(`#${String(o.orderNo).padStart(4, '0')}`)),
  manyDetailText.slice(-200),
);
const manyMarks = manyDetailText.match(/[✅🕓🔎⚠️] #/g) || [];
check('สรุป 30 ออเดอร์: แสดงครบ 30 บรรทัด', manyMarks.length === 30, String(manyMarks.length));
check('สรุป 30 ออเดอร์: ไม่มีการตัดทิ้ง', !manyDetailText.includes('และอีก'), manyDetailText.slice(-120));
check(
  'สรุป 30 ออเดอร์: description ไม่เกิน 4096 ตัว',
  manyDetailEmbeds.every((e) => (e.description?.length || 0) <= 4096),
  JSON.stringify(manyDetailEmbeds.map((e) => e.description?.length || 0)),
);
const manyCsv = buildDailySummaryCsv(manyOrders);
check('CSV 30 ออเดอร์มีครบ 31 บรรทัด', manyCsv.split('\r\n').length === 31, String(manyCsv.split('\r\n').length));

const dA = msUntilNextDailyTime('23:59', 'Asia/Bangkok', new Date('2026-10-14T10:00:00Z'));
check('คำนวณเวลาสรุปถัดไป ~6ชม59น', dA > 6 * 3600000 && dA < 7 * 3600000, String(dA));
const dB = msUntilNextDailyTime('23:59', 'Asia/Bangkok', new Date('2026-10-14T18:00:00Z'));
check('เลยเวลาแล้วเลื่อนเป็นวันถัดไป', dB > 22 * 3600000 && dB < 23 * 3600000, String(dB));

// ---------- โหมดสรุปเช้ามืด + วันที่แบบไทย ----------
check('00:05 ถือเป็นโหมดเช้ามืด', isEarlySummaryTime('00:05') === true);
check('00:30 ยังเป็นโหมดเช้ามืด', isEarlySummaryTime('00:30') === true);
check('00:31 ไม่ใช่โหมดเช้ามืด', isEarlySummaryTime('00:31') === false);
check('23:59 ไม่ใช่โหมดเช้ามืด', isEarlySummaryTime('23:59') === false);
const monthStart = msUntilNextMonthStartTime('00:05', 'Asia/Bangkok', new Date('2026-10-31T10:00:00Z'));
check(
  'เดือนถัดไป 00:05 = วันที่ 1 เดือนหน้า (~7.08 ชม.)',
  Math.abs(monthStart / 3600000 - 7.0833) < 0.01,
  String(monthStart),
);
const monthStartAfter = msUntilNextMonthStartTime('00:05', 'Asia/Bangkok', new Date('2026-10-31T18:00:00Z'));
check(
  'เลยวันที่ 1 ไปแล้วเลื่อนเป็นเดือนถัดไป',
  monthStartAfter > 700 * 3600000 && monthStartAfter < 720 * 3600000,
  String(monthStartAfter),
);
const thaiDate = parseThaiDateTime('15 ต.ค. 69 20:39 น.');
check(
  'อ่านวันที่ไทย พ.ศ. 2 หลักได้',
  thaiDate instanceof Date && thaiDate.toISOString() === '2026-10-15T13:39:00.000Z',
  thaiDate?.toISOString?.() || 'null',
);
check('อ่านวันที่ผิดรูปแบบคืน null', parseThaiDateTime('ไม่ใช่วันที่') === null);
const thaiFullYear = parseThaiDateTime('5 พ.ย. 2569 09:07 น.');
check(
  'อ่านวันที่ไทย พ.ศ. 4 หลักได้',
  thaiFullYear instanceof Date && thaiFullYear.toISOString() === '2026-11-05T02:07:00.000Z',
  thaiFullYear?.toISOString?.() || 'null',
);
check(
  'formatDateTime แปลงสตริงไทยเป็นวันที่มาตรฐาน',
  formatDateTime('15 ต.ค. 69 20:39 น.').includes('20:39') &&
    formatDateTime('15 ต.ค. 69 20:39 น.') !== '15 ต.ค. 69 20:39 น.',
  formatDateTime('15 ต.ค. 69 20:39 น.'),
);

// ใส่ออเดอร์ 30 รายการของวันนั้นลง store แล้วส่งสรุปจริง
for (const order of manyOrders) {
  store.addOrder({ ...order, roomId: `ch-many-${order.orderNo}`, dayKey: '2026-10-14' });
}

calls.length = 0;
const summarySent = await postDailySummary(client(), '2026-10-14');
const summaryPayloads = calls.filter((c) => c[0] === 'logSend').map((c) => c[1]);
check('ส่งสรุปเข้าช่องแจ้งเตือนออเดอร์สำเร็จ', summarySent === true);
check('สรุปถูกส่งไปที่ช่อง log', calls.some((c) => c[0] === 'fetch' && c[1] === 'ch-log') && summaryPayloads.length > 0, JSON.stringify(calls.map((c) => c[0])));
check('สรุป 30 ออเดอร์ส่งเป็นข้อความเดียว', summaryPayloads.length === 1, String(summaryPayloads.length));

const summaryPayload = summaryPayloads[0];
check(
  'ข้อความสรุปมี embed สรุป + การ์ดรายการ',
  Array.isArray(summaryPayload?.embeds) && summaryPayload.embeds.length === 2,
  String(summaryPayload?.embeds?.length),
);
const payloadEmbeds = (summaryPayload?.embeds || []).map((e) =>
  typeof e?.toJSON === 'function' ? e.toJSON() : e,
);
const summaryPayloadText = JSON.stringify(payloadEmbeds);
check(
  'รายการออเดอร์ใน Discord มีครบ #0001-#0030',
  summaryPayloadText.includes('#0001') && summaryPayloadText.includes('#0030'),
  '',
);
check('รายการออเดอร์ใน Discord ไม่ถูกตัดทิ้ง', !summaryPayloadText.includes('และอีก'), '');
const payloadChars = payloadEmbeds.reduce((sum, embed) => {
  let n = (embed.title?.length || 0) + (embed.description?.length || 0) + (embed.footer?.text?.length || 0);
  for (const field of embed.fields || []) n += (field.name?.length || 0) + (field.value?.length || 0);
  return sum + n;
}, 0);
check('embed รวมกันไม่เกิน 6000 ตัว', payloadChars <= 6000 && payloadChars > 0, String(payloadChars));
check(
  'สรุปแนบไฟล์ Excel + CSV',
  Array.isArray(summaryPayload?.files) &&
    summaryPayload.files.length === 2 &&
    /^orders-2026-10-14\.xlsx$/.test(summaryPayload.files[0]?.name || '') &&
    /^orders-2026-10-14\.csv$/.test(summaryPayload.files[1]?.name || ''),
  JSON.stringify(summaryPayload?.files?.map((f) => f?.name)),
);
check('สรุปไม่มี content ยาว ๆ แล้ว', !summaryPayload?.content, String(summaryPayload?.content || ''));

// ---------- สำเนาไฟล์ + สำรองข้อมูลลงเครื่อง ----------
const exportXlsx = path.join(DATA_DIR, 'exports', 'orders-2026-10-14.xlsx');
const exportCsv = path.join(DATA_DIR, 'exports', 'orders-2026-10-14.csv');
const backupJson = path.join(DATA_DIR, 'backups', 'orders-2026-10-14.json');
check('เก็บ Excel สำเนาไว้ใน data/exports', fs.existsSync(exportXlsx) && fs.statSync(exportXlsx).size > 1000, exportXlsx);
check('เก็บ CSV สำเนาไว้ใน data/exports', fs.existsSync(exportCsv) && fs.statSync(exportCsv).size > 100, exportCsv);
let backup = null;
try {
  backup = JSON.parse(fs.readFileSync(backupJson, 'utf8'));
} catch {
  backup = null;
}
check('สำรอง JSON ไว้ใน data/backups', Boolean(backup), backupJson);
check(
  'สำรอง JSON มีช่วงวันที่ จำนวน และรายการครบ',
  backup?.range?.startKey === '2026-10-14' &&
    backup?.range?.endKey === '2026-10-14' &&
    backup?.orderCount === 30 &&
    Array.isArray(backup?.orders) &&
    backup.orders.length === 30 &&
    typeof backup?.generatedAt === 'string',
  JSON.stringify({ range: backup?.range, count: backup?.orderCount, generatedAt: backup?.generatedAt }),
);
const manualCopy = saveLocalCopies({
  fileBase: 'manual-check',
  xlsx: Buffer.from('fake-xlsx'),
  csv: 'a,b\r\n1,2',
  startKey: '2026-01-01',
  endKey: '2026-01-01',
  label: 'test',
  orders: [{ orderNo: 1 }],
});
check(
  'saveLocalCopies คืนพาธไฟล์ที่เขียนจริง',
  manualCopy.xlsx === path.join(DATA_DIR, 'exports', 'manual-check.xlsx') &&
    manualCopy.csv === path.join(DATA_DIR, 'exports', 'manual-check.csv') &&
    manualCopy.backup === path.join(DATA_DIR, 'backups', 'manual-check.json'),
  JSON.stringify(manualCopy),
);
check('ไฟล์จาก saveLocalCopies มีอยู่จริง', fs.existsSync(manualCopy.xlsx) && fs.existsSync(manualCopy.backup));

// ---------- คำสั่ง /สรุปยอด (เช็คย้อนหลัง) ----------
function summaryCommandInteraction({ staff = false, date = null, period = null } = {}) {
  const i = {
    isChatInputCommand: () => true,
    commandName: SUMMARY_COMMAND_NAME,
    options: { getString: (name) => (name === 'ช่วง' ? period : date) },
    user: { id: 'u1' },
    member: { id: 'u1', roles: { cache: { some: () => false } } },
    memberPermissions: { has: (flag) => staff && (flag === 8n || flag === 16n) },
    reply: mkReply('reply'),
    deferReply: mkReply('deferReply'),
    editReply: mkReply('editReply'),
    client: client(),
  };
  return i;
}

check('ชื่อคำสั่งคือ /สรุปยอด', SUMMARY_COMMAND_NAME === 'สรุปยอด');
check('ตรวจวันที่ถูกต้อง', normalizeSummaryDayKey('2026-10-14') === '2026-10-14');
check('ไม่ใส่วันที่ = วันนี้', normalizeSummaryDayKey() === store.dayKey(), store.dayKey());
check('วันที่ผิดรูปแบบถูกปฏิเสธ', normalizeSummaryDayKey('14/10/2026') === null);
check('วันที่ไม่มีจริงถูกปฏิเสธ', normalizeSummaryDayKey('2026-02-30') === null);

calls.length = 0;
check('ผู้ใช้ทั่วไปเรียก /สรุปยอด ไม่ได้', (await handleSummaryCommand(summaryCommandInteraction())) === true);
check(
  'ผู้ใช้ทั่วไปเห็นข้อความเฉพาะทีมงาน',
  calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64 && /ทีมงาน/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('ผู้ใช้ทั่วไปไม่ทำให้เกิดการส่งสรุป', !calls.some((c) => c[0] === 'logSend'));

calls.length = 0;
check('ทีมงานเรียก /สรุปยอด ได้', (await handleSummaryCommand(summaryCommandInteraction({ staff: true, date: '2026-10-14' }))) === true);
check('สรุปย้อนหลังถูกส่งเข้า log', calls.some((c) => c[0] === 'logSend'), JSON.stringify(calls.map((c) => c[0])));
check(
  'แจ้งผลว่าส่งสรุปของวันไหน',
  calls.some((c) => c[0] === 'editReply' && /2026-10-14/.test(c[1]?.content || '')),
  JSON.stringify(calls.filter((c) => c[0] === 'editReply')),
);

calls.length = 0;
check(
  'วันที่ผิด → จัดการจบ',
  (await handleSummaryCommand(summaryCommandInteraction({ staff: true, date: '14/10/2026' }))) === true,
);
check(
  'วันที่ผิด → แจ้งรูปแบบ YYYY-MM-DD',
  calls.some((c) => c[0] === 'reply' && /YYYY-MM-DD/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('วันที่ผิด → ไม่ส่งสรุป', !calls.some((c) => c[0] === 'logSend'));

// ---------- คำสั่ง /ตรวจยอด ----------
function auditCommandInteraction({ staff = false, date = null, period = null } = {}) {
  return {
    isChatInputCommand: () => true,
    commandName: AUDIT_COMMAND_NAME,
    options: { getString: (name) => (name === 'ช่วง' ? period : date) },
    user: { id: 'u1' },
    member: { id: 'u1', roles: { cache: { some: () => false } } },
    memberPermissions: { has: (flag) => staff && (flag === 8n || flag === 16n) },
    reply: mkReply('reply'),
    deferReply: mkReply('deferReply'),
    editReply: mkReply('editReply'),
    client: client(),
  };
}

check('ชื่อคำสั่งคือ /ตรวจยอด', AUDIT_COMMAND_NAME === 'ตรวจยอด');
check('ตรวจวันที่ของ /ตรวจยอด ถูกต้อง', normalizeAuditDayKey('2026-10-14') === '2026-10-14');
check('วันที่ของ /ตรวจยอด ผิดรูปแบบถูกปฏิเสธ', normalizeAuditDayKey('14/10/2026') === null);

const auditSample = analyzeOrders([
  { orderNo: 1, createdAt: '2026-10-14T10:00:00Z', amount: 100, expected: 100, priceMatch: true, slipWarnings: [], transfer: { transRef: 'REF0' } },
  { orderNo: 2, createdAt: '2026-10-14T11:00:00Z', amount: 50, expected: 100, priceMatch: false, slipWarnings: ['ยอดไม่ตรง'] },
  { orderNo: 2, createdAt: '', amount: null, expected: null },
  { orderNo: 4, createdAt: '2026-10-14T12:00:00Z', amount: 100, expected: 100, priceMatch: true, transfer: { transRef: 'REF1' } },
  { orderNo: 5, createdAt: '2026-10-14T13:00:00Z', amount: 100, expected: 100, priceMatch: true, transfer: { transRef: 'REF1' } },
]);
check('ตรวจยอด: นับจำนวนออเดอร์ถูก', auditSample.count === 5, String(auditSample.count));
check('ตรวจยอด: รวมยอดจากสลิปถูก', auditSample.totalAmount === 350, String(auditSample.totalAmount));
check('ตรวจยอด: รวมยอดที่ควรได้ถูก', auditSample.expectedSum === 400, String(auditSample.expectedSum));
check(
  'ตรวจยอด: นับผลตรวจแยกสถานะถูก',
  auditSample.results.ok === 3 && auditSample.results.mismatch === 1 && auditSample.results.pending === 1,
  JSON.stringify(auditSample.results),
);
check('ตรวจยอด: จับออเดอร์ไม่มียอดที่ควรได้', auditSample.missingExpected.includes('0002') || auditSample.missingExpected.includes('0003'), JSON.stringify(auditSample.missingExpected));
check('ตรวจยอด: จับยอดไม่ตรง', auditSample.amountMismatch.includes('0002'), JSON.stringify(auditSample.amountMismatch));
check('ตรวจยอด: จับรายการไม่มีวันที่', auditSample.missingDate.includes('0002'), JSON.stringify(auditSample.missingDate));
check('ตรวจยอด: จับเลขออเดอร์ซ้ำ', auditSample.duplicateOrderNos.includes('0002'), JSON.stringify(auditSample.duplicateOrderNos));
check(
  'ตรวจยอด: จับเลขอ้างอิงซ้ำ',
  auditSample.duplicateTransRefs.some((v) => v.startsWith('REF1')),
  JSON.stringify(auditSample.duplicateTransRefs),
);
check('ตรวจยอด: รู้ว่ามีปัญหา', auditSample.hasProblems === true);
check(
  'ตรวจยอด: ข้อมูลสะอาดไม่ฟ้องปัญหา',
  analyzeOrders([
    { orderNo: 1, createdAt: '2026-10-14T10:00:00Z', amount: 100, expected: 100, priceMatch: true, transfer: { transRef: 'X1' } },
  ]).hasProblems === false,
);
const auditEmbed = buildAuditEmbed({ label: '2026-10-14', report: auditSample }).toJSON();
const auditEmbedText = JSON.stringify(auditEmbed);
check('การ์ดตรวจยอดมีหัวข้อและช่วงเวลา', auditEmbed.title.includes('ตรวจยอด') && auditEmbed.title.includes('2026-10-14'), auditEmbed.title);
check(
  'การ์ดตรวจยอดเตือนเมื่อพบปัญหา',
  auditEmbedText.includes('⚠️') && auditEmbedText.includes('เลขออเดอร์ซ้ำ'),
  auditEmbedText.slice(0, 200),
);

calls.length = 0;
check('ผู้ใช้ทั่วไปเรียก /ตรวจยอด ไม่ได้', (await handleAuditCommand(auditCommandInteraction())) === true);
check(
  'ผู้ใช้ทั่วไปเห็นข้อความเฉพาะทีมงาน (ตรวจยอด)',
  calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64 && /ทีมงาน/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('ผู้ใช้ทั่วไปไม่ทำให้เกิดการส่งสรุป (ตรวจยอด)', !calls.some((c) => c[0] === 'logSend'));

calls.length = 0;
check(
  'ทีมงานเรียก /ตรวจยอด ได้',
  (await handleAuditCommand(auditCommandInteraction({ staff: true, date: '2026-10-14' }))) === true,
);
check('ตรวจยอดตอบแบบส่วนตัว (ephemeral)', calls.some((c) => c[0] === 'deferReply' && c[1]?.flags === 64), JSON.stringify(calls.map((c) => c[0])));
const auditReply = calls.find((c) => c[0] === 'editReply')?.[1];
check(
  'ตรวจยอดตอบกลับเป็นการ์ดผลตรวจ',
  Array.isArray(auditReply?.embeds) && auditReply.embeds.length === 1,
  JSON.stringify(calls.map((c) => c[0])),
);
check('ตรวจยอดไม่ส่งข้อความเข้า log', !calls.some((c) => c[0] === 'logSend'));

calls.length = 0;
check(
  'ตรวจยอด: วันที่ผิด → จบและแจ้งรูปแบบ',
  (await handleAuditCommand(auditCommandInteraction({ staff: true, date: '14/10/2026' }))) === true,
);
check(
  'ตรวจยอด: วันที่ผิด → แจ้ง YYYY-MM-DD',
  calls.some((c) => c[0] === 'reply' && /YYYY-MM-DD/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);

// ---------- สรุปรายสัปดาห์ / รายเดือน ----------
check(
  'ช่วงสัปดาห์ของ 2026-06-10 = 8–14 มิ.ย.',
  weekRange('2026-06-10').startKey === '2026-06-08' && weekRange('2026-06-10').endKey === '2026-06-14',
  JSON.stringify(weekRange('2026-06-10')),
);
check(
  'วันอาทิตย์อยู่ในสัปดาห์เดียวกับจันทร์ก่อนหน้า',
  weekRange('2026-06-14').startKey === '2026-06-08' && weekRange('2026-06-14').endKey === '2026-06-14',
);
check(
  'สัปดาห์ข้ามเดือนได้',
  weekRange('2026-11-01').startKey === '2026-10-26' && weekRange('2026-11-01').endKey === '2026-11-01',
  JSON.stringify(weekRange('2026-11-01')),
);
check(
  'เดือน ก.พ. ปีอธิกสุรทิน = 29 วัน',
  monthRange('2024-02-10').startKey === '2024-02-01' && monthRange('2024-02-10').endKey === '2024-02-29',
  JSON.stringify(monthRange('2024-02-10')),
);
check(
  'เดือน พ.ย. = 30 วัน และ ธ.ค. = 31 วัน',
  monthRange('2026-11-05').endKey === '2026-11-30' && monthRange('2026-12-15').endKey === '2026-12-31',
);

store.addOrder({
  roomId: 'ch-week-a',
  orderNo: 201,
  userId: 'u1',
  userName: 'tester',
  productName: '🎨 ◦ Theme',
  amount: 100,
  expected: 100,
  priceMatch: true,
  transfer: { transRef: 'W1' },
  slipUrls: ['https://cdn.example/w1.png'],
  dayKey: '2026-06-08',
  createdAt: '2026-06-08T10:00:00Z',
  closedAt: null,
});
store.addOrder({
  roomId: 'ch-week-b',
  orderNo: 202,
  userId: 'u2',
  userName: 'mint',
  productName: '🎨 ◦ Theme',
  amount: 200,
  expected: 200,
  priceMatch: true,
  transfer: { transRef: 'W2' },
  slipUrls: ['https://cdn.example/w2.png'],
  dayKey: '2026-06-14',
  createdAt: '2026-06-14T10:00:00Z',
  closedAt: null,
});
store.addOrder({
  roomId: 'ch-week-out',
  orderNo: 203,
  userId: 'u3',
  userName: 'nan',
  productName: '🎨 ◦ Theme',
  amount: 300,
  expected: 300,
  priceMatch: true,
  transfer: { transRef: 'W3' },
  slipUrls: ['https://cdn.example/w3.png'],
  dayKey: '2026-06-15',
  createdAt: '2026-06-15T10:00:00Z',
  closedAt: null,
});

calls.length = 0;
check(
  'ส่งสรุปรายสัปดาห์ได้',
  (await postPeriodSummary(client(), { period: 'week', anchor: '2026-06-10' })) === true,
);
const weekPayload = calls.find((c) => c[0] === 'logSend')?.[1];
const weekText = JSON.stringify(weekPayload?.embeds || []);
check('สรุปรายสัปดาห์มีชื่อช่วงวันที่', weekText.includes('สัปดาห์ 2026-06-08 ~ 2026-06-14'), weekText.slice(0, 200));
check(
  'สรุปรายสัปดาห์นับเฉพาะออเดอร์ในสัปดาห์ (2 รายการ 300 ฿)',
  weekText.includes('"name":"จำนวนออเดอร์","value":"2"') && weekText.includes('300'),
  weekText.slice(0, 500),
);
check(
  'ไฟล์รายสัปดาห์ตั้งชื่อตามช่วง',
  weekPayload?.files?.[0]?.name === 'orders-week-2026-06-08_2026-06-14.xlsx' &&
    weekPayload?.files?.[1]?.name === 'orders-week-2026-06-08_2026-06-14.csv',
  JSON.stringify(weekPayload?.files?.map((f) => f?.name)),
);
check(
  'การ์ดรายการของสรุปรายสัปดาห์มีชื่อช่วง',
  weekText.includes('🧾 รายการออเดอร์ · สัปดาห์ 2026-06-08 ~ 2026-06-14'),
  weekText.slice(0, 400),
);

calls.length = 0;
check(
  'ส่งสรุปรายเดือนได้',
  (await postPeriodSummary(client(), { period: 'month', anchor: '2026-06-20' })) === true,
);
const monthPayload = calls.find((c) => c[0] === 'logSend')?.[1];
const monthText = JSON.stringify(monthPayload?.embeds || []);
check('สรุปรายเดือนมีชื่อเดือน', monthText.includes('เดือน 2026-06'), monthText.slice(0, 200));
check(
  'สรุปรายเดือนนับครบทั้งเดือน (3 รายการ 600 ฿)',
  monthText.includes('"name":"จำนวนออเดอร์","value":"3"') && monthText.includes('600'),
  monthText.slice(0, 500),
);
check(
  'ไฟล์รายเดือนตั้งชื่อตามเดือน',
  monthPayload?.files?.[0]?.name === 'orders-2026-06.xlsx' && monthPayload?.files?.[1]?.name === 'orders-2026-06.csv',
  JSON.stringify(monthPayload?.files?.map((f) => f?.name)),
);

// ---------- listOrdersInRange: fallback createdAt เมื่อไม่มี dayKey ----------
store.addOrder({
  roomId: 'ch-range-legacy',
  orderNo: 301,
  userId: 'u4',
  userName: 'legacy',
  productName: '🎨 ◦ Theme',
  amount: 50,
  createdAt: '2026-07-15T10:00:00Z',
  closedAt: null,
});
store.addOrder({
  roomId: 'ch-range-edge',
  orderNo: 302,
  userId: 'u5',
  userName: 'edge',
  productName: '🎨 ◦ Theme',
  amount: 60,
  createdAt: '2026-07-31T20:00:00Z', // เวลาไทย = 1 ส.ค. 03:00 → ต้องไม่อยู่ในเดือน ก.ค.
  closedAt: null,
});
const julyOrders = store.listOrdersInRange('2026-07-01', '2026-07-31');
check(
  'listOrdersInRange ใช้วันที่สร้างเมื่อไม่มี dayKey',
  julyOrders.length === 1 && julyOrders[0].roomId === 'ch-range-legacy',
  JSON.stringify(julyOrders.map((o) => o.roomId)),
);
check(
  'listOrdersInRange ตัดออเดอร์ที่เวลาไทยข้ามเดือนออก',
  !julyOrders.some((o) => o.roomId === 'ch-range-edge'),
  JSON.stringify(julyOrders.map((o) => o.roomId)),
);
store.addOrder({
  roomId: 'ch-range-bad',
  orderNo: 303,
  userId: 'u6',
  userName: 'baddate',
  productName: '🎨 ◦ Theme',
  amount: 70,
  createdAt: 'ไม่ใช่วันที่',
  closedAt: null,
});
check('dayKey ของวันที่ผิดคืนค่าว่าง', store.dayKey(new Date('invalid')) === '', JSON.stringify(store.dayKey(new Date('invalid'))));
check(
  'listOrdersInRange ข้ามออเดอร์ที่วันที่เสียโดยไม่พัง',
  store.listOrdersInRange('2026-07-01', '2026-07-31').every((o) => o.roomId !== 'ch-range-bad'),
);

calls.length = 0;
check(
  'ทีมงานเรียก /สรุปยอด ช่วง:สัปดาห์ ได้',
  (await handleSummaryCommand(summaryCommandInteraction({ staff: true, period: 'week', date: '2026-06-10' }))) === true,
);
check(
  'แจ้งผลสรุปรายสัปดาห์พร้อมช่วงวันที่',
  calls.some((c) => c[0] === 'editReply' && /สัปดาห์ 2026-06-08 ~ 2026-06-14/.test(c[1]?.content || '')),
  JSON.stringify(calls.filter((c) => c[0] === 'editReply')),
);

calls.length = 0;
check(
  'ทีมงานเรียก /สรุปยอด ช่วง:เดือน ได้',
  (await handleSummaryCommand(summaryCommandInteraction({ staff: true, period: 'month', date: '2026-06-20' }))) === true,
);
check(
  'แจ้งผลสรุปรายเดือนพร้อมชื่อเดือน',
  calls.some((c) => c[0] === 'editReply' && /เดือน 2026-06/.test(c[1]?.content || '')),
  JSON.stringify(calls.filter((c) => c[0] === 'editReply')),
);

calls.length = 0;
check(
  'ช่วงไม่ถูกต้อง → จัดการจบ',
  (await handleSummaryCommand(summaryCommandInteraction({ staff: true, period: 'year', date: '2026-06-10' }))) === true,
);
check(
  'ช่วงไม่ถูกต้อง → แจ้งตัวเลือกที่ใช้ได้',
  calls.some((c) => c[0] === 'reply' && /ช่วงไม่ถูกต้อง/.test(c[1]?.content || '')),
  JSON.stringify(calls.map((c) => c[0])),
);
check('ช่วงไม่ถูกต้อง → ไม่ส่งสรุป', !calls.some((c) => c[0] === 'logSend'));

// ---------- เวลาตั้งสรุปรายสัปดาห์/รายเดือน ----------
check('อ่านวันในสัปดาห์จากชื่อได้', parseWeekday('sun') === 0 && parseWeekday('mon') === 1 && parseWeekday('SAT') === 6);
check('อ่านวันในสัปดาห์จากตัวเลขได้', parseWeekday('0') === 0 && parseWeekday('6') === 6);
check('วันในสัปดาห์ผิดรูปแบบใช้ค่าเริ่มต้น', parseWeekday('xyz', 0) === 0 && parseWeekday('9', 3) === 3);

check(
  'ส่งวันอาทิตย์ → สรุปสัปดาห์ที่จบวันนั้น',
  weekAnchorForSendDay('2026-06-14') === '2026-06-14',
  weekAnchorForSendDay('2026-06-14'),
);
check(
  'ส่งวันจันทร์ → ย้อนไปวันอาทิตย์ที่เพิ่งจบ',
  weekAnchorForSendDay('2026-06-15') === '2026-06-14' &&
    weekRange(weekAnchorForSendDay('2026-06-15')).startKey === '2026-06-08',
  JSON.stringify(weekRange(weekAnchorForSendDay('2026-06-15'))),
);
check(
  'ส่งวันเสาร์ → ย้อนไปวันอาทิตย์ต้นสัปดาห์',
  weekAnchorForSendDay('2026-06-20') === '2026-06-14',
  weekAnchorForSendDay('2026-06-20'),
);

const wA = msUntilNextWeeklyTime('23:59', 'Asia/Bangkok', new Date('2026-11-05T10:00:00Z'), 0);
check('สัปดาห์ถัดไป (พฤหัส→อาทิตย์) ~78.98 ชม.', wA > 78 * 3600000 && wA < 80 * 3600000, String(wA));
const wB = msUntilNextWeeklyTime('23:59', 'Asia/Bangkok', new Date('2026-11-08T16:00:00Z'), 0);
check('วันอาทิตย์ 23:00 → อีก 59 นาที', wB > 58 * 60000 && wB < 60 * 60000, String(wB));
const wC = msUntilNextWeeklyTime('23:59', 'Asia/Bangkok', new Date('2026-11-08T16:59:30Z'), 0);
check('เลยเวลาแล้ว → เลื่อนไปสัปดาห์หน้า', wC > 6 * 86400000 && wC < 7 * 86400000, String(wC));

const mA = msUntilNextMonthlyTime('23:59', 'Asia/Bangkok', new Date('2026-11-05T10:00:00Z'));
check('สิ้นเดือน พ.ย. ~25 วัน', mA > 25 * 86400000 && mA < 26 * 86400000, String(mA));
const mB = msUntilNextMonthlyTime('23:59', 'Asia/Bangkok', new Date('2026-11-30T16:00:00Z'));
check('วันสุดท้ายของเดือน 23:00 → อีก 59 นาที', mB > 58 * 60000 && mB < 60 * 60000, String(mB));
const mC = msUntilNextMonthlyTime('23:59', 'Asia/Bangkok', new Date('2026-12-15T10:00:00Z'));
check('เดือน ธ.ค. → สิ้นเดือน ธ.ค.', mC > 15 * 86400000 && mC < 17 * 86400000, String(mC));
const mD = msUntilNextMonthlyTime('23:59', 'Asia/Bangkok', new Date('2026-12-31T16:59:30Z'));
check('เลยสิ้นเดือน ธ.ค. → ไปสิ้นเดือน ม.ค.', mD > 30 * 86400000 && mD < 32 * 86400000, String(mD));

// ---------- อ่านสลิปอัตโนมัติ (mock ผู้ให้บริการ) ----------
const { config } = await import('../src/config.js');
const slip = await import('../src/features/shop/slip.js');
check('ปิดอ่านสลิปเมื่อไม่มีคีย์', slip.isSlipVerifyEnabled() === false);

const easySlipMock = (payload) =>
  slip.__setFetch(async (url) => {
    if (String(url).includes('easyslip')) return { json: async () => payload };
    return { arrayBuffer: async () => new TextEncoder().encode(String(url)).buffer, headers: { get: () => 'image/png' } };
  });

config.shop.slipVerifyProvider = 'easyslip';
config.shop.slipVerifyKey = 'test-key';
easySlipMock({
  success: true,
  data: {
    amountInSlip: 500,
    isDuplicate: false,
    rawSlip: {
      transRef: 'REF-XYZ',
      date: '2026-10-15T10:00:00+07:00',
      amount: { amount: 500 },
      sender: { bank: { short: 'KBANK' }, account: { name: { th: 'นายทดสอบ ใจดี' } } },
      receiver: { bank: { short: 'SCB' }, account: { name: { th: 'ร้านสมฤทัย' } } },
    },
  },
});
calls.length = 0;
check('ส่งสลิปแบบเว้นยอด (ให้บอทอ่าน)', (await handleShopInteraction(slipSubmitInteraction(''))) === true);
const autoPost = calls.find((c) => c[0] === 'logSend');
const autoContent = autoPost?.[1]?.content || '';
check('อ่านยอดจากสลิปอัตโนมัติ (500)', store.getOrder('ch-room')?.amount === 500, String(store.getOrder('ch-room')?.amount));
check('โพสต์ข้อมูลการโอน (ธนาคารต้นทาง→ปลายทาง)', autoContent.includes('KBANK') && autoContent.includes('SCB'), autoContent.slice(0, 160));
check('โพสต์ข้อมูลผู้โอน', autoContent.includes('นายทดสอบ ใจดี'));
check('โพสต์เลขอ้างอิง', autoContent.includes('REF-XYZ'));
check('บันทึกข้อมูลโอนในออเดอร์', store.getOrder('ch-room')?.transfer?.transRef === 'REF-XYZ');
check('ยืนยันอ่านสลิปสำเร็จ', calls.some((c) => c[0] === 'editReply' && /อ่านสลิปสำเร็จ/.test(JSON.stringify(c[1]))));

easySlipMock({ success: false, error: { message: 'slip not found' } });
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('123'));
check('อ่านสลิปพังแล้วใช้ยอดที่กรอกเอง (123)', store.getOrder('ch-room')?.amount === 123, String(store.getOrder('ch-room')?.amount));
check('แจ้งเตือนเมื่ออ่านสลิปไม่ได้', calls.some((c) => c[0] === 'editReply' && /อ่านสลิปไม่ได้/.test(JSON.stringify(c[1]))));

// ---------- อ่านสลิปด้วย Gemini ----------
const geminiMock = (payload) =>
  slip.__setFetch(async (url) => {
    if (String(url).includes('generativelanguage')) return { json: async () => payload };
    return { arrayBuffer: async () => new TextEncoder().encode(String(url)).buffer, headers: { get: () => 'image/png' } };
  });

config.shop.slipVerifyProvider = 'gemini';
config.shop.slipVerifyKey = 'gemini-key';
geminiMock({
  candidates: [
    {
      content: {
        parts: [
          {
            text: '{"isSlip":true,"amount":750,"transRef":"GX-999","paidAt":"2026-10-15T11:00:00+07:00","sendingBank":"KBank","receivingBank":"SCB","senderName":"สมชาย ใจดี","receiverName":"ร้านสมฤทัย"}',
          },
        ],
      },
    },
  ],
});
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction(''));
check('Gemini อ่านยอดสลิปอัตโนมัติ (750)', store.getOrder('ch-room')?.amount === 750, String(store.getOrder('ch-room')?.amount));
check('Gemini อ่านเลขอ้างอิง', store.getOrder('ch-room')?.transfer?.transRef === 'GX-999');
check('Gemini บันทึกข้อมูลการโอน', store.getOrder('ch-room')?.transfer?.sendingBank === 'KBank');
check('Gemini ยืนยันอ่านสลิปสำเร็จ', calls.some((c) => c[0] === 'editReply' && /อ่านสลิปสำเร็จ/.test(JSON.stringify(c[1]))));

geminiMock({ candidates: [{ content: { parts: [{ text: '```json\n{"isSlip":true,"amount":222,"transRef":"GF-1"}\n```' }] } }] });
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction(''));
check('Gemini อ่าน JSON ที่ครอบ code fence ได้ (222)', store.getOrder('ch-room')?.amount === 222, String(store.getOrder('ch-room')?.amount));

geminiMock({ candidates: [{ content: { parts: [{ text: '{"isSlip":false}' }] } }] });
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('99'));
check('Gemini บอกไม่ใช่สลิป → ใช้ยอดที่กรอก (99)', store.getOrder('ch-room')?.amount === 99, String(store.getOrder('ch-room')?.amount));
check('แจ้งเตือนรูปไม่ใช่สลิป', calls.some((c) => c[0] === 'editReply' && /ไม่ใช่สลิป/.test(JSON.stringify(c[1]))));

config.shop.slipVerifyKey = '';
slip.__setFetch(null);

// ---------- แนบรูป QR ร้านในห้องออเดอร์ ----------
const qrTmp = path.join(os.tmpdir(), 'shop-qr-test.png');
fs.writeFileSync(qrTmp, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
config.shop.qrImagePath = qrTmp;
calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['theme']));
const qrSend = calls.find((c) => c[0] === 'roomSend');
check('ห้องออเดอร์แนบรูป QR ร้าน', (qrSend?.[1]?.files?.length || 0) === 1, JSON.stringify(calls.map((c) => c[0])));
check('ข้อความห้องบอกให้สแกน QR', /สแกน QR/.test(qrSend?.[1]?.content || ''), (qrSend?.[1]?.content || '').slice(0, 120));
const qrRoom = calls.find((c) => c[0] === 'channelCreate');
const qrRoomName = qrRoom?.[1]?.name;
check('ชื่อห้อง theme ใช้ชื่อย่อสินค้า', /^order-\d{4}-theme-tester$/.test(qrRoomName || ''), String(qrRoomName));
calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['inquiry']));
const inqSend = calls.find((c) => c[0] === 'roomSend');
check('ห้องสอบถามไม่แนบ QR', (inqSend?.[1]?.files?.length || 0) === 0);
const inqRoom = calls.find((c) => c[0] === 'channelCreate');
check(
  'ชื่อห้อง inquiry ใช้ชื่อย่อสินค้า',
  /^order-\d{4}-inquiry-tester$/.test(inqRoom?.[1]?.name || ''),
  String(inqRoom?.[1]?.name),
);
config.shop.qrImagePath = '';

// ---------- QR คอมมิชชัน (ห้องเดียว) ----------
const commissionQrTmp = path.join(os.tmpdir(), 'shop-commission-qr-test.png');
const globalQrTmp = path.join(os.tmpdir(), 'shop-global-qr-test.png');
for (const file of [commissionQrTmp, globalQrTmp]) fs.writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
const commissionProduct = store.getProduct('commission-bot');
const originalCommissionQr = commissionProduct.qrImage;

config.shop.qrImagePath = globalQrTmp;
store.upsertProduct({ ...commissionProduct, qrImage: commissionQrTmp });
calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['commission-bot']));
const commissionSend = calls.find((c) => c[0] === 'roomSend');
check(
  'คอมมิชชันแนบ QR ของบริการนั้น (ไม่ใช้ QR กลาง)',
  commissionSend?.[1]?.files?.[0]?.name === 'qr-commission-bot.png',
  JSON.stringify(commissionSend?.[1]?.files?.map((f) => f.name)),
);
check('ข้อความห้องบอกว่าเป็น QR ของบริการนี้', /QR ของบริการนี้/.test(commissionSend?.[1]?.content || ''), (commissionSend?.[1]?.content || '').slice(0, 160));
const commissionRoomQr = calls.find((c) => c[0] === 'channelCreate');
check('ชื่อห้องคอมมิชชันใช้ชื่อย่อ commission', /^order-\d{4}-commission-tester$/.test(commissionRoomQr?.[1]?.name || ''), String(commissionRoomQr?.[1]?.name));
const latestCommissionOrder = store.readOrders().filter((o) => o.productId === 'commission-bot').at(-1);
check('ห้องคอมมิชชันถูกตั้งให้จ่ายมัดจำ 50%', latestCommissionOrder?.depositPercent === 50, String(latestCommissionOrder?.depositPercent));

store.upsertProduct({ ...store.getProduct('commission-bot'), qrImage: path.join(os.tmpdir(), 'shop-qr-missing.png') });
calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['commission-bot']));
const fallbackSend = calls.find((c) => c[0] === 'roomSend');
check('QR คอมมิชชันหาย → ใช้ QR กลางแทน', fallbackSend?.[1]?.files?.[0]?.name === 'shop-qr.png', JSON.stringify(fallbackSend?.[1]?.files?.map((f) => f.name)));
check('ข้อความห้องกลับมาบอก QR ร้าน', /QR ร้าน/.test(fallbackSend?.[1]?.content || ''), '');

calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['theme']));
const themeWithGlobalQr = calls.find((c) => c[0] === 'roomSend');
check('Theme ยังใช้ QR กลาง (ไม่ถูกคอมมิชชันแก้)', themeWithGlobalQr?.[1]?.files?.[0]?.name === 'shop-qr.png', JSON.stringify(themeWithGlobalQr?.[1]?.files?.map((f) => f.name)));

store.upsertProduct({ ...store.getProduct('commission-bot'), qrImage: originalCommissionQr });
config.shop.qrImagePath = '';

// ---------- ราคาต่อหน่วย (ตั้งผ่าน Discord) + เทียบยอดสลิป ----------
const { handlePriceCommand, priceCommandJSON, PRICE_COMMAND_NAME } = await import('../src/features/shop/priceCommand.js');

check('คำสั่งตั้งราคาถูกสร้างจากสินค้า', priceCommandJSON()?.name === PRICE_COMMAND_NAME, String(priceCommandJSON()?.name));
check(
  'คำสั่งตั้งราคามีช่องเลือกห้องออเดอร์',
  (priceCommandJSON()?.options || []).some((o) => o.name === 'room' && o.type === 7),
  JSON.stringify((priceCommandJSON()?.options || []).map((o) => o.name)),
);

function priceInteraction({ staff = false, administrator = false, product = null, price = null, room = null, type = null } = {}) {
  return {
    isChatInputCommand: () => true,
    commandName: PRICE_COMMAND_NAME,
    member: {
      roles: { cache: { some: () => staff } },
      permissions: { has: (flag) => (flag === 8n ? administrator : false) },
    },
    options: {
      getString: (name) => (name === 'type' ? type : product),
      getNumber: () => price,
      getChannel: () => (room ? { id: room } : null),
    },
    reply: mkReply('reply'),
    client: client(),
  };
}

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: false }));
check('ตั้งราคา: ไม่ใช่ทีมงาน ถูกปฏิเสธ', calls.some((c) => c[0] === 'reply' && /ทีมงาน/.test(JSON.stringify(c[1]))));

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, product: 'api-key-long-island', price: 40 }));
check('ตั้งราคา: ทีมงานตั้งราคาต่อหน่วยได้', store.getProduct('api-key-long-island')?.price === 40);
check('ตั้งราคา: ตอบแบบ ephemeral', calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64));

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true }));
check('ตั้งราคา: ไม่ใส่อะไร = ดูราคาทั้งหมด', calls.some((c) => c[0] === 'reply' && /ราคาบริการ/.test(JSON.stringify(c[1]))));

calls.length = 0;
await handlePriceCommand(priceInteraction({ administrator: true }));
check(
  'ตั้งราคา: แอดมิน (Administrator) ใช้ได้',
  calls.some((c) => c[0] === 'reply' && /ราคาบริการ/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, product: 'commission-bot', price: 88 }));
check(
  'ตั้งเรตสินค้า (ไม่ใช่รายห้อง) → ไม่โพสต์ราคาในห้อง',
  !calls.some((c) => c[0] === 'send' && /แจ้งราคาสำหรับออเดอร์นี้/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);
store.setProductPrice('commission-bot', null);

// ---------- ราคาที่ตกลงต่อห้อง (บริการไม่มีเรตคงที่ เช่น Theme / Commission) ----------
function agreedThemeOrder(roomId, amount = null) {
  return {
    roomId,
    userId: 'u1',
    userName: 'tester',
    productId: 'theme',
    productName: '🎨 ◦ Theme',
    unitPrice: null,
    pricePer: 1,
    amount,
    slipUrls: amount == null ? [] : ['https://cdn.test/slip.png'],
    expected: null,
    priceMatch: null,
    dayKey: store.dayKey(),
    createdAt: new Date().toISOString(),
    closedAt: null,
  };
}
store.addOrder(agreedThemeOrder('ch-agreed-room', 500));

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-agreed-room', price: 500 }));
const agreedOk = store.getOrder('ch-agreed-room');
check('ตั้งราคาห้อง: บันทึกราคาที่ตกลง', agreedOk?.agreedPrice === 500);
check('ตั้งราคาห้อง: แนบสลิปแล้ว → เทียบตรงทันที', agreedOk?.expected === 500 && agreedOk?.priceMatch === true);
check('ตั้งราคาห้อง: ตอบแบบ ephemeral', calls.some((c) => c[0] === 'reply' && c[1]?.flags === 64));
const customerPricePost = calls.find((c) => c[0] === 'send' && /แจ้งราคาสำหรับออเดอร์นี้/.test(JSON.stringify(c[1])));
check('ตั้งราคาห้อง: โพสต์การ์ดราคาให้ลูกค้าเห็นในห้อง', Boolean(customerPricePost), JSON.stringify(calls.map((c) => c[0])));
check(
  'การ์ดราคาในห้อง: แท็กผู้ซื้อ + บอกราคา + สถานะ',
  /<@u1>/.test(customerPricePost?.[1]?.content || '') &&
    /500 ฿/.test(JSON.stringify(customerPricePost?.[1]?.embeds || [])) &&
    /ยอดตรง/.test(JSON.stringify(customerPricePost?.[1]?.embeds || [])),
  JSON.stringify(customerPricePost?.[1]?.content),
);

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-agreed-room', price: 400 }));
check('ตั้งราคาห้อง: ยอดไม่ตรง → ทำเครื่องหมายไม่ตรง', store.getOrder('ch-agreed-room')?.priceMatch === false);
check(
  'ตั้งราคาห้อง: อัปเดตราคาในห้องให้ลูกค้าเห็นด้วย',
  calls.some(
    (c) => c[0] === 'send' && /400 ฿/.test(JSON.stringify(c[1])) && /ยอดไม่ตรง/.test(JSON.stringify(c[1])),
  ),
  JSON.stringify(calls.map((c) => c[0])),
);

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-agreed-room' }));
check('ตั้งราคาห้อง: ไม่ใส่ price = ดูราคาที่ตกลง', calls.some((c) => c[0] === 'reply' && /ราคาที่ตกลง/.test(JSON.stringify(c[1]))));

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: false, room: 'ch-agreed-room', price: 999 }));
check(
  'ตั้งราคาห้อง: ไม่ใช่ทีมงานถูกปฏิเสธ',
  store.getOrder('ch-agreed-room')?.agreedPrice === 400 &&
    calls.some((c) => c[0] === 'reply' && /ทีมงาน/.test(JSON.stringify(c[1]))),
);

calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-no-order', price: 100 }));
check('ตั้งราคาห้อง: ห้องไม่มีออเดอร์ → แจ้งไม่พบ', calls.some((c) => c[0] === 'reply' && /ไม่พบออเดอร์/.test(JSON.stringify(c[1]))));

store.addOrder(agreedThemeOrder('ch-agreed-slip'));
calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-agreed-slip', price: 250 }));
const themePriceCard = calls.find(
  (c) => c[0] === 'send' && /แจ้งราคาสำหรับออเดอร์นี้/.test(JSON.stringify(c[1])),
)?.[1];
check(
  'การ์ดราคาห้องทั่วไป: ไม่มีปุ่มซ้ำกับการ์ดด้านบน',
  !themePriceCard?.components,
  JSON.stringify(themePriceCard?.components),
);
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('250', '1', 'ch-agreed-slip'));
const agreedSlip = store.getOrder('ch-agreed-slip');
check('สลิป Theme ใช้ราคาที่ตกลง (250) → ตรง', agreedSlip?.expected === 250 && agreedSlip?.priceMatch === true);

// ---------- แบบ B: API ตั้งราคา + ประเภท ภายหลัง ----------
function pendingApiOrder(roomId, orderNo) {
  return {
    roomId,
    orderNo,
    userId: 'u1',
    userName: 'tester',
    productId: 'api-key',
    productName: '🔑 ◦ API Key',
    unitPrice: null,
    pricePer: 1,
    amount: null,
    slipUrls: [],
    payments: [],
    pendingType: true,
    expected: null,
    priceMatch: null,
    dayKey: store.dayKey(),
    createdAt: new Date().toISOString(),
    closedAt: null,
  };
}

store.addOrder(pendingApiOrder('ch-api-b', 501));
calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-api-b', price: 350 }));
check(
  'API แบบ B: ไม่ระบุประเภท → ตั้งราคาไม่ได้',
  store.getOrder('ch-api-b')?.agreedPrice == null &&
    store.getOrder('ch-api-b')?.productId === 'api-key' &&
    calls.some((c) => c[0] === 'reply' && /ประเภท/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);

calls.length = 0;
await handlePriceCommand(
  priceInteraction({ staff: true, room: 'ch-api-b', price: 350, type: 'api-key-cosmo' }),
);
const apiPlanB = store.getOrder('ch-api-b');
check(
  'API แบบ B: บันทึกประเภท Cosmo',
  apiPlanB?.productId === 'api-key-cosmo' && /Cosmo/.test(apiPlanB?.productName || ''),
  JSON.stringify({ id: apiPlanB?.productId, name: apiPlanB?.productName }),
);
check('API แบบ B: ล้างสถานะรอระบุประเภท', apiPlanB?.pendingType === false);
check(
  'API แบบ B: เก็บเรต 100 ข้อความของประเภท',
  apiPlanB?.unitPrice === 79 && apiPlanB?.pricePer === 100,
  JSON.stringify({ unitPrice: apiPlanB?.unitPrice, pricePer: apiPlanB?.pricePer }),
);
check(
  'API แบบ B: override ราคาที่ตกลง 350',
  apiPlanB?.agreedPrice === 350 && apiPlanB?.expected === 350,
  JSON.stringify({ agreedPrice: apiPlanB?.agreedPrice, expected: apiPlanB?.expected }),
);
const apiPlanBCard = calls.find(
  (c) => c[0] === 'send' && /แจ้งราคาสำหรับออเดอร์นี้/.test(JSON.stringify(c[1])),
)?.[1];
const apiPlanBCardJson = JSON.stringify(apiPlanBCard?.embeds || []);
check(
  'API แบบ B: การ์ดบอกประเภท + ราคา',
  /Cosmo/.test(apiPlanBCardJson) && /350 ฿/.test(apiPlanBCardJson),
  apiPlanBCardJson.slice(0, 200),
);
check(
  'API แบบ B: การ์ดมีปุ่มแนบสลิป',
  JSON.stringify(apiPlanBCard?.components || []).includes('shop:slip'),
  JSON.stringify(apiPlanBCard?.components),
);
check(
  'API แบบ B: การ์ดราคาไม่มีปุ่มปิดห้องซ้ำ',
  !JSON.stringify(apiPlanBCard?.components || []).includes('shop:requestClose') &&
    !JSON.stringify(apiPlanBCard?.components || []).includes('shop:close'),
  JSON.stringify(apiPlanBCard?.components),
);

// override แล้ว → ยอดคิดจากราคาที่ตกลง ไม่คูณจำนวน
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('350', '5', 'ch-api-b'));
check(
  'API แบบ B: override → ใช้ราคาที่ตกลง ไม่คูณจำนวน',
  store.getOrder('ch-api-b')?.expected === 350 && store.getOrder('ch-api-b')?.priceMatch === true,
  JSON.stringify({
    expected: store.getOrder('ch-api-b')?.expected,
    priceMatch: store.getOrder('ch-api-b')?.priceMatch,
  }),
);

// เปลี่ยนชื่อห้องตามประเภท (mock channel ที่มี setName)
const renameCalls = [];
const renameInteraction = priceInteraction({
  staff: true,
  room: 'ch-api-b',
  price: 400,
  type: 'api-key-long-island',
});
renameInteraction.client = {
  channels: {
    fetch: async (id) => ({
      id,
      send: async (p) => calls.push(['send', p]),
      setName: async (name, reason) => renameCalls.push([name, reason]),
    }),
  },
};
calls.length = 0;
await handlePriceCommand(renameInteraction);
check(
  'API แบบ B: เปลี่ยนชื่อห้องตามประเภท',
  renameCalls.some(([name]) => /^order-0501-long-island-tester$/.test(name)),
  JSON.stringify(renameCalls),
);

// ประเภทอย่างเดียว (ไม่ override ราคา) → ใช้เรต 100 ข้อความเดิม
store.addOrder(pendingApiOrder('ch-api-rate', 502));
calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-api-rate', type: 'api-key-margarita' }));
const apiRate = store.getOrder('ch-api-rate');
check(
  'API แบบ B: เลือกประเภทอย่างเดียว → ใช้เรต 39/100',
  apiRate?.productId === 'api-key-margarita' &&
    apiRate?.unitPrice === 39 &&
    apiRate?.pricePer === 100 &&
    apiRate?.agreedPrice == null,
  JSON.stringify({
    id: apiRate?.productId,
    unitPrice: apiRate?.unitPrice,
    pricePer: apiRate?.pricePer,
    agreedPrice: apiRate?.agreedPrice,
  }),
);
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('117', '300', 'ch-api-rate'));
check(
  'API แบบ B: ไม่ override → คิดตามเรต 100 ข้อความ',
  store.getOrder('ch-api-rate')?.expected === 117 && store.getOrder('ch-api-rate')?.priceMatch === true,
  JSON.stringify({
    expected: store.getOrder('ch-api-rate')?.expected,
    priceMatch: store.getOrder('ch-api-rate')?.priceMatch,
  }),
);

// ---------- เทียบยอดสลิปกับ (ราคา ÷ ต่อกี่หน่วย × จำนวน) ----------
store.addOrder({
  roomId: 'ch-price',
  userId: 'u1',
  userName: 'tester',
  productId: 'api-key-long-island',
  productName: '🥃 ◦ Long Island [ Gemini Pro / Flash ]',
  unitPrice: 40,
  pricePer: 1,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('120', '3', 'ch-price'));
const okPriceOrder = store.getOrder('ch-price');
check('ยอดตรง: เก็บราคา/จำนวน/ยอดที่ควรได้', okPriceOrder?.unitPrice === 40 && okPriceOrder?.quantity === 3 && okPriceOrder?.expected === 120, JSON.stringify({ unitPrice: okPriceOrder?.unitPrice, quantity: okPriceOrder?.quantity, expected: okPriceOrder?.expected }));
check('ยอดตรง: ทำเครื่องหมายตรง', okPriceOrder?.priceMatch === true, String(okPriceOrder?.priceMatch));
check('ยอดตรง: ตอบผู้ซื้อว่ายอดตรง', calls.some((c) => c[0] === 'editReply' && /ยอดตรงกับราคา/.test(JSON.stringify(c[1]))));
check('ยอดตรง: ส่งเฉพาะบันทึก ไม่มีแจ้งเตือนปัญหา', calls.some((c) => c[0] === 'logSend' && /บันทึกการชำระเงิน/.test(JSON.stringify(c[1]))) && !calls.some((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง|สลิปต้องตรวจสอบ/.test(JSON.stringify(c[1]))), JSON.stringify(calls.map((c) => c[0])));

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('100', '3', 'ch-price'));
const badPriceOrder = store.getOrder('ch-price');
check('ยอดไม่ตรง: ทำเครื่องหมายไม่ตรง', badPriceOrder?.priceMatch === false, String(badPriceOrder?.priceMatch));
check('ยอดไม่ตรง: แจ้งทีมงานเข้าช่อง log', calls.some((c) => c[0] === 'logSend'), JSON.stringify(calls.map((c) => c[0])));
const mismatchNotice = calls.find((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง/.test(JSON.stringify(c[1])))?.[1]?.content || '';
check('ยอดไม่ตรง: แจ้งยอดที่ควรได้ 120', mismatchNotice.includes('120'), mismatchNotice.slice(0, 120));
check('ยอดไม่ตรง: แจ้งยอดจากสลิป 100', mismatchNotice.includes('100'));
check('ยอดไม่ตรง: ไม่เตือนผู้ซื้อ', !calls.some((c) => c[0] === 'editReply' && /ยอดไม่ตรง/.test(JSON.stringify(c[1]))));

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('999', '', 'ch-price'));
check('ไม่ใส่จำนวน = 1 หน่วย (999 != 40)', store.getOrder('ch-price')?.quantity === 1 && store.getOrder('ch-price')?.priceMatch === false);

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('50', '1', 'ch-unknown-room'));
check('ห้องไม่มีออเดอร์ → ไม่เทียบราคา (ไม่มีแจ้งเตือนปัญหา)', !calls.some((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง|สลิปต้องตรวจสอบ/.test(JSON.stringify(c[1]))));

// ---------- ราคาแบบเรต/100 ข้อความ (สินค้าคีย์จริง) ----------
store.addOrder({
  roomId: 'ch-per',
  userId: 'u1',
  userName: 'tester',
  productId: 'api-key-margarita',
  productName: '🍹 ◦ Margarita [ Gemini Flash ล้วน ]',
  unitPrice: 39,
  pricePer: 100,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('117', '300', 'ch-per'));
const perOrder = store.getOrder('ch-per');
check('เรต/100: 300 ข้อความ × 39 = 117 ตรง', perOrder?.expected === 117 && perOrder?.priceMatch === true, JSON.stringify({ expected: perOrder?.expected, priceMatch: perOrder?.priceMatch }));

calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('195', '5', 'ch-per'));
check('เรต/100: ผู้ซื้อกรอก 5 (ไม่ใช่ 500) → ไม่ตรง แจ้งทีมงาน', store.getOrder('ch-per')?.priceMatch === false && calls.some((c) => c[0] === 'logSend'));
const perNotice = calls.find((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง/.test(JSON.stringify(c[1])))?.[1]?.content || '';
check('เรต/100: แจ้งเตือนบอกเรต / 100 ข้อความ', perNotice.includes('/ 100 ข้อความ'), perNotice.slice(0, 200));

calls.length = 0;
await handleShopInteraction(slipSelectInteraction('400', '156', 'ch-per'));
check('เลือกแพ็กจากเมนู: 400 ข้อความ ของ 39฿ = 156 ตรง', store.getOrder('ch-per')?.quantity === 400 && store.getOrder('ch-per')?.expected === 156 && store.getOrder('ch-per')?.priceMatch === true, JSON.stringify({ qty: store.getOrder('ch-per')?.quantity, expected: store.getOrder('ch-per')?.expected }));

// ---------- กันสลิปซ้ำ (transRef) ----------
config.shop.slipVerifyKey = 'gemini-key';
config.shop.slipVerifyProvider = 'gemini';
geminiMock({
  candidates: [
    {
      content: {
        parts: [
          { text: '{"isSlip":true,"amount":39,"transRef":"DUP-X1","paidAt":"2026-10-17T12:00:00+07:00"}' },
        ],
      },
    },
  ],
});
store.addOrder({
  roomId: 'ch-dupa',
  userId: 'u1',
  productId: 'api-key-margarita',
  productName: '🍹 ◦ Margarita [ Gemini Flash ล้วน ]',
  unitPrice: 39,
  pricePer: 100,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('39', '100', 'ch-dupa'));
check('ส่งสลิปครั้งแรกลงทะเบียน transRef', store.getOrder('ch-dupa')?.priceMatch === true);
store.addOrder({
  roomId: 'ch-dupb',
  userId: 'u1',
  productId: 'api-key-margarita',
  productName: '🍹 ◦ Margarita [ Gemini Flash ล้วน ]',
  unitPrice: 39,
  pricePer: 100,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('39', '100', 'ch-dupb'));
check('ส่งสลิปซ้ำ (transRef เดียว) → แจ้งทีมงาน', calls.some((c) => c[0] === 'logSend'), JSON.stringify(calls.map((c) => c[0])));
const dupNotice = calls.find((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง|สลิปต้องตรวจสอบ/.test(JSON.stringify(c[1])))?.[1]?.content || '';
check('แจ้งเตือน "สลิปนี้เคยถูกใช้แล้ว"', dupNotice.includes('เคยถูกใช้แล้ว'), dupNotice.slice(0, 200));

// ---------- สลิปเก่า (paidAt มากกว่า 24 ชม.) ----------
config.shop.slipVerifyKey = 'gemini-key';
config.shop.slipVerifyProvider = 'gemini';
geminiMock({
  candidates: [
    {
      content: {
        parts: [
          { text: '{"isSlip":true,"amount":39,"transRef":"OLD-Y1","paidAt":"2026-10-15T00:00:00+07:00"}' },
        ],
      },
    },
  ],
});
store.addOrder({
  roomId: 'ch-old',
  userId: 'u1',
  productId: 'api-key-margarita',
  productName: '🍹 ◦ Margarita [ Gemini Flash ล้วน ]',
  unitPrice: 39,
  pricePer: 100,
  amount: null,
  slipUrls: [],
  dayKey: store.dayKey(),
  createdAt: new Date().toISOString(),
  closedAt: null,
});
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('39', '', 'ch-old'));
check('สลิปเก่า → แจ้งทีมงาน', calls.some((c) => c[0] === 'logSend'));
const oldNotice = calls.find((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง|สลิปต้องตรวจสอบ/.test(JSON.stringify(c[1])))?.[1]?.content || '';
check('แจ้งเตือน "สลิปเก่า"', oldNotice.includes('สลิปเก่า'), oldNotice.slice(0, 200));

// ---------- โหมดไม่แท็กทีมงาน (ไว้เทส) ----------
config.shop.mentionStaff = false;
calls.length = 0;
await handleShopInteraction(selectInteraction('shop:product', ['theme']));
const quietSend = calls.find((c) => c[0] === 'roomSend');
check('โหมดไม่แท็ก: ห้องออเดอร์ไม่แท็กทีมงาน', !(quietSend?.[1]?.content || '').includes('<@&role-staff>'), (quietSend?.[1]?.content || '').slice(0, 40));
const themeRoom = calls.find((c) => c[0] === 'channelCreate');
check(
  'ห้องถัดไปได้ลำดับใหม่ + ชื่อย่อสินค้า theme',
  /^order-\d{4}-theme-tester$/.test(themeRoom?.[1]?.name || '') && themeRoom?.[1]?.name !== qrRoomName,
  String(themeRoom?.[1]?.name),
);
config.shop.mentionStaff = true;

// ---------- มัดจำ 50% ของคอมมิชชัน (จ่าย 2 งวด) ----------
const { buildSheetSummary, buildSheetOrderRow } = await import('../src/services/googleSheet.js');
config.shop.slipVerifyProvider = 'easyslip';
config.shop.slipVerifyKey = 'test-key';
const depositSlipMock = (amount, ref, date = '2026-11-27T10:00:00+07:00') =>
  easySlipMock({
    success: true,
    data: {
      amountInSlip: amount,
      isDuplicate: false,
      rawSlip: {
        transRef: ref,
        date,
        amount: { amount },
        sender: { bank: { short: 'KBANK' }, account: { name: { th: 'นายทดสอบ ใจดี' } } },
        receiver: { bank: { short: 'SCB' }, account: { name: { th: 'ร้านสมฤทัย' } } },
      },
    },
  });

function depositOrder(roomId) {
  return {
    roomId,
    userId: 'u1',
    userName: 'tester',
    productId: 'commission-bot-2',
    productName: '👤 ◦ คอมมิชชัน 2',
    unitPrice: null,
    pricePer: 1,
    amount: null,
    lastAmount: null,
    slipUrls: [],
    payments: [],
    depositPercent: 50,
    depositAmount: null,
    balanceAmount: null,
    depositPaid: false,
    balancePaid: false,
    fullyPaid: false,
    expected: null,
    priceMatch: null,
    dayKey: store.dayKey(),
    createdAt: new Date().toISOString(),
    closedAt: null,
  };
}

store.addOrder(depositOrder('ch-deposit'));
calls.length = 0;
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-deposit', price: 1000 }));
const depositSet = store.getOrder('ch-deposit');
check(
  'มัดจำ: ตั้งราคา 1000 → มัดจำ 500 / คงเหลือ 500',
  depositSet?.depositAmount === 500 && depositSet?.balanceAmount === 500,
  JSON.stringify({ deposit: depositSet?.depositAmount, balance: depositSet?.balanceAmount }),
);
check('มัดจำ: งวดแรกที่ต้องจ่าย = 500', depositSet?.expected === 500, String(depositSet?.expected));
const depositCard = calls.find((c) => c[0] === 'send' && /แจ้งราคาสำหรับออเดอร์นี้/.test(JSON.stringify(c[1])))?.[1];
const depositCardText = JSON.stringify(depositCard || {});
check(
  'การ์ดราคาโชว์มัดจำ/คงเหลือ/งวดปัจจุบัน',
  /มัดจำ 50% : 500 ฿/.test(depositCardText) &&
    /คงเหลือ : 500 ฿/.test(depositCardText) &&
    /งวดที่ต้องจ่ายตอนนี้ : มัดจำ 50% · 500 ฿/.test(depositCardText),
  depositCardText.slice(0, 300),
);

depositSlipMock(500, 'DEP-1', '2026-11-17T10:00:00+07:00');
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('500', '1', 'ch-deposit'));
const dep1 = store.getOrder('ch-deposit');
check('มัดจำ: สลิปใบแรกเทียบ 500 → ตรง', dep1?.expected === 500 && dep1?.priceMatch === true && dep1?.amount === 500);
check('มัดจำ: จ่ายมัดจำแล้ว แต่ยังไม่ครบ', dep1?.depositPaid === true && dep1?.balancePaid === false && dep1?.fullyPaid !== true);
check('มัดจำ: บันทึกประวัติงวด deposit', dep1?.payments?.[0]?.stage === 'deposit', JSON.stringify(dep1?.payments));
check(
  'ข้อความในห้องบอกงวดที่ชำระ + ยอดที่ต้องจ่ายต่อ',
  calls.some(
    (c) =>
      c[0] === 'logSend' &&
      /งวดที่ชำระ : มัดจำ 50%/.test(JSON.stringify(c[1])) &&
      /งวดถัดไปที่ต้องจ่าย : 500 ฿/.test(JSON.stringify(c[1])),
  ),
  JSON.stringify(calls.map((c) => c[0])),
);
check('สถานะหลังจ่ายมัดจำ = ตรง (มัดจำ)', slipCheckStatus(dep1).label === 'ตรง (มัดจำ)', slipCheckStatus(dep1).label);
check('มัดจำ: วันที่เก็บมาจากสลิป (17 พ.ย. ไม่ใช่วันที่แนบ)', dep1?.payments?.[0]?.dayKey === '2026-11-17', String(dep1?.payments?.[0]?.dayKey));
check(
  'มัดจำโอนเมื่อ 10 วันก่อน → ไม่แจ้ง "สลิปเก่า"',
  !calls.some((c) => c[0] === 'logSend' && /สลิปเก่า/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);

depositSlipMock(500, 'DEP-2');
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('500', '1', 'ch-deposit'));
const dep2 = store.getOrder('ch-deposit');
check('มัดจำ: สลิปใบที่สองเทียบยอดคงเหลือ 500', dep2?.payments?.[1]?.expected === 500 && dep2?.payments?.[1]?.match === true);
check('มัดจำ: จ่ายครบ 1000 → ทำเครื่องหมายชำระครบ', dep2?.amount === 1000 && dep2?.fullyPaid === true && dep2?.balancePaid === true);
check('มัดจำ: ประวัติมี 2 งวด (deposit → balance)', dep2?.payments?.length === 2 && dep2?.payments?.[1]?.stage === 'balance');
check('สถานะหลังชำระครบ = ตรง', slipCheckStatus(dep2).label === 'ตรง', slipCheckStatus(dep2).label);
check(
  'ข้อความในห้องแจ้งชำระครบแล้ว',
  calls.some((c) => c[0] === 'logSend' && /ชำระครบตามราคาที่ตกลงแล้ว/.test(JSON.stringify(c[1]))),
  JSON.stringify(calls.map((c) => c[0])),
);
check('งวดที่สอง: วันที่โอน = วันนี้', dep2?.payments?.[1]?.dayKey === '2026-11-27', String(dep2?.payments?.[1]?.dayKey));

const depositDayRows = store
  .listOrdersInRange('2026-11-17', '2026-11-27')
  .filter((o) => o.roomId === 'ch-deposit');
const splitRows = store.expandOrdersByPaymentDay(depositDayRows);
check('สรุปยอด: ออเดอร์เดียวมี 2 งวด → แยกเป็น 2 แถว', splitRows.length === 2, String(splitRows.length));
check(
  'สรุปยอด: แยกยอด/วันที่โอนของแต่ละงวดถูกต้อง',
  splitRows[0]?.amount === 500 &&
    splitRows[0]?.dayKey === '2026-11-17' &&
    splitRows[1]?.amount === 500 &&
    splitRows[1]?.dayKey === '2026-11-27',
  JSON.stringify(splitRows.map((r) => ({ amount: r.amount, dayKey: r.dayKey }))),
);
check('สรุปยอดช่วง 11 วัน = 1000', buildSheetSummary(splitRows).total === 1000, String(buildSheetSummary(splitRows).total));
const day2Orders = store.listOrdersInRange('2026-11-27', '2026-11-27').filter((o) => o.roomId === 'ch-deposit');
check('สรุปยอดวันที่ 27 พ.ย. เจอออเดอร์ที่เปิดห้องวันอื่น', day2Orders.length === 1, String(day2Orders.length));
const day2Summary = buildSheetSummary(day2Orders, { startKey: '2026-11-27', endKey: '2026-11-27' });
check('สรุปยอดวันที่ 27 พ.ย. = 500 (ไม่ใช่ 1000)', day2Summary.total === 500, String(day2Summary.total));
const sheetRowNotes = buildSheetOrderRow(dep2).warnings;
check(
  'ชีตระบุวันที่โอนของทุกงวด',
  /2026-11-17/.test(sheetRowNotes) && /2026-11-27/.test(sheetRowNotes),
  sheetRowNotes,
);

store.addOrder(depositOrder('ch-deposit-full'));
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-deposit-full', price: 1000 }));
depositSlipMock(1000, 'DEP-FULL');
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('1000', '1', 'ch-deposit-full'));
const depFull = store.getOrder('ch-deposit-full');
check('จ่ายเต็มรอบเดียว → เทียบกับราคา 1000', depFull?.payments?.[0]?.expected === 1000 && depFull?.priceMatch === true);
check('จ่ายเต็มรอบเดียว → ถือว่าชำระครบ', depFull?.fullyPaid === true && depFull?.depositPaid === true && depFull?.balancePaid === true);

store.addOrder(depositOrder('ch-deposit-bad'));
await handlePriceCommand(priceInteraction({ staff: true, room: 'ch-deposit-bad', price: 1000 }));
depositSlipMock(400, 'DEP-BAD');
calls.length = 0;
await handleShopInteraction(slipSubmitInteraction('400', '1', 'ch-deposit-bad'));
const depBad = store.getOrder('ch-deposit-bad');
check('มัดจำไม่ตรง → แจ้งทีมงาน', calls.some((c) => c[0] === 'logSend'), JSON.stringify(calls.map((c) => c[0])));
check('มัดจำไม่ตรง → ยังไม่ทำเครื่องหมายจ่ายมัดจำ', depBad?.expected === 500 && depBad?.priceMatch === false && depBad?.depositPaid !== true);
check('แจ้งเตือนระบุงวดที่ชำระ', /งวดที่ชำระ : มัดจำ 50%/.test(calls.find((c) => c[0] === 'logSend' && /ยอดสลิปไม่ตรง/.test(JSON.stringify(c[1])))?.[1]?.content || ''));

console.log(failed === 0 ? '\nผ่านทั้งหมด ✅' : `\nมี ${failed} รายการที่ไม่ผ่าน ❌`);
process.exit(failed === 0 ? 0 : 1);
