import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://vishnevidragon-png.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const APP_URL = Deno.env.get("APP_URL") ?? "https://vishnevidragon-png.github.io/my-planner/";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const GOOGLE_CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET")!;
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/google-calendar`;
const SCOPE = "openid email https://www.googleapis.com/auth/calendar.events";

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function redirectResult(status: string, message = "") {
  const url = new URL(APP_URL);
  url.searchParams.set("google_calendar", status);
  if (message) url.searchParams.set("message", message.slice(0, 180));
  return Response.redirect(url.toString(), 303);
}
function adminClient() {
  const keysRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = keysRaw ? JSON.parse(keysRaw).default : Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("Supabase server secret is not configured");
  return createClient(SUPABASE_URL, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function tokenKey() {
  const secret = Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY");
  if (!secret) throw new Error("Не настроен ключ шифрования Google Calendar.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptToken(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await tokenKey();
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  const bytes = new Uint8Array(iv.length + encrypted.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(encrypted), iv.length);
  return "enc:" + btoa(String.fromCharCode(...bytes));
}
async function decryptToken(value: string) {
  if (!value.startsWith("enc:")) throw new Error("Токен Google хранится в старом формате. Переподключи Google Calendar после обновления функции.");
  const bytes = Uint8Array.from(atob(value.slice(4)), (char) => char.charCodeAt(0));
  const iv = bytes.slice(0, 12);
  const payload = bytes.slice(12);
  const key = await tokenKey();
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, payload);
  return new TextDecoder().decode(decrypted);
}
function authClient() {
  const keysRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const anon = keysRaw ? JSON.parse(keysRaw).default : Deno.env.get("SUPABASE_ANON_KEY");
  if (!anon) throw new Error("Supabase publishable key is not configured");
  return createClient(SUPABASE_URL, anon, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function requireUser(req: Request) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Нужно войти в My Planner.");
  const { data, error } = await authClient().auth.getUser(token);
  if (error || !data.user) throw new Error("Сессия истекла. Войди в My Planner ещё раз.");
  return data.user;
}
async function exchangeCode(code: string) {
  const body = new URLSearchParams({
    code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
    redirect_uri: REDIRECT_URI, grant_type: "authorization_code",
  });
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error_description || data.error || "Google не подтвердил подключение.");
  return data;
}
async function refreshAccessToken(refreshToken: string) {
  const body = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken, grant_type: "refresh_token",
  });
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error_description || data.error || "Не удалось обновить доступ Google.");
  return data.access_token as string;
}
function addMinutes(date: string, time: string, minutes: number) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.slice(0, 5).split(":").map(Number);
  const total = hour * 60 + minute + minutes;
  const nextDay = new Date(Date.UTC(year, month - 1, day + Math.floor(total / 1440)));
  const hh = String(Math.floor((total % 1440) / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${nextDay.getUTCFullYear()}-${String(nextDay.getUTCMonth()+1).padStart(2,"0")}-${String(nextDay.getUTCDate()).padStart(2,"0")}T${hh}:${mm}:00`;
}
async function googleRequest(url: string, token: string, method: string, body?: unknown) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google Calendar API ${r.status}: ${data.error?.message || "ошибка запроса"}`);
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = adminClient();

  // Google redirects the authorization code here. The one-time state binds it to the signed-in planner user.
  if (req.method === "GET") {
    const url = new URL(req.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const oauthError = url.searchParams.get("error");
    if (oauthError) return redirectResult("error", "Google отменил или не разрешил подключение.");
    if (!code || !state) return redirectResult("error", "Не получен код авторизации Google.");
    const { data: stateRow, error: stateError } = await admin.from("google_calendar_oauth_states")
      .select("user_id, expires_at").eq("state", state).maybeSingle();
    await admin.from("google_calendar_oauth_states").delete().eq("state", state);
    if (stateError || !stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
      return redirectResult("error", "Ссылка подключения устарела. Попробуй подключить календарь ещё раз.");
    }
    try {
      const tokens = await exchangeCode(code);
      if (!tokens.refresh_token && !tokens.access_token) throw new Error("Google не вернул токен доступа.");
      const accessToken = tokens.access_token as string;
      const profileResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const profile = profileResponse.ok ? await profileResponse.json() : {};
      const { data: previous } = await admin.from("google_calendar_connections").select("refresh_token")
        .eq("user_id", stateRow.user_id).maybeSingle();
      const refreshToken = tokens.refresh_token || (previous?.refresh_token ? await decryptToken(previous.refresh_token) : null);
      if (!refreshToken) throw new Error("Google не выдал разрешение для длительного доступа. Отключи доступ My Planner в аккаунте Google и подключи снова.");
      const { error: saveError } = await admin.from("google_calendar_connections").upsert({
        user_id: stateRow.user_id, google_email: profile.email ?? null,
        refresh_token: await encryptToken(refreshToken), scope: tokens.scope ?? SCOPE, updated_at: new Date().toISOString(),
      });
      if (saveError) throw saveError;
      return redirectResult("connected");
    } catch (e) {
      return redirectResult("error", e instanceof Error ? e.message : "Ошибка подключения Google.");
    }
  }

  try {
    const user = await requireUser(req);
    const body = await req.json().catch(() => ({}));
    if (body.action === "start") {
      if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) return response({ error: "Сервер Google Calendar ещё не настроен." }, 503);
      const state = crypto.randomUUID() + crypto.randomUUID().replaceAll("-", "");
      const { error } = await admin.from("google_calendar_oauth_states").insert({
        state, user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      if (error) throw error;
      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.search = new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code",
        scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state,
      }).toString();
      return response({ url: authUrl.toString() });
    }
    if (body.action === "status") {
      const [{ data, error }, { data: eventRows, error: eventError }] = await Promise.all([
        admin.from("google_calendar_connections")
          .select("google_email, updated_at").eq("user_id", user.id).maybeSingle(),
        admin.from("google_calendar_events").select("task_id").eq("user_id", user.id),
      ]);
      if (error) throw error;
      if (eventError) throw eventError;
      return response({
        connected: !!data,
        email: data?.google_email ?? null,
        updatedAt: data?.updated_at ?? null,
        syncedTaskIds: (eventRows ?? []).map((row: { task_id: string }) => row.task_id),
      });
    }
    if (body.action === "disconnect") {
      const { data } = await admin.from("google_calendar_connections").select("refresh_token")
        .eq("user_id", user.id).maybeSingle();
      if (data?.refresh_token) {
        await fetch("https://oauth2.googleapis.com/revoke", {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: await decryptToken(data.refresh_token) }),
        });
      }
      await admin.from("google_calendar_connections").delete().eq("user_id", user.id);
      await admin.from("google_calendar_events").delete().eq("user_id", user.id);
      return response({ connected: false });
    }
    if (body.action === "sync") {
      const { data: connection, error: connectionError } = await admin.from("google_calendar_connections")
        .select("refresh_token").eq("user_id", user.id).maybeSingle();
      if (connectionError) throw connectionError;
      if (!connection) return response({ error: "Сначала подключи Google Calendar." }, 409);
      const query = admin.from("tasks").select("id,title,task_date,task_time,duration_minutes,category,priority,done")
        .eq("user_id", user.id).order("task_date").order("task_time");
      const { data: taskRows, error: taskError } = body.taskIds?.length
        ? await query.in("id", body.taskIds)
        : await query;
      if (taskError) throw taskError;
      const tasks = taskRows ?? [];
      if (!tasks.length) return response({ synced: 0, message: "Нет задач для переноса." });
      const accessToken = await refreshAccessToken(await decryptToken(connection.refresh_token));
      const timezone = typeof body.timeZone === "string" && body.timeZone.length < 80 ? body.timeZone : "UTC";
      let synced = 0;
      const failures: string[] = [];
      for (const task of tasks) {
        try {
          const { data: existing } = await admin.from("google_calendar_events").select("google_event_id,calendar_id")
            .eq("user_id", user.id).eq("task_id", task.id).maybeSingle();
          const eventId = existing?.google_event_id || `mp${task.id.replaceAll("-", "").toLowerCase()}`;
          const calendarId = existing?.calendar_id || "primary";
          const event = {
            id: eventId,
            summary: task.title,
            description: `Создано в My Planner\nКатегория: ${task.category}\nПриоритет: ${task.priority}\nСтатус: ${task.done ? "Выполнено" : "Активно"}`,
            start: { dateTime: `${task.task_date}T${String(task.task_time).slice(0,5)}:00`, timeZone: timezone },
            end: { dateTime: addMinutes(task.task_date, String(task.task_time), Number(task.duration_minutes) || 30), timeZone: timezone },
          };
          const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
          let result;
          if (existing) {
            result = await googleRequest(`${base}/${encodeURIComponent(eventId)}`, accessToken, "PATCH", event);
          } else {
            try {
              result = await googleRequest(base, accessToken, "POST", event);
            } catch (e) {
              // Deterministic event IDs make retries idempotent if Google created the event before a network interruption.
              if (String(e).includes("409")) result = await googleRequest(`${base}/${encodeURIComponent(eventId)}`, accessToken, "PATCH", event);
              else throw e;
            }
          }
          await admin.from("google_calendar_events").upsert({
            user_id: user.id, task_id: task.id, google_event_id: result?.id ?? eventId,
            calendar_id: calendarId, updated_at: new Date().toISOString(),
          });
          synced++;
        } catch (e) {
          failures.push(`${task.title}: ${e instanceof Error ? e.message : "ошибка"}`);
        }
      }
      return response({ synced, total: tasks.length, failures });
    }
    return response({ error: "Неизвестное действие." }, 400);
  } catch (e) {
    return response({ error: e instanceof Error ? e.message : "Внутренняя ошибка." }, 400);
  }
});
