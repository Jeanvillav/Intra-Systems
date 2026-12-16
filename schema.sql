-- Enable UUID generation if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create the bookings table
CREATE TABLE bookings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    question TEXT,
    meeting_time TIMESTAMP WITH TIME ZONE NOT NULL,
    zoom_link TEXT,
    status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'no-show', 'no-sale')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reminder_30m_sent BOOLEAN DEFAULT FALSE,
    no_show_step INT DEFAULT 0,
    no_sale_step INT DEFAULT 0,
    cancelled_step INT DEFAULT 0,
    last_email_sent_at TIMESTAMP WITH TIME ZONE
);

-- THIS IS THE CRITICAL DOUBLE-BOOKING PREVENTION CONSTRAINT
-- Only active (non-cancelled) bookings block a slot, so cancelled slots can be booked again.
CREATE UNIQUE INDEX bookings_active_meeting_time_key
  ON bookings (meeting_time)
  WHERE status <> 'cancelled';

-- Row Level Security (RLS) configuration
-- Enable RLS with no public policies: anonymous users cannot read or write bookings.
-- All access goes through the server actions, which use the service role.
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;

-- Allow service role (your backend) to do everything
CREATE POLICY "Allow service role full access" 
ON bookings FOR ALL 
TO service_role 
USING (true) 
WITH CHECK (true);
