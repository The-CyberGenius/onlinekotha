const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'kotha.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  plan TEXT NOT NULL DEFAULT 'trial',
  trial_expires_at INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  plan_renews_at INTEGER,
  ip_address TEXT,
  country TEXT,
  last_active_at INTEGER
);
`);

try { db.exec(`ALTER TABLE users ADD COLUMN last_active_at INTEGER;`); } catch (err) {}
try { db.exec(`ALTER TABLE users ADD COLUMN is_suspended INTEGER DEFAULT 0;`); } catch(e) {}

db.exec(`
CREATE TABLE IF NOT EXISTS blocked_ips (
  ip TEXT PRIMARY KEY,
  reason TEXT,
  blocked_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blocked_ips_created ON blocked_ips(created_at);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS email_tokens (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  folder_name TEXT NOT NULL,
  display_name TEXT,
  created_at INTEGER NOT NULL,
  message_count INTEGER DEFAULT 0,
  format TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_user_folder ON chats(user_id, folder_name) WHERE user_id > 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_guest_folder ON chats(guest_id, folder_name) WHERE guest_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  label TEXT,
  api_key_encrypted TEXT NOT NULL,
  base_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_tested_at INTEGER,
  last_test_ok INTEGER,
  last_test_error TEXT
);

CREATE TABLE IF NOT EXISTS models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL,
  model_id TEXT NOT NULL,
  display_name TEXT,
  input_price_per_1m REAL DEFAULT 0,
  output_price_per_1m REAL DEFAULT 0,
  context_window INTEGER,
  enabled INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (provider_id) REFERENCES providers(id) ON DELETE CASCADE,
  UNIQUE(provider_id, model_id)
);

CREATE TABLE IF NOT EXISTS routes (
  feature TEXT PRIMARY KEY,
  primary_model_id INTEGER,
  fallback_model_id INTEGER,
  fallback_model_id_2 INTEGER,
  fallback_model_id_3 INTEGER,
  fallback_model_id_4 INTEGER,
  fallback_model_id_5 INTEGER,

  system_prompt TEXT,
  max_tokens INTEGER DEFAULT 1024,
  temperature REAL DEFAULT 0.7,
  FOREIGN KEY (primary_model_id) REFERENCES models(id) ON DELETE SET NULL,
  FOREIGN KEY (fallback_model_id) REFERENCES models(id) ON DELETE SET NULL,
  FOREIGN KEY (fallback_model_id_2) REFERENCES models(id) ON DELETE SET NULL,
  FOREIGN KEY (fallback_model_id_3) REFERENCES models(id) ON DELETE SET NULL,
  FOREIGN KEY (fallback_model_id_4) REFERENCES models(id) ON DELETE SET NULL,
  FOREIGN KEY (fallback_model_id_5) REFERENCES models(id) ON DELETE SET NULL

);

CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  feature TEXT,
  provider_id INTEGER,
  model_id INTEGER,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  created_at INTEGER NOT NULL,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage_log(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_log(created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  chat_folder TEXT NOT NULL,
  title TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_conv_user_chat ON conversations(user_id, chat_folder);

CREATE TABLE IF NOT EXISTS conv_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_convmsg_conv ON conv_messages(conversation_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL DEFAULT 'manual',
  order_id TEXT UNIQUE NOT NULL,
  payment_id TEXT,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  plan TEXT,
  status TEXT NOT NULL DEFAULT 'captured',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
 
CREATE TABLE IF NOT EXISTS global_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_global_messages_user ON global_messages(user_id);
CREATE TABLE IF NOT EXISTS guest_sessions (
  id TEXT PRIMARY KEY,
  ip TEXT NOT NULL,
  fingerprint TEXT,
  chats_imported INTEGER DEFAULT 0,
  ai_messages_count INTEGER DEFAULT 0,
  last_ai_date TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_ip ON guest_sessions(ip);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_fp ON guest_sessions(fingerprint);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  topic TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contact_msg_status ON contact_messages(status);

CREATE TABLE IF NOT EXISTS demo_usage (
  key TEXT PRIMARY KEY,
  count INTEGER DEFAULT 0,
  history TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kotha_assistant_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  guest_id TEXT,
  sender TEXT NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  time TEXT,
  date TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kam_user ON kotha_assistant_messages(user_id);
CREATE INDEX IF NOT EXISTS idx_kam_guest ON kotha_assistant_messages(guest_id);

CREATE TABLE IF NOT EXISTS email_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  error_message TEXT,
  sent_at INTEGER NOT NULL,
  type TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_email_logs_type ON email_logs(type);

-- ── Visitor Analytics tables ──
CREATE TABLE IF NOT EXISTS analytics_visitors (
  visitor_id TEXT PRIMARY KEY,
  user_id INTEGER,
  ip_address TEXT,
  country TEXT,
  country_code TEXT,
  region TEXT,
  city TEXT,
  isp TEXT,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  total_visits INTEGER DEFAULT 0,
  total_page_views INTEGER DEFAULT 0,
  device TEXT,
  browser TEXT,
  os TEXT,
  screen_res TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_visitors_user ON analytics_visitors(user_id);
CREATE INDEX IF NOT EXISTS idx_analytics_visitors_country ON analytics_visitors(country_code);

CREATE TABLE IF NOT EXISTS analytics_sessions (
  session_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  start_time INTEGER NOT NULL,
  last_active INTEGER NOT NULL,
  landing_page TEXT,
  referrer TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  device TEXT,
  browser TEXT,
  os TEXT,
  FOREIGN KEY (visitor_id) REFERENCES analytics_visitors(visitor_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_visitor ON analytics_sessions(visitor_id);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  session_id TEXT,
  event_type TEXT NOT NULL,
  page TEXT,
  created_at INTEGER NOT NULL,
  metadata TEXT,
  FOREIGN KEY (visitor_id) REFERENCES analytics_visitors(visitor_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor_id);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type ON analytics_events(event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_events_created ON analytics_events(created_at);
`);

// Migrations: ALTER existing users table for new columns
function safeAddColumn(table, column, def) {
    try { db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`).run(); } catch {}
}
safeAddColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0');
// Stripe columns removed from migrations as Dodo is the sole payment gateway

safeAddColumn('users', 'subscription_status', "TEXT DEFAULT 'none'");
safeAddColumn('users', 'current_period_start', 'INTEGER');
safeAddColumn('users', 'current_period_end', 'INTEGER');
safeAddColumn('users', 'cancel_at_period_end', 'INTEGER DEFAULT 0');
safeAddColumn('users', 'plan_renews_at', 'INTEGER');
safeAddColumn('users', 'google_id', 'TEXT');
safeAddColumn('chats', 'deleted_by_user', 'INTEGER NOT NULL DEFAULT 0');
safeAddColumn('chats', 'guest_id', 'TEXT');
safeAddColumn('conversations', 'guest_id', 'TEXT');
safeAddColumn('conversations', 'ai_paused', 'INTEGER DEFAULT 0');
safeAddColumn('users', 'avatar_url', 'TEXT');
safeAddColumn('users', 'display_name', 'TEXT');
safeAddColumn('users', 'global_alias', 'TEXT');
safeAddColumn('users', 'ip_address', 'TEXT');
safeAddColumn('users', 'country', 'TEXT');
safeAddColumn('users', 'phone', 'TEXT');
safeAddColumn('users', 'phone_country_code', 'TEXT');
safeAddColumn('users', 'phone_prompted', 'INTEGER DEFAULT 0');
safeAddColumn('routes', 'fallback_model_id_2', 'INTEGER');
safeAddColumn('routes', 'fallback_model_id_3', 'INTEGER');
safeAddColumn("routes", "fallback_model_id_4", "INTEGER");
safeAddColumn("routes", "fallback_model_id_5", "INTEGER");
safeAddColumn('guest_sessions', 'last_ai_date', 'TEXT');
safeAddColumn('guest_sessions', 'admin_inspected_at', 'INTEGER');
safeAddColumn('guest_sessions', 'preferred_lang', 'TEXT');
safeAddColumn('users', 'admin_inspected_at', 'INTEGER');
safeAddColumn('users', 'preferred_lang', 'TEXT');
safeAddColumn('chats', 'is_group', 'INTEGER DEFAULT 0');
safeAddColumn('chats', 'participants', 'TEXT');
safeAddColumn('chats', 'user_participant', 'TEXT');
safeAddColumn('conversations', 'ai_participant', 'TEXT');

try { db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id) WHERE google_id IS NOT NULL').run(); } catch {}

// Migrate chats table to allow multiple guests to have chats with identical folder names (e.g. 'whatsapp_chat')
try {
    const idxList = db.prepare('PRAGMA index_list(chats)').all();
    const hasOldAutoIndex = idxList.some(i => i.name === 'sqlite_autoindex_chats_1');
    if (hasOldAutoIndex) {
        db.exec(`
            PRAGMA foreign_keys=off;
            BEGIN TRANSACTION;
            CREATE TABLE chats_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              user_id INTEGER NOT NULL,
              folder_name TEXT NOT NULL,
              display_name TEXT,
              created_at INTEGER NOT NULL,
              message_count INTEGER DEFAULT 0,
              format TEXT,
              deleted_by_user INTEGER NOT NULL DEFAULT 0,
              guest_id TEXT,
              is_group INTEGER DEFAULT 0,
              participants TEXT,
              user_participant TEXT,
              FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            );
            INSERT INTO chats_new SELECT id, user_id, folder_name, display_name, created_at, message_count, format, deleted_by_user, guest_id, is_group, participants, user_participant FROM chats;
            DROP TABLE chats;
            ALTER TABLE chats_new RENAME TO chats;
            CREATE INDEX IF NOT EXISTS idx_chats_user ON chats(user_id);
            CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_user_folder ON chats(user_id, folder_name) WHERE user_id > 0;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_guest_folder ON chats(guest_id, folder_name) WHERE guest_id IS NOT NULL;
            COMMIT;
            PRAGMA foreign_keys=on;
        `);
        console.log('[DB] Migrated chats table: replaced global UNIQUE(user_id, folder_name) with partial unique indexes.');
    }
} catch (e) {
    console.error('[DB] Migration of chats table unique constraint failed:', e.message);
}

try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_user_folder ON chats(user_id, folder_name) WHERE user_id > 0;'); } catch(e) {}
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_chats_guest_folder ON chats(guest_id, folder_name) WHERE guest_id IS NOT NULL;'); } catch(e) {}

try {
    const { KOTHA_ASSISTANT_SYSTEM_PROMPT } = require('./assistant_prompt');
    const existingAssistant = db.prepare('SELECT feature FROM routes WHERE feature = ?').get('assistant');
    if (!existingAssistant) {
        const chatRoute = db.prepare('SELECT * FROM routes WHERE feature = ?').get('chat');
        db.prepare(`
            INSERT INTO routes (feature, primary_model_id, fallback_model_id, fallback_model_id_2, fallback_model_id_3, fallback_model_id_4, fallback_model_id_5, max_tokens, temperature, system_prompt)
            VALUES ('assistant', ?, ?, ?, ?, ?, ?, 1024, 0.7, ?)
        `).run(
            chatRoute ? chatRoute.primary_model_id : null,
            chatRoute ? chatRoute.fallback_model_id : null,
            chatRoute ? chatRoute.fallback_model_id_2 : null,
            chatRoute ? chatRoute.fallback_model_id_3 : null,
            chatRoute ? chatRoute.fallback_model_id_4 : null,
            chatRoute ? chatRoute.fallback_model_id_5 : null,

            KOTHA_ASSISTANT_SYSTEM_PROMPT
        );
    }
} catch (e) {}

// ── Webhook idempotency table ──
db.exec(`
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at INTEGER NOT NULL
);
`);

// ── DM (user-to-user chat) tables ──
db.exec(`
CREATE TABLE IF NOT EXISTS dm_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_a INTEGER NOT NULL,
  user_b INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_a) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (user_b) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE(user_a, user_b)
);
CREATE INDEX IF NOT EXISTS idx_dm_conv_a ON dm_conversations(user_a);
CREATE INDEX IF NOT EXISTS idx_dm_conv_b ON dm_conversations(user_b);

CREATE TABLE IF NOT EXISTS dm_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conv_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  media_url TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER,
  reply_to_id INTEGER,
  FOREIGN KEY (conv_id) REFERENCES dm_conversations(id) ON DELETE CASCADE,
  FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_dm_msg_conv ON dm_messages(conv_id, created_at);

CREATE TABLE IF NOT EXISTS dm_contact_nicknames (
  user_id INTEGER NOT NULL,
  contact_id INTEGER NOT NULL,
  nickname TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, contact_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (contact_id) REFERENCES users(id) ON DELETE CASCADE
);
`);

// Insert dummy guest user for foreign key constraints
db.prepare("INSERT OR IGNORE INTO users (id, email, password_hash, created_at, plan, is_admin, email_verified) VALUES (0, 'guest@onlinekotha.com', 'guest', 0, 'guest', 0, 1)").run();

// Default settings
const defaults = {
    daily_spend_cap_usd: '5',
    trial_duration_hours: '72',
    free_user_daily_messages: '12',
    paid_user_daily_messages: '500',
    trial_user_daily_messages: '12',
    free_lifetime_messages: '12',
    free_max_chats: '5',
    guest_max_messages: '5',
    guest_max_chats: '1',
    burst_limit_messages: '10',
    burst_limit_seconds: '30',
    max_words_per_message: '300',
};
const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(defaults)) insertSetting.run(k, v);

// Migrate old defaults → new values
const curFree = db.prepare("SELECT value FROM settings WHERE key = 'free_user_daily_messages'").get();
if (curFree && (curFree.value === '0' || curFree.value === '3')) {
    db.prepare("UPDATE settings SET value = '5' WHERE key = 'free_user_daily_messages'").run();
}

// Migration: add reply_to_id column if it doesn't exist
try { db.prepare('ALTER TABLE dm_messages ADD COLUMN reply_to_id INTEGER').run(); } catch(e) { /* already exists */ }

// Performance indexes for hot queries
db.exec(`
CREATE INDEX IF NOT EXISTS idx_chats_guest ON chats(guest_id);
CREATE INDEX IF NOT EXISTS idx_conv_guest ON conversations(guest_id);
CREATE INDEX IF NOT EXISTS idx_convmsg_conv_role_time ON conv_messages(conversation_id, role, created_at);
CREATE INDEX IF NOT EXISTS idx_users_ip ON users(ip_address);
CREATE INDEX IF NOT EXISTS idx_demo_updated ON demo_usage(updated_at);
CREATE INDEX IF NOT EXISTS idx_dm_msg_unread ON dm_messages(conv_id, sender_id, read_at);
-- Latest preview by row id on the conversation list.
CREATE INDEX IF NOT EXISTS idx_dm_latest ON dm_messages(conv_id, id);
CREATE INDEX IF NOT EXISTS idx_dm_msg_media ON dm_messages(media_url);
CREATE INDEX IF NOT EXISTS idx_analytics_events_time ON analytics_events(created_at, event_type);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_active ON analytics_sessions(last_active, visitor_id);
`);

function getSetting(key, fallback = null) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : fallback;
}

function setSetting(key, value) {
    db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
    ).run(key, String(value));
}

function updateLastActive(userId, isImpersonating = false) {
    if (!userId || isImpersonating) return;
    try {
        db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(Date.now(), userId);
    } catch (e) {}
}

module.exports = { db, getSetting, setSetting, DB_PATH, updateLastActive };
