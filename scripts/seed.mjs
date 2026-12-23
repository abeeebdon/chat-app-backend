// Seeds the stormMe demo accounts in Supabase Auth, plus the app accounts rows,
// demo rooms, memberships and #questions channels.
// Run with: npm run seed
import { randomInt } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;

if (!url || !key) {
  console.error(
    'SUPABASE_URL and SUPABASE_SECRET_KEY must be set (use --env-file=.env).',
  );
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'StormMe123!';

const accounts = [
  {
    email: 'superadmin@stormme.app',
    name: 'Storm Super Admin',
    role: 'superadmin',
  },
  { email: 'admin@stormme.app', name: 'Alex Admin', role: 'member' },
  { email: 'member@stormme.app', name: 'Mia Member', role: 'member' },
];

const rooms = [
  {
    id: 'launch-lab',
    name: 'Launch Lab',
    description: 'Brainstorm and pressure-test the next product launch.',
    icon: 'rocket',
    accent: 'from-indigo-500 to-purple-500',
  },
  {
    id: 'core-team',
    name: 'Core Team',
    description: 'Weekly planning and decisions for the core product team.',
    icon: 'users',
    accent: 'from-sky-500 to-cyan-500',
  },
  {
    id: 'side-sparks',
    name: 'Side Sparks',
    description: 'Small experiments and side-project ideas worth exploring.',
    icon: 'sparkles',
    accent: 'from-amber-500 to-orange-500',
  },
  {
    id: 'research-guild',
    name: 'Research Guild',
    description: 'Share findings, user interviews and open research questions.',
    icon: 'users',
    accent: 'from-emerald-500 to-teal-500',
  },
  {
    id: 'fresh-start',
    name: 'Fresh Start',
    description: 'A clean room for new members to get up to speed.',
    icon: 'sparkles',
    accent: 'from-rose-500 to-pink-500',
  },
];

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
function inviteCode(existing) {
  for (;;) {
    let code = '';
    for (let i = 0; i < 8; i += 1) code += ALPHABET[randomInt(ALPHABET.length)];
    if (!existing.has(code)) {
      existing.add(code);
      return code;
    }
  }
}

const existingCodes = new Set();

async function findAuthUser(email) {
  let page = 1;
  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const found = data.users.find(
      (user) => user.email?.toLowerCase() === email.toLowerCase(),
    );
    if (found) return found;
    if (data.users.length < 1000) return null;
    page += 1;
  }
}

async function upsertAuthUser(account) {
  const existing = await findAuthUser(account.email);
  if (existing) {
    const { error } = await supabase.auth.admin.updateUserById(existing.id, {
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { name: account.name },
    });
    if (error) throw error;
    return;
  }

  const { error } = await supabase.auth.admin.createUser({
    email: account.email,
    password: DEMO_PASSWORD,
    email_confirm: true,
    user_metadata: { name: account.name },
  });
  if (error) throw error;
}

async function main() {
  for (const account of accounts) {
    await upsertAuthUser(account);
  }

  const { error: accountsError } = await supabase.from('accounts').upsert(
    accounts.map((account) => ({
      email: account.email,
      name: account.name,
      role: account.role,
      email_verified: true,
    })),
    { onConflict: 'email' },
  );
  if (accountsError) throw accountsError;

  const roomRows = rooms.map((room) => ({
    ...room,
    invite_code: inviteCode(existingCodes),
    created_by: 'admin@stormme.app',
  }));

  const { error: roomsError } = await supabase
    .from('rooms')
    .upsert(roomRows, { onConflict: 'id' });
  if (roomsError) throw roomsError;

  const memberships = [];
  for (const room of rooms) {
    memberships.push({
      room_id: room.id,
      email: 'admin@stormme.app',
      is_admin: true,
    });
  }
  for (const roomId of ['launch-lab', 'core-team']) {
    memberships.push({
      room_id: roomId,
      email: 'member@stormme.app',
      is_admin: false,
    });
  }
  const { error: membersError } = await supabase
    .from('room_members')
    .upsert(memberships, { onConflict: 'room_id,email' });
  if (membersError) throw membersError;

  const channels = rooms.map((room) => ({
    id: `${room.id}-questions`,
    room_id: room.id,
    name: 'questions',
    description: 'Questions from the room admin — answer in the thread',
    icon: 'hash',
    accent: 'from-sky-500 to-indigo-500',
    position: 0,
  }));
  const { error: channelsError } = await supabase
    .from('channels')
    .upsert(channels, { onConflict: 'id' });
  if (channelsError) throw channelsError;

  console.log(
    `Seeded ${accounts.length} Supabase Auth users, ${accounts.length} account rows, ${rooms.length} rooms.`,
  );
  console.log(`Demo password for all seeded accounts: ${DEMO_PASSWORD}`);
}

await main();
