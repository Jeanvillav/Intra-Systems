"use server";

import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";
import { getBookedEmail1, getCancelledEmail1, generateIcsContent, BookingData } from "@/lib/emailTemplates";
import { formatInTimeZone } from 'date-fns-tz';
import {
  bookingPayloadSchema,
  ecuadorDayRange,
  escapeHtml,
  isUuid,
  parseDateKey,
  validateSlot,
} from "@/lib/bookingRules";

function getServiceClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error("Server misconfiguration. Missing Supabase credentials.");
  }
  return createClient(supabaseUrl, supabaseServiceKey);
}

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

// Zoom Server-to-Server OAuth helper
async function getZoomAccessToken() {
  const accountId = process.env.ZOOM_ACCOUNT_ID;
  const clientId = process.env.ZOOM_CLIENT_ID;
  const clientSecret = process.env.ZOOM_CLIENT_SECRET;

  if (!accountId || !clientId || !clientSecret) {
    throw new Error("Zoom credentials missing in environment variables.");
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${accountId}`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${credentials}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    cache: "no-store",
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error("Zoom Auth Error:", errorBody);
    throw new Error("Failed to get Zoom access token.");
  }

  const data = await response.json();
  return data.access_token;
}

async function createZoomMeeting(accessToken: string, topic: string, startTime: string) {
  // Zoom expects local time format without 'Z' when timezone is specified
  const localZoomTime = formatInTimeZone(new Date(startTime), 'America/Guayaquil', "yyyy-MM-dd'T'HH:mm:ss");

  const response = await fetch("https://api.zoom.us/v2/users/me/meetings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      topic: topic,
      type: 2, // Scheduled meeting
      start_time: localZoomTime,
      duration: 60,
      timezone: "America/Guayaquil", // Based on your requirement
      settings: {
        host_video: true,
        participant_video: true,
        join_before_host: false,
        mute_upon_entry: true,
        waiting_room: true,
      },
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error("Zoom Meeting Creation Error:", errorBody);
    throw new Error("Failed to create Zoom meeting.");
  }

  const data = await response.json();
  return data.join_url;
}

export async function submitBooking(input: unknown) {
  try {
    // Never trust the client: validate the whole payload on the server.
    const parsed = bookingPayloadSchema.safeParse(input);
    if (!parsed.success) {
      return { success: false, error: "Please check the form fields and try again." };
    }
    const data = parsed.data;

    // Honeypot: bots fill the hidden field. Pretend success and store nothing.
    if (data.botField) {
      return { success: true, zoomLink: "", meetingTime: data.meeting_time };
    }

    const slotError = validateSlot(data.meeting_time);
    if (slotError) {
      return { success: false, error: slotError };
    }

    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
       console.error("Missing SUPABASE_SERVICE_ROLE_KEY");
       return { success: false, error: "Server misconfiguration. Missing service key." };
    }

    const supabase = getServiceClient();
    const meetingTime = new Date(data.meeting_time).toISOString();
    const language = data.language || 'en';

    // 1. Insert first (zoom_link null). The unique index on meeting_time prevents double booking,
    // and we avoid creating Zoom meetings for bookings that fail to save.
    const { data: insertedData, error: insertError } = await supabase
      .from("bookings")
      .insert([
        {
          first_name: data.firstName,
          last_name: data.lastName,
          email: data.email,
          phone: data.phone,
          question: data.question || null,
          meeting_time: meetingTime,
          language,
          status: 'pending'
        }
      ])
      .select()
      .single();

    if (insertError) {
      console.error("Supabase insert error:", insertError);
      if (insertError.code === '23505') { 
        return { success: false, error: "This exact time slot has just been booked by someone else. Please select another time." };
      }
      return { success: false, error: "We could not save your booking. Please try again." };
    }

    // 2. Generate Zoom Meeting. If it fails the booking stays saved and the owner is alerted
    // by email so the link can be sent manually.
    let zoomLink = "";
    let zoomFailed = false;
    try {
      if (process.env.ZOOM_ACCOUNT_ID) {
        const zoomToken = await getZoomAccessToken();
        const meetingTopic = `Consultation: ${data.firstName} ${data.lastName} - Intra Systems`;
        zoomLink = await createZoomMeeting(zoomToken, meetingTopic, meetingTime);
        
        // Update DB with the Zoom link
        await supabase.from("bookings").update({ zoom_link: zoomLink }).eq("id", insertedData.id);
      } else {
        console.warn("Zoom credentials not provided, skipping Zoom meeting creation.");
        zoomLink = "pending-zoom-link";
      }
    } catch (e) {
      console.error("Zoom integration failed", e);
      zoomFailed = true;
    }

    // 3. Send emails via Nodemailer (Gmail)
    try {
      if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
        if (!zoomFailed) {
          const bookingData = {
            id: insertedData.id,
            first_name: data.firstName,
            email: data.email,
            meeting_time: meetingTime,
            zoom_link: zoomLink,
            language
          };

          const emailTemplate = getBookedEmail1(bookingData);
          const icsData = generateIcsContent(bookingData);

          // Send email to the client with interactive calendar invitation
          await transporter.sendMail({
            from: `"Intra-Systems" <${process.env.GMAIL_USER}>`,
            to: data.email,
            subject: emailTemplate.subject,
            html: emailTemplate.html,
            icalEvent: {
              filename: "invitation.ics",
              method: "request",
              content: icsData,
            },
          });
        }

        const dateStr = new Date(meetingTime).toLocaleString("en-GB", {
          timeZone: "America/Guayaquil",
          dateStyle: "full",
          timeStyle: "short",
        });

        // Send email to the owner. User-provided values are escaped.
        await transporter.sendMail({
          from: `"Intra-Systems System" <${process.env.GMAIL_USER}>`,
          to: process.env.GMAIL_USER, // Owner email (sends to itself as notification)
          subject: `${zoomFailed ? "[ACTION NEEDED: send Zoom link] " : ""}New Booking: ${data.firstName} ${data.lastName}`.replace(/[\r\n]+/g, " "),
          html: `
            <h2>New Consultation Scheduled</h2>
            ${zoomFailed ? "<p><strong style=\"color:#c00\">Zoom link could not be created automatically. Please send it to the client manually.</strong></p>" : ""}
            <p><strong>Name:</strong> ${escapeHtml(data.firstName)} ${escapeHtml(data.lastName)}</p>
            <p><strong>Email:</strong> ${escapeHtml(data.email)}</p>
            <p><strong>Phone:</strong> ${escapeHtml(data.phone)}</p>
            <p><strong>Question/Challenge:</strong> ${escapeHtml(data.question || "None provided")}</p>
            <p><strong>Date & Time:</strong> ${dateStr}</p>
            <p><strong>Zoom Link:</strong> ${zoomFailed ? "not created" : `<a href="${escapeHtml(zoomLink)}">${escapeHtml(zoomLink)}</a>`}</p>
          `,
        });
      } else {
        console.warn("Gmail credentials not provided, skipping email.");
      }
    } catch (e) {
      console.error("Email sending failed", e);
      // We don't fail the whole action if email fails, as the booking is already in the DB.
    }

    return { 
      success: true,
      zoomLink: zoomLink,
      zoomPending: zoomFailed,
      meetingTime: meetingTime
    };
  } catch (err: unknown) {
    console.error("Action error:", err);
    return { success: false, error: "Unknown error occurred. Please try again." };
  }
}

// -----------------------------------------------------------------------------
// NEW FUNCTIONS: Availability, Cancellation, Rescheduling & Email Sequences
// -----------------------------------------------------------------------------

export async function getAvailableSlots(dateString: string) {
  try {
    // Parse the calendar day from the string itself, so the server's timezone cannot shift it.
    const dateKey = parseDateKey(dateString);
    if (!dateKey) return [];
    const { start, end } = ecuadorDayRange(dateKey);
    const supabase = getServiceClient();

    const { data, error } = await supabase
      .from("bookings")
      .select("meeting_time")
      .gte("meeting_time", start)
      .lte("meeting_time", end)
      .neq("status", "cancelled");

    if (error) throw error;

    // Return array of ISO strings that are already booked
    return (data ?? []).map((b: { meeting_time: string }) => new Date(b.meeting_time).toISOString());
  } catch (err) {
    console.error("Error fetching available slots:", err);
    return [];
  }
}

export async function getBookingById(id: string) {
  try {
    if (!isUuid(id)) return { success: false, error: "Booking not found." };
    const supabase = getServiceClient();

    // Only the fields the cancel/edit pages need. Contact details are not exposed.
    const { data, error } = await supabase
      .from("bookings")
      .select("id, first_name, meeting_time, status")
      .eq("id", id)
      .single();

    if (error || !data) return { success: false, error: "Booking not found." };
    return { success: true, booking: data };
  } catch (err) {
    console.error("getBookingById error:", err);
    return { success: false, error: "Booking not found." };
  }
}

export async function cancelBooking(id: string) {
  try {
    if (!isUuid(id)) return { success: false, error: "Booking not found." };
    const supabase = getServiceClient();

    // Only active bookings can be cancelled; this also prevents re-sending the cancel sequence.
    const { data, error } = await supabase
      .from("bookings")
      .update({ status: 'cancelled' })
      .eq("id", id)
      .in("status", ["pending", "confirmed"])
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) return { success: false, error: "This booking cannot be cancelled." };

    // Trigger Cancel Email Sequence
    await sendCancelSequence(data);

    return { success: true };
  } catch (err) {
    console.error("Cancel error:", err);
    return { success: false, error: "Failed to cancel booking." };
  }
}

export async function rescheduleBooking(id: string, newMeetingTime: string) {
  try {
    if (!isUuid(id)) return { success: false, error: "Booking not found." };

    const slotError = validateSlot(newMeetingTime);
    if (slotError) return { success: false, error: slotError };
    const meetingTime = new Date(newMeetingTime).toISOString();

    const supabase = getServiceClient();

    // 1. Fetch the booking; only active bookings can be rescheduled
    const { data: oldBooking, error: fetchError } = await supabase
      .from("bookings")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchError || !oldBooking) return { success: false, error: "Booking not found." };
    if (!["pending", "confirmed"].includes(oldBooking.status)) {
      return { success: false, error: "This booking can no longer be rescheduled." };
    }

    // 2. Quick availability check (the unique index is the real guard against races)
    const { data: existingData } = await supabase
      .from("bookings")
      .select("id")
      .eq("meeting_time", meetingTime)
      .neq("status", "cancelled");
      
    if (existingData && existingData.some((b: { id: string }) => b.id !== id)) {
      return { success: false, error: "Time slot already booked" };
    }

    // 3. Create a NEW Zoom meeting (the old one is left to expire)
    let zoomLink = oldBooking.zoom_link;
    if (process.env.ZOOM_ACCOUNT_ID) {
      const zoomToken = await getZoomAccessToken();
      const meetingTopic = `Rescheduled Consultation: ${oldBooking.first_name} ${oldBooking.last_name} - Intra Systems`;
      zoomLink = await createZoomMeeting(zoomToken, meetingTopic, meetingTime);
    }

    // 4. Update the DB
    const { data, error } = await supabase
      .from("bookings")
      .update({ meeting_time: meetingTime, zoom_link: zoomLink, status: 'confirmed' })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      if (error.code === '23505') return { success: false, error: "Time slot already booked" };
      throw error;
    }

    // Trigger Reschedule Email Sequence
    await sendRescheduleSequence(data);

    return { success: true };
  } catch (err) {
    console.error("Reschedule error:", err);
    return { success: false, error: "Failed to reschedule booking." };
  }
}

// -----------------------------------------------------------------------------
// PENDING EMAIL SEQUENCES (A la espera de textos y videos del Tío Kevin)
// -----------------------------------------------------------------------------
async function sendCancelSequence(bookingData: BookingData) {
  try {
    const emailData = getCancelledEmail1(bookingData);
    await transporter.sendMail({
      from: `"Intra-Systems" <${process.env.GMAIL_USER}>`,
      to: bookingData.email,
      subject: emailData.subject,
      html: emailData.html,
    });
    
    // Set cancelled_step to 1 to trigger Cron for next steps
    const supabase = getServiceClient();
    await supabase.from("bookings").update({ 
      cancelled_step: 1, 
      last_email_sent_at: new Date().toISOString() 
    }).eq("id", bookingData.id);
    
    console.log(`[Email Sequence] Cancel Email #1 sent to ${bookingData.email}`);
  } catch (err) {
    console.error("Failed to send cancel sequence start:", err);
  }
}

async function sendRescheduleSequence(bookingData: BookingData) {
  try {
    const emailData = getBookedEmail1(bookingData);
    await transporter.sendMail({
      from: `"Intra-Systems" <${process.env.GMAIL_USER}>`,
      to: bookingData.email,
      subject: (bookingData.language === 'es' ? "Reprogramado: " : "Rescheduled: ") + emailData.subject,
      html: emailData.html,
    });
    
    // Reset reminder so it triggers again 30 mins before the NEW time
    const supabase = getServiceClient();
    await supabase.from("bookings").update({ 
      reminder_30m_sent: false
    }).eq("id", bookingData.id);
    
    console.log(`[Email Sequence] Reschedule Email sent to ${bookingData.email}`);
  } catch (err) {
    console.error("Failed to send reschedule sequence start:", err);
  }
}
