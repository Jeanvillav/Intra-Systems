-- Allow a cancelled time slot to be booked again.
-- The old UNIQUE (meeting_time) constraint also counted cancelled bookings, so once a
-- booking was cancelled nobody could take that slot again (insert failed with 23505).
-- Run once in the Supabase SQL Editor.

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS unique_meeting_time;

-- Double-booking protection now only applies to bookings that are not cancelled.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_active_meeting_time_key
  ON bookings (meeting_time)
  WHERE status <> 'cancelled';

-- All writes go through the server (service role), which validates the data.
-- The public insert policy let anyone with the public anon key insert rows directly, skipping that validation.
DROP POLICY IF EXISTS "Allow public inserts" ON bookings;
