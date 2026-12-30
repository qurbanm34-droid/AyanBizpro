import {GoogleGenAI} from '@google/genai';
import 'dotenv/config';
import express, {type Request, type Response, type NextFunction} from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {
  generateJoinCode,
  hashPassword,
  isEnvDevConfigured,
  loadDb,
  makeServerId,
  publicUser,
  sanitizeString,
  sanitizeUsername,
  sanitizePermissions,
  saveDb,
  signSession,
  verifyPassword,
  verifySession,
  type BusinessApprovalStatus,
  type SessionPayload,
  type StaffRoleName,
} from './server/authStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
}

function sanitizeText(value: unknown, maxLen = 4000): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

async function startServer() {
  const app = express();
  app.use(express.json({limit: '12mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'IPKbizpro Server',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // Smart Business & Stock Assistant
  app.post('/api/ai/assistant', async (req, res) => {
    try {
      const message = sanitizeText(req.body?.message, 2500);
      const language = req.body?.language === 'ur' ? 'ur' : 'en';
      const context = req.body?.context && typeof req.body.context === 'object' ? req.body.context : {};

      if (!message) {
        return res.status(400).json({error: 'Message is required.'});
      }

      const ai = getGeminiClient();
      const contextJson = JSON.stringify(context).slice(0, 6000);
      const systemInstruction =
        language === 'ur'
          ? 'You are IPKbizpro Smart Business Assistant for Israr Business. Answer clearly and concisely in Urdu (with numbers and currency as given). Use the provided shop snapshot accurately. Give practical, actionable shopkeeper advice on stock, sales, udhar recovery, expenses, and profit. Never invent figures not present in the snapshot.'
          : 'You are IPKbizpro Smart Business Assistant for Israr Business. Answer clearly and concisely in plain English (or Roman Urdu if the user writes in Roman Urdu). Use the provided shop snapshot accurately. Give practical, actionable advice on stock, sales, udhar recovery, expenses, Roznamcha, and profit margins. Never invent figures not present in the snapshot.';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: `Business Snapshot (live data):\n${contextJson}\n\nUser Question:\n${message}`,
        generation_config: {thinking_level: 'low'},
        store: false,
      });

      return res.json({
        reply: interaction.output_text || 'No response generated.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      console.error('AI assistant error:', msg);
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({error: msg});
    }
  });

  // AI Stock Helper (suggest SKU, category, margin, restock qty, barcode)
  app.post('/api/ai/stock-helper', async (req, res) => {
    try {
      const productName = sanitizeText(req.body?.productName, 200);
      const costPrice = Number(req.body?.costPrice) || 0;
      const currency = sanitizeText(req.body?.currency, 10) || 'Rs';

      if (!productName) {
        return res.status(400).json({error: 'Product name is required.'});
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are a retail inventory specialist. Return structured product metadata suggestions suitable for a Pakistani/South Asian multi-category shop ERP. Keep suggested SKU short uppercase alphanumeric.',
        input: `Product: "${productName}". Cost price: ${currency} ${costPrice}. Suggest category, brand (if obvious else General), short SKU, suggested retail sale price (reasonable 15-30% margin if cost > 0), unit (pcs/pack/kg/box/ltr), min low-stock alert level, and a concise tip.`,
        generation_config: {thinking_level: 'minimal'},
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              category: {type: 'string'},
              brand: {type: 'string'},
              sku: {type: 'string'},
              unit: {type: 'string'},
              suggestedSalePrice: {type: 'number'},
              suggestedMinStock: {type: 'number'},
              tip: {type: 'string'},
            },
            required: ['category', 'brand', 'sku', 'unit', 'suggestedSalePrice', 'suggestedMinStock', 'tip'],
          },
        },
      });

      const raw = interaction.output_text?.trim() || '{}';
      return res.json(JSON.parse(raw));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Stock helper failed.';
      console.error('AI stock helper error:', msg);
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({error: msg});
    }
  });

  // Multimodal Photo / PDF Parser for Ledger Import, Stock Lists, or Receipts
  app.post('/api/ai/parse-document', async (req, res) => {
    try {
      const base64Data = typeof req.body?.data === 'string' ? req.body.data.replace(/^data:[^;]+;base64,/, '') : '';
      const mimeType = sanitizeText(req.body?.mimeType, 60).toLowerCase();
      const mode = req.body?.mode === 'stock' ? 'stock' : req.body?.mode === 'receipt' ? 'receipt' : 'ledger';

      if (!base64Data || !ALLOWED_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({error: 'Please upload a valid JPEG, PNG, WebP image, or PDF document.'});
      }
      if (base64Data.length > 10_000_000) {
        return res.status(400).json({error: 'File is too large. Please upload a file smaller than 7 MB.'});
      }

      const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType;
      const contentType = normalizedMime === 'application/pdf' ? 'document' : 'image';

      const promptMap = {
        ledger:
          'Extract all customer/supplier ledger (Khata) rows from this image/PDF. Return partyName, type ("credit" for udhar/debit given to customer or bill payable, "payment" for amount received/paid), amount (numeric), date (YYYY-MM-DD if visible else today), and full untruncated note.',
        stock:
          'Extract all stock/inventory items from this invoice or price list image/PDF. Return name, sku (if visible), category, qty (numeric), costPrice (numeric), salePrice (numeric, 0 if missing), and unit.',
        receipt:
          'Extract receipt/expense details from this image/PDF. Return title/vendor, category, amount (numeric), date (YYYY-MM-DD if visible), and note.',
      };

      const schemaMap = {
        ledger: {
          type: 'object',
          properties: {
            summary: {type: 'string'},
            entries: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  partyName: {type: 'string'},
                  entryType: {type: 'string'},
                  amount: {type: 'number'},
                  date: {type: 'string'},
                  note: {type: 'string'},
                },
                required: ['partyName', 'entryType', 'amount', 'note'],
              },
            },
          },
          required: ['summary', 'entries'],
        },
        stock: {
          type: 'object',
          properties: {
            summary: {type: 'string'},
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {type: 'string'},
                  sku: {type: 'string'},
                  category: {type: 'string'},
                  qty: {type: 'number'},
                  costPrice: {type: 'number'},
                  salePrice: {type: 'number'},
                  unit: {type: 'string'},
                },
                required: ['name', 'qty', 'costPrice'],
              },
            },
          },
          required: ['summary', 'items'],
        },
        receipt: {
          type: 'object',
          properties: {
            summary: {type: 'string'},
            entries: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: {type: 'string'},
                  category: {type: 'string'},
                  amount: {type: 'number'},
                  date: {type: 'string'},
                  note: {type: 'string'},
                },
                required: ['title', 'amount'],
              },
            },
          },
          required: ['summary', 'entries'],
        },
      };

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: contentType,
            mime_type: normalizedMime,
            data: base64Data,
          } as {type: 'image' | 'document'; mime_type: string; data: string},
          {
            type: 'text',
            text: promptMap[mode],
          },
        ],
        generation_config: {thinking_level: 'low'},
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: schemaMap[mode],
        },
      });

      const raw = interaction.output_text?.trim() || '{"summary":"No items extracted","entries":[],"items":[]}';
      return res.json(JSON.parse(raw));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Document parsing failed.';
      console.error('AI parse document error:', msg);
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({error: msg});
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  // Custom Username / Password Auth, Developer Approval & Multi-Device Sync
  // ──────────────────────────────────────────────────────────────────────────

  type AuthRequest = Request & {session?: SessionPayload};

  function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const session = token ? verifySession(token) : null;
    if (!session) {
      return res.status(401).json({error: 'Please sign in with your username and password.'});
    }
    req.session = session;
    next();
  }

  function requireRole(roles: SessionPayload['role'][]) {
    return (req: AuthRequest, res: Response, next: NextFunction) => {
      if (!req.session || !roles.includes(req.session.role)) {
        return res.status(403).json({error: 'Access denied for your account role.'});
      }
      next();
    };
  }

  app.get('/api/auth/status', (_req, res) => {
    const db = loadDb();
    const envDevConfigured = isEnvDevConfigured();
    const hasClaimedDev = db.users.some((u) => u.role === 'developer');
    res.json({
      developerClaimed: envDevConfigured || hasClaimedDev,
      envDevConfigured,
      businessCount: db.businesses.length,
    });
  });

  // One-time Developer bootstrap (locked once claimed or when DEV_ADMIN_PASSWORD env var is set)
  app.post('/api/auth/setup-developer', (req, res) => {
    if (isEnvDevConfigured()) {
      return res.status(409).json({error: 'Developer account is already configured via environment secrets.'});
    }
    const db = loadDb();
    if (db.users.some((u) => u.role === 'developer')) {
      return res.status(409).json({error: 'Developer account has already been claimed.'});
    }
    const username = sanitizeUsername(req.body?.username);
    const displayName = sanitizeString(req.body?.displayName, 80) || 'Developer Admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (username.length < 3 || password.length < 6) {
      return res.status(400).json({error: 'Username must be 3+ characters and password 6+ characters.'});
    }
    const {hash, salt} = hashPassword(password);
    const devUser = {
      id: makeServerId('dev'),
      username,
      displayName,
      passwordHash: hash,
      salt,
      role: 'developer' as const,
      staffRole: 'Owner' as const,
      businessId: null,
      active: true,
      createdAt: new Date().toISOString(),
    };
    db.users.push(devUser);
    saveDb(db);
    const token = signSession({
      sub: devUser.id,
      username: devUser.username,
      displayName: devUser.displayName,
      role: devUser.role,
      staffRole: devUser.staffRole,
      businessId: null,
    });
    return res.json({token, user: publicUser(devUser), business: null});
  });

  // Register a new business request (starts as 'pending' until Developer approves)
  app.post('/api/auth/register-business', (req, res) => {
    const businessName = sanitizeString(req.body?.businessName, 120);
    const ownerName = sanitizeString(req.body?.ownerName, 100);
    const phone = sanitizeString(req.body?.phone, 40);
    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!businessName || username.length < 3 || password.length < 6) {
      return res.status(400).json({error: 'Provide business name, username (3+ chars), and password (6+ chars).'});
    }
    const db = loadDb();
    if (db.users.some((u) => u.username === username)) {
      return res.status(409).json({error: 'Username is already taken.'});
    }
    const now = new Date().toISOString();
    const biz = {
      id: makeServerId('biz'),
      name: businessName,
      ownerName: ownerName || businessName,
      phone,
      status: 'pending' as BusinessApprovalStatus,
      maxUsers: 5,
      joinCode: generateJoinCode(),
      createdAt: now,
      updatedAt: now,
    };
    const {hash, salt} = hashPassword(password);
    const adminUser = {
      id: makeServerId('adm'),
      username,
      displayName: ownerName || businessName,
      passwordHash: hash,
      salt,
      role: 'admin' as const,
      staffRole: 'Owner' as const,
      businessId: biz.id,
      active: true,
      createdAt: now,
    };
    db.businesses.push(biz);
    db.users.push(adminUser);
    saveDb(db);
    return res.status(201).json({
      message: 'Business request submitted! Waiting for Developer approval.',
      business: biz,
      user: publicUser(adminUser),
    });
  });

  // Username & Password Login
  app.post('/api/auth/login', (req, res) => {
    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) {
      return res.status(400).json({error: 'Username and password are required.'});
    }

    // Environment-configured Developer account takes precedence
    if (isEnvDevConfigured()) {
      const envUser = sanitizeUsername(process.env.DEV_ADMIN_USERNAME);
      const envPass = process.env.DEV_ADMIN_PASSWORD || '';
      if (username === envUser) {
        const a = Buffer.from(password);
        const b = Buffer.from(envPass);
        if (a.length === b.length && a.equals(b)) {
          const token = signSession({
            sub: 'env_developer',
            username: envUser,
            displayName: 'Developer Admin',
            role: 'developer',
            staffRole: 'Owner',
            businessId: null,
          });
          return res.json({
            token,
            user: {
              id: 'env_developer',
              username: envUser,
              displayName: 'Developer Admin',
              role: 'developer',
              staffRole: 'Owner',
              businessId: null,
              active: true,
            },
            business: null,
          });
        }
        return res.status(401).json({error: 'Invalid username or password.'});
      }
    }

    const db = loadDb();
    const user = db.users.find((u) => u.username === username);
    if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
      return res.status(401).json({error: 'Invalid username or password.'});
    }
    if (!user.active) {
      return res.status(403).json({error: 'This user account has been disabled by your Admin.'});
    }
    const biz = user.businessId ? db.businesses.find((b) => b.id === user.businessId) || null : null;
    if (user.role !== 'developer' && biz && biz.status === 'suspended') {
      return res.status(403).json({error: 'This business is currently suspended by the Developer.'});
    }
    const token = signSession({
      sub: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      staffRole: user.staffRole,
      businessId: user.businessId,
    });
    return res.json({token, user: publicUser(user), business: biz});
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    const s = req.session!;
    const db = loadDb();
    const biz = s.businessId ? db.businesses.find((b) => b.id === s.businessId) || null : null;
    if (biz && !biz.joinCode) {
      biz.joinCode = generateJoinCode();
      saveDb(db);
    }
    res.json({
      user: {
        id: s.sub,
        username: s.username,
        displayName: s.displayName,
        role: s.role,
        staffRole: s.staffRole,
        businessId: s.businessId,
      },
      business: biz,
    });
  });

  // Join an existing approved business using the Main User's Link Code (for linking phones / laptops)
  app.post('/api/auth/join-business', (req, res) => {
    const rawCode = typeof req.body?.joinCode === 'string' ? req.body.joinCode.trim().toUpperCase() : '';
    const displayName = sanitizeString(req.body?.displayName, 80);
    const deviceName = sanitizeString(req.body?.deviceName, 80) || 'Linked Device';
    const deviceId = sanitizeString(req.body?.deviceId, 80) || makeServerId('dv');
    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!rawCode || !displayName || username.length < 3 || password.length < 6) {
      return res.status(400).json({error: 'Provide Link Code, your Name, Username (3+ chars), and Password (6+ chars).'});
    }
    const db = loadDb();
    const biz = db.businesses.find((b) => (b.joinCode || '').toUpperCase() === rawCode);
    if (!biz) {
      return res.status(404).json({error: 'Invalid Link Code. Ask the Main User (Admin) for the correct code.'});
    }
    if (biz.status !== 'approved') {
      return res.status(403).json({error: 'This business is not approved or is currently blocked by the Developer.'});
    }
    const existingCount = db.users.filter((u) => u.businessId === biz.id).length;
    if (existingCount >= biz.maxUsers) {
      return res.status(403).json({error: `Device/user limit reached (${biz.maxUsers}). Ask the Developer to increase seats.`});
    }
    if (db.users.some((u) => u.username === username)) {
      return res.status(409).json({error: 'Username is already taken. Choose another username.'});
    }
    const now = new Date().toISOString();
    const {hash, salt} = hashPassword(password);
    const staffUser = {
      id: makeServerId('usr'),
      username,
      displayName,
      passwordHash: hash,
      salt,
      role: 'staff' as const,
      staffRole: 'Salesperson' as const,
      businessId: biz.id,
      active: true,
      createdAt: now,
    };
    db.users.push(staffUser);
    const devList = db.devices[biz.id] || [];
    const devRec = {deviceId, deviceName, username, lastSeenAt: now};
    const idx = devList.findIndex((d) => d.deviceId === deviceId);
    if (idx >= 0) devList[idx] = devRec;
    else devList.unshift(devRec);
    db.devices[biz.id] = devList.slice(0, 50);
    saveDb(db);
    const token = signSession({
      sub: staffUser.id,
      username: staffUser.username,
      displayName: staffUser.displayName,
      role: staffUser.role,
      staffRole: staffUser.staffRole,
      businessId: biz.id,
    });
    return res.status(201).json({
      token,
      user: publicUser(staffUser),
      business: biz,
      devices: db.devices[biz.id],
    });
  });

  // Regenerate a business's Device Link Code (Admin or Developer)
  app.post('/api/admin/business/regenerate-code', requireAuth, requireRole(['admin', 'developer']), (req: AuthRequest, res) => {
    const s = req.session!;
    const targetBizId = s.role === 'developer' && typeof req.body?.businessId === 'string'
      ? req.body.businessId
      : s.businessId;
    if (!targetBizId) return res.status(400).json({error: 'Business ID required.'});
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === targetBizId);
    if (!biz) return res.status(404).json({error: 'Business not found.'});
    biz.joinCode = generateJoinCode();
    biz.updatedAt = new Date().toISOString();
    saveDb(db);
    res.json({business: biz, joinCode: biz.joinCode});
  });

  // Developer routes (Approve/Allow Businesses & create Business Admin accounts)
  app.get('/api/dev/businesses', requireAuth, requireRole(['developer']), (_req, res) => {
    const db = loadDb();
    let changed = false;
    const list = db.businesses.map((b) => {
      if (!b.joinCode) {
        b.joinCode = generateJoinCode();
        changed = true;
      }
      const members = db.users.filter((u) => u.businessId === b.id);
      const syncMeta = db.syncData[b.id];
      const devices = db.devices[b.id] || [];
      return {
        ...b,
        adminUsername: members.find((u) => u.role === 'admin')?.username || '—',
        userCount: members.length,
        connectedDevices: devices.length,
        lastSyncAt: syncMeta?.updatedAt || null,
      };
    });
    if (changed) saveDb(db);
    res.json({businesses: list});
  });

  app.post('/api/dev/businesses', requireAuth, requireRole(['developer']), (req, res) => {
    const name = sanitizeString(req.body?.name, 120);
    const ownerName = sanitizeString(req.body?.ownerName, 100) || name;
    const phone = sanitizeString(req.body?.phone, 40);
    const username = sanitizeUsername(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const maxUsers = Math.max(1, Math.min(100, Number(req.body?.maxUsers) || 10));
    if (!name || username.length < 3 || password.length < 6) {
      return res.status(400).json({error: 'Provide business name, admin username (3+ chars), and password (6+ chars).'});
    }
    const db = loadDb();
    if (db.users.some((u) => u.username === username)) {
      return res.status(409).json({error: 'Admin username already exists.'});
    }
    const now = new Date().toISOString();
    const biz = {
      id: makeServerId('biz'),
      name,
      ownerName,
      phone,
      status: 'approved' as BusinessApprovalStatus,
      maxUsers,
      joinCode: generateJoinCode(),
      createdAt: now,
      updatedAt: now,
    };
    const {hash, salt} = hashPassword(password);
    const adminUser = {
      id: makeServerId('adm'),
      username,
      displayName: ownerName,
      passwordHash: hash,
      salt,
      role: 'admin' as const,
      staffRole: 'Owner' as const,
      businessId: biz.id,
      active: true,
      createdAt: now,
    };
    db.businesses.push(biz);
    db.users.push(adminUser);
    saveDb(db);
    res.status(201).json({business: biz, admin: publicUser(adminUser)});
  });

  app.post('/api/dev/businesses/:id/status', requireAuth, requireRole(['developer']), (req, res) => {
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === req.params.id);
    if (!biz) return res.status(404).json({error: 'Business not found.'});
    const status = req.body?.status;
    if (status === 'approved' || status === 'pending' || status === 'suspended') {
      biz.status = status;
    }
    if (req.body?.maxUsers !== undefined) {
      biz.maxUsers = Math.max(1, Math.min(200, Number(req.body.maxUsers) || 5));
    }
    biz.updatedAt = new Date().toISOString();
    saveDb(db);
    res.json({business: biz});
  });

  // Business Admin routes (Connect/Manage Staff Users for their business)
  app.get('/api/admin/users', requireAuth, requireRole(['admin', 'developer']), (req: AuthRequest, res) => {
    const s = req.session!;
    const targetBizId = s.role === 'developer' && typeof req.query.businessId === 'string'
      ? req.query.businessId
      : s.businessId;
    if (!targetBizId) return res.status(400).json({error: 'Business ID required.'});
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === targetBizId);
    const users = db.users.filter((u) => u.businessId === targetBizId).map(publicUser);
    res.json({business: biz || null, users});
  });

  app.post('/api/admin/users', requireAuth, requireRole(['admin', 'developer']), (req: AuthRequest, res) => {
    const s = req.session!;
    const targetBizId = s.role === 'developer' && typeof req.body?.businessId === 'string'
      ? req.body.businessId
      : s.businessId;
    if (!targetBizId) return res.status(400).json({error: 'Business ID required.'});
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === targetBizId);
    if (!biz) return res.status(404).json({error: 'Business not found.'});
    if (s.role === 'admin' && biz.status !== 'approved') {
      return res.status(403).json({error: 'Developer must approve your business before connecting users.'});
    }
    const existingCount = db.users.filter((u) => u.businessId === targetBizId).length;
    if (existingCount >= biz.maxUsers) {
      return res.status(403).json({error: `User limit reached (${biz.maxUsers}). Contact Developer to increase limit.`});
    }
    const username = sanitizeUsername(req.body?.username);
    const displayName = sanitizeString(req.body?.displayName, 80) || username;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const allowedStaffRoles: StaffRoleName[] = ['Manager', 'Salesperson', 'Stock Manager', 'Accountant'];
    const staffRole: StaffRoleName = allowedStaffRoles.includes(req.body?.staffRole)
      ? req.body.staffRole
      : 'Salesperson';
    if (username.length < 3 || password.length < 6) {
      return res.status(400).json({error: 'Username must be 3+ chars and password 6+ chars.'});
    }
    if (db.users.some((u) => u.username === username)) {
      return res.status(409).json({error: 'Username is already taken.'});
    }
    const {hash, salt} = hashPassword(password);
    const staffUser = {
      id: makeServerId('usr'),
      username,
      displayName,
      passwordHash: hash,
      salt,
      role: 'staff' as const,
      staffRole,
      businessId: targetBizId,
      active: true,
      permissions: sanitizePermissions(req.body?.permissions),
      createdAt: new Date().toISOString(),
    };
    db.users.push(staffUser);
    saveDb(db);
    res.status(201).json({user: publicUser(staffUser)});
  });

  app.patch('/api/admin/users/:userId', requireAuth, requireRole(['admin', 'developer']), (req: AuthRequest, res) => {
    const s = req.session!;
    const db = loadDb();
    const target = db.users.find((u) => u.id === req.params.userId);
    if (!target) return res.status(404).json({error: 'User not found.'});
    if (s.role === 'admin' && target.businessId !== s.businessId) {
      return res.status(403).json({error: 'Cannot manage users from another business.'});
    }
    if (typeof req.body?.active === 'boolean' && (s.role === 'developer' ? target.role !== 'developer' : target.role !== 'admin')) {
      target.active = req.body.active;
    }
    const allowedStaffRoles: StaffRoleName[] = ['Owner', 'Manager', 'Salesperson', 'Stock Manager', 'Accountant'];
    if (allowedStaffRoles.includes(req.body?.staffRole)) {
      target.staffRole = req.body.staffRole;
      // If role changed and explicit permissions weren't sent, keep existing or reset if requested
      if (req.body?.resetPermissions === true) {
        target.permissions = undefined;
      }
    }
    if (req.body?.permissions !== undefined && target.role !== 'developer' && target.role !== 'admin') {
      const cleaned = sanitizePermissions(req.body.permissions);
      target.permissions = cleaned;
    }
    if (typeof req.body?.password === 'string' && req.body.password.length >= 6) {
      const {hash, salt} = hashPassword(req.body.password);
      target.passwordHash = hash;
      target.salt = salt;
    }
    saveDb(db);
    res.json({user: publicUser(target)});
  });

  app.delete('/api/admin/users/:userId', requireAuth, requireRole(['admin', 'developer']), (req: AuthRequest, res) => {
    const s = req.session!;
    const db = loadDb();
    const target = db.users.find((u) => u.id === req.params.userId);
    if (!target) return res.status(404).json({error: 'User not found.'});
    if (target.role === 'developer' || target.role === 'admin') {
      return res.status(400).json({error: 'Cannot delete admin or developer accounts.'});
    }
    if (s.role === 'admin' && target.businessId !== s.businessId) {
      return res.status(403).json({error: 'Cannot remove users from another business.'});
    }
    db.users = db.users.filter((u) => u.id !== target.id);
    saveDb(db);
    res.json({ok: true});
  });

  // Multi-Device Sync Push / Pull (works seamlessly with offline queue & background sync)
  app.post('/api/sync/push', requireAuth, (req: AuthRequest, res) => {
    const s = req.session!;
    const businessId = s.businessId;
    if (!businessId) return res.status(400).json({error: 'No business linked to this account.'});
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === businessId);
    if (!biz || biz.status !== 'approved') {
      return res.status(403).json({error: 'Business must be approved by Developer to sync across devices.'});
    }
    const deviceName = sanitizeString(req.body?.deviceName, 80) || 'Web Device';
    const deviceId = sanitizeString(req.body?.deviceId, 80) || makeServerId('dv');
    const now = new Date().toISOString();
    const prevVersion = db.syncData[businessId]?.version || 0;
    db.syncData[businessId] = {
      business: req.body?.business && typeof req.body.business === 'object' ? req.body.business : db.syncData[businessId]?.business || null,
      bundle: req.body?.bundle && typeof req.body.bundle === 'object' ? req.body.bundle : db.syncData[businessId]?.bundle || null,
      updatedAt: now,
      updatedBy: s.username,
      deviceName,
      version: prevVersion + 1,
    };
    const devList = db.devices[businessId] || [];
    const idx = devList.findIndex((d) => d.deviceId === deviceId);
    const devRec = {deviceId, deviceName, username: s.username, lastSeenAt: now};
    if (idx >= 0) devList[idx] = devRec;
    else devList.unshift(devRec);
    db.devices[businessId] = devList.slice(0, 50);
    saveDb(db);
    res.json({ok: true, updatedAt: now, version: prevVersion + 1, devices: db.devices[businessId]});
  });

  app.get('/api/sync/pull', requireAuth, (req: AuthRequest, res) => {
    const s = req.session!;
    const businessId = s.businessId;
    if (!businessId) return res.status(400).json({error: 'No business linked to this account.'});
    const db = loadDb();
    const biz = db.businesses.find((b) => b.id === businessId);
    if (!biz || biz.status !== 'approved') {
      return res.status(403).json({error: 'Business must be approved by Developer to sync.'});
    }
    const snap = db.syncData[businessId] || null;
    res.json({
      business: biz,
      snapshot: snap,
      devices: db.devices[businessId] || [],
    });
  });

  // Always return JSON for unmatched /api/* routes so clients never get HTML ("Unexpected token '<'")
  app.all('/api/*', (_req, res) => {
    res.status(404).json({error: 'API endpoint not found.'});
  });

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 injects /@vite/client which calls transport.connect() unconditionally
    // even when hmr/ws are false in middleware mode; disable only the WS connect call
    // while keeping CSS updateStyle, createHotContext, and injectQuery intact.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code
          .replace(
            /transport\.connect\(createHMRHandler\(handleMessage\)\);?/g,
            '/* HMR WebSocket disabled in middleware mode */',
          )
          .replace(
            /throw new SendBeforeConnectError\("send was called before connect"\);?/g,
            'return;',
          )
          .replace(
            /wsTransport\.send\(data\);?/g,
            '/* HMR send disabled in middleware mode */',
          );
        res.type('application/javascript').setHeader('Cache-Control', 'no-cache').send(patched);
      } catch {
        next();
      }
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`IPKbizpro server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start IPKbizpro server:', err);
  process.exit(1);
});
