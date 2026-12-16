import { createClient } from '@supabase/supabase-js';

import * as dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local');
}

const supabase = createClient(supabaseUrl, supabaseServiceKey);

async function migrate() {
  console.log("Starting migration...");
  
  // Since we can't run raw SQL easily via the JS client without an RPC,
  // we'll instruct the user to run the SQL in their Supabase Dashboard if we can't run it here.
  // Actually, we can use Supabase POST /rest/v1/rpc or query if we have an RPC, but we don't.
  
  console.log("Migration script requires running raw SQL. Please run the following in Supabase SQL Editor:");
  console.log(`
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
    ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (status IN ('pending', 'confirmed', 'cancelled', 'no-show', 'no-sale'));
    
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reminder_30m_sent BOOLEAN DEFAULT FALSE;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS no_show_step INT DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS no_sale_step INT DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_step INT DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS last_email_sent_at TIMESTAMP WITH TIME ZONE;
  `);
}

migrate();
