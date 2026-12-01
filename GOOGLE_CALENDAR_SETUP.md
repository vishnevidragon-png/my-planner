# Настройка Google Calendar для My Planner

## Что уже подготовлено в коде

- Отдельный OAuth-поток Google Calendar: не меняет способ входа в My Planner.
- Refresh token хранится только на серверной стороне Supabase; браузер его не получает.
- Повторная отправка задачи обновляет то же событие, а не создаёт новое.
- Edge Function проверяет пользователя My Planner и работает только с его задачами.

## Что требуется включить один раз в Supabase

1. Открыть SQL Editor в проекте Supabase.
2. Скопировать и выполнить содержимое файла `supabase/migrations/202612010001_google_calendar.sql`.
3. В Supabase Dashboard открыть Edge Functions → Secrets и добавить:
   - `GOOGLE_CLIENT_ID` — OAuth Client ID из Google Cloud.
   - `GOOGLE_CLIENT_SECRET` — OAuth Client Secret из Google Cloud.
   - `APP_URL` — `https://vishnevidragon-png.github.io/my-planner/`\n   - `GOOGLE_TOKEN_ENCRYPTION_KEY` — случайная секретная строка не короче 32 символов (хранится только в Supabase Secrets; не добавлять в GitHub и не отправлять в чат).
4. Развернуть функцию `google-calendar` из `supabase/functions/google-calendar/index.ts` (Supabase CLI или подключённый GitHub deployment).

## Что требуется настроить в Google Cloud

В том же OAuth-клиенте, который будет использовать My Planner, добавить Authorized redirect URI:

`https://tqpbemeafcuoihgojdwq.supabase.co/functions/v1/google-calendar`

Также включить Google Calendar API. Для запроса доступа используется scope:

`https://www.googleapis.com/auth/calendar.events`

OAuth consent screen должен разрешать тестирование для аккаунтов, которыми проверяется приложение. Для публичного запуска может потребоваться прохождение Google OAuth verification в зависимости от настроек приложения и запрашиваемых разрешений.

## Важно

- Не добавлять Google Client Secret, Supabase secret/service-role key или refresh tokens в GitHub, frontend или чат.
- Google Calendar подключается отдельной кнопкой уже после входа в My Planner.
- Сейчас реализована отправка задач в основной календарь Google (primary). Двусторонняя синхронизация изменений, созданных непосредственно в Google Calendar, — отдельный следующий этап.
