import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const htmlEscape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[ch] ?? ch));

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Supabase function environment is incomplete." }, 503);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Teacher authentication required." }, 401);

  const authClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: userResult, error: authError } = await authClient.auth.getUser();
  if (authError || !userResult.user) return json({ error: "Invalid or expired session." }, 401);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", userResult.user.id).maybeSingle();
  if (profileError || profile?.role !== "teacher") return json({ error: "Only a teacher can dispatch weekly reports." }, 403);

  let periodId = "";
  try {
    const body = await req.json();
    periodId = String(body?.period_id ?? "");
  } catch {
    return json({ error: "A valid period_id is required." }, 400);
  }
  if (!periodId) return json({ error: "A valid period_id is required." }, 400);

  const resendKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const emailFrom = Deno.env.get("EMAIL_FROM") ?? "";
  const waToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN") ?? "";
  const waPhoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID") ?? "";
  const waTemplate = Deno.env.get("WHATSAPP_TEMPLATE_NAME") ?? "";
  const waLanguage = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "tr";
  const waVersion = Deno.env.get("WHATSAPP_GRAPH_API_VERSION") ?? "v23.0";
  const missing = [
    ...(!resendKey || !emailFrom ? ["RESEND_API_KEY and EMAIL_FROM"] : []),
    ...(!waToken || !waPhoneId || !waTemplate ? ["WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_TEMPLATE_NAME"] : []),
  ];
  if (missing.length) return json({
    error: "Provider configuration is incomplete. No messages were sent.",
    missing,
  }, 503);

  const { data: period, error: periodError } = await admin.from("weekly_report_periods").select("*").eq("id", periodId).maybeSingle();
  if (periodError || !period) return json({ error: "Weekly report period not found." }, 404);
  if (!["approved", "needs_attention", "sending"].includes(period.status)) {
    return json({ error: "Reports must be approved before dispatch." }, 409);
  }

  const { data: reports, error: reportsError } = await admin.from("weekly_student_reports")
    .select("id,student_id,report_payload,html_snapshot,teacher_evaluation,next_week_goal,status")
    .eq("period_id", periodId);
  if (reportsError) return json({ error: "Could not load approved reports." }, 500);
  if (!reports?.length) return json({ error: "No student reports exist for this period." }, 409);
  if (reports.some((r) => !["approved", "needs_attention", "sent"].includes(r.status))) {
    return json({ error: "Every student report must be approved before dispatch." }, 409);
  }
  if (reports.some((r) => !String(r.teacher_evaluation ?? "").trim() || !String(r.next_week_goal ?? "").trim())) {
    return json({ error: "Every report needs a teacher evaluation and next-week goal before dispatch." }, 409);
  }

  const { data: allStudents, error: allStudentsError } = await admin.from("students").select("id");
  if (allStudentsError) return json({ error: "Could not verify the complete student roster." }, 500);
  if (reports.length !== (allStudents ?? []).length) {
    return json({ error: "The report set is incomplete. Generate reports for every active student first." }, 409);
  }

  const studentIds = reports.map((r) => r.student_id);
  const [{ data: students, error: studentsError }, { data: contacts, error: contactsError }] = await Promise.all([
    admin.from("students").select("id,full_name,grade").in("id", studentIds),
    admin.from("weekly_parent_contacts").select("*").in("student_id", studentIds),
  ]);
  if (studentsError || contactsError) return json({ error: "Could not load student contact data." }, 500);

  const studentMap = new Map((students ?? []).map((s) => [s.id, s]));
  const contactMap = new Map((contacts ?? []).map((c) => [c.student_id, c]));
  const outcomes: Array<Record<string, unknown>> = [];
  let sentCount = 0, skippedCount = 0, failedCount = 0;

  await admin.from("weekly_report_periods").update({ status: "sending" }).eq("id", periodId);

  for (const report of reports) {
    const student = studentMap.get(report.student_id);
    const contact = contactMap.get(report.student_id);
    if (!student || !contact) {
      skippedCount++;
      await admin.from("weekly_student_reports").update({ status: "needs_attention" }).eq("id", report.id);
      outcomes.push({ student_id: report.student_id, status: "skipped", reason: "Parent contact is missing." });
      continue;
    }

    const payload = report.report_payload ?? {};
    const study = payload.study ?? {};
    const exams = payload.exams ?? {};
    const reading = payload.reading ?? {};
    const attendance = payload.attendance ?? {};
    const weekLabel = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date(period.starts_at))
      + " – " + new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" }).format(new Date(period.ends_at));

    const { data: previousDeliveries } = await admin.from("weekly_report_deliveries").select("*").eq("report_id", report.id);
    const deliveryMap = new Map((previousDeliveries ?? []).map((d) => [d.channel, d]));
    let studentSent = false, studentFailed = false, studentAttempted = false;

    if (contact.email_enabled && contact.email && contact.email_consent_at) {
      const prior = deliveryMap.get("email");
      if (prior?.status === "sent") {
        studentSent = true;
      } else {
        studentAttempted = true;
        try {
          const emailResponse = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              from: emailFrom,
              to: [contact.email],
              subject: "Haftalık Öğrenci Gelişim Raporu · " + student.full_name,
              html: report.html_snapshot || "<p>Haftalık raporunuz hazır.</p>",
            }),
          });
          const emailBody = await emailResponse.json().catch(() => ({}));
          if (!emailResponse.ok) throw new Error(emailBody?.message || "Email provider returned " + emailResponse.status);
          await admin.from("weekly_report_deliveries").upsert({
            report_id: report.id, channel: "email", recipient: contact.email, status: "sent",
            provider_message_id: emailBody?.id ?? null, error_message: null,
            attempt_count: Number(prior?.attempt_count || 0) + 1, sent_at: new Date().toISOString(),
          }, { onConflict: "report_id,channel" });
          studentSent = true; sentCount++;
        } catch (error) {
          studentFailed = true; failedCount++;
          await admin.from("weekly_report_deliveries").upsert({
            report_id: report.id, channel: "email", recipient: contact.email, status: "failed",
            error_message: String(error), attempt_count: Number(prior?.attempt_count || 0) + 1,
          }, { onConflict: "report_id,channel" });
        }
      }
    } else {
      skippedCount++;
    }

    if (contact.whatsapp_enabled && contact.phone_e164 && contact.whatsapp_consent_at) {
      const prior = deliveryMap.get("whatsapp");
      if (prior?.status === "sent") {
        studentSent = true;
      } else {
        studentAttempted = true;
        try {
          const phone = String(contact.phone_e164).replace(/[^0-9]/g, "");
          const waResponse = await fetch("https://graph.facebook.com/" + waVersion + "/" + waPhoneId + "/messages", {
            method: "POST",
            headers: { Authorization: "Bearer " + waToken, "Content-Type": "application/json" },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: phone,
              type: "template",
              template: {
                name: waTemplate,
                language: { code: waLanguage },
                components: [{
                  type: "body",
                  parameters: [
                    { type: "text", text: String(student.full_name) },
                    { type: "text", text: weekLabel },
                    { type: "text", text: String(study.sessions ?? 0) },
                    { type: "text", text: Number(study.net ?? 0).toFixed(2) },
                    { type: "text", text: exams.latest_net == null ? "Bu hafta deneme yok" : Number(exams.latest_net).toFixed(2) },
                    { type: "text", text: String(reading.count ?? 0) },
                    { type: "text", text: String(attendance.absent ?? 0) },
                  ],
                }],
              },
            }),
          });
          const waBody = await waResponse.json().catch(() => ({}));
          if (!waResponse.ok) throw new Error(waBody?.error?.message || "WhatsApp provider returned " + waResponse.status);
          const messageId = waBody?.messages?.[0]?.id ?? null;
          await admin.from("weekly_report_deliveries").upsert({
            report_id: report.id, channel: "whatsapp", recipient: contact.phone_e164, status: "sent",
            provider_message_id: messageId, error_message: null,
            attempt_count: Number(prior?.attempt_count || 0) + 1, sent_at: new Date().toISOString(),
          }, { onConflict: "report_id,channel" });
          studentSent = true; sentCount++;
        } catch (error) {
          studentFailed = true; failedCount++;
          await admin.from("weekly_report_deliveries").upsert({
            report_id: report.id, channel: "whatsapp", recipient: contact.phone_e164, status: "failed",
            error_message: String(error), attempt_count: Number(prior?.attempt_count || 0) + 1,
          }, { onConflict: "report_id,channel" });
        }
      }
    } else {
      skippedCount++;
    }

    const finalStatus = studentSent ? "sent" : "needs_attention";
    await admin.from("weekly_student_reports").update({
      status: finalStatus,
      ...(studentSent ? { sent_at: new Date().toISOString() } : {}),
      updated_at: new Date().toISOString(),
    }).eq("id", report.id);
    outcomes.push({
      student_id: report.student_id,
      status: finalStatus,
      attempted: studentAttempted,
      failed: studentFailed,
    });
  }

  const finalPeriodStatus = failedCount || skippedCount || outcomes.some(x => x.status !== "sent") ? "needs_attention" : "sent";
  await admin.from("weekly_report_periods").update({
    status: finalPeriodStatus,
    closed_at: period.closed_at ?? new Date().toISOString(),
  }).eq("id", periodId);

  return json({
    success: failedCount === 0 && skippedCount === 0 && outcomes.every(x => x.status === "sent"),
    period_id: periodId,
    sent_channels: sentCount,
    skipped_channels: skippedCount,
    failed_channels: failedCount,
    period_status: finalPeriodStatus,
    outcomes,
  });
});
